/**
 * Storage service — reads/writes prompt data from .vscode/prompt-manager/
 *
 * Each prompt is stored as a folder:
 *   .vscode/prompt-manager/<slug>/
 *     config.json   — PromptConfig
 *     prompt.md     — Markdown content
 *     context/      — attached context files
 */

import * as vscode from 'vscode';
import * as crypto from 'crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'path';
import { lock } from 'proper-lockfile';
import type {
	Prompt,
	PromptConfig,
	PromptHistoryEntry,
	PromptHistoryReason,
	PromptStatistics,
	PromptStatus,
} from '../types/prompt.js';
import { createDefaultPrompt } from '../types/prompt.js';
import {
	dedupeContextFileReferences,
	isAbsoluteContextFileReference,
	normalizeContextFileReference,
} from '../utils/contextFiles.js';
import { appendPromptManagerLog } from '../utils/promptManagerOutput.js';
import { normalizeStoredPromptConfig } from '../utils/promptConfig.js';
import { normalizePromptExternalChangedAt } from '../utils/promptExternalSync.js';
import { summarizePromptReport } from '../utils/statisticsExport.js';
import type { PromptHoverTarget, PromptHoverPreviewResult } from '../types/promptHoverPreview.js';

/** Daily time entry for a prompt (ms per category) */
export interface DailyTimeEntry {
	writing: number;
	implementing: number;
	onTask: number;
	untracked: number;
}

/** Daily time data: date string (YYYY-MM-DD) → time breakdown */
export type DailyTimeData = Record<string, DailyTimeEntry>;

export interface ExternalPromptConfigChange {
	id: string;
	archived: boolean;
	kind: 'created' | 'changed' | 'deleted';
	config: PromptConfig | null;
	uri: vscode.Uri;
	externalChangedAt: number | null;
}

/** Identifies a prompt whose daily time file was updated successfully. */
export interface PromptDailyTimeChangeEvent {
	/** Current prompt folder identifier written by the save flow. */
	id: string;
	/** Stable prompt identity used when the folder identifier changes. */
	promptUuid?: string;
	/** Whether the updated daily time file belongs to archived storage. */
	archived: boolean;
}

interface PromptStorageLocation {
	id: string;
	archived: boolean;
	dirPath: string;
}

/** Optional on-read migrations must also work in read-only workspaces. */
function isWriteAccessDenied(error: unknown): boolean {
	return ['EACCES', 'EPERM', 'EROFS'].includes((error as NodeJS.ErrnoException).code ?? '');
}

/** Two readers of a legacy folder need the same UUID even when neither can persist it. */
function legacyPromptUuid(dirPath: string): string {
	const stat = fs.statSync(dirPath, { bigint: true });
	const identity = stat.ino ? `${stat.dev}/${stat.ino}/${stat.birthtimeNs}` : fs.realpathSync(dirPath);
	const bytes = crypto.createHash('sha256').update(`prompt-manager/legacy/${identity}`).digest();
	bytes[6] = (bytes[6] & 0x0f) | 0x80;
	bytes[8] = (bytes[8] & 0x3f) | 0x80;
	const hex = bytes.toString('hex', 0, 16);
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Resolve the same identity as readConfig without writing a migration during lookup or preview. */
function promptUuidFromJson(raw: string, dirPath: string): string | undefined {
	const config = JSON.parse(raw);
	if (!config || typeof config !== 'object' || Array.isArray(config)) { return undefined; }
	const storedUuid = typeof config.promptUuid === 'string' ? config.promptUuid.trim() : '';
	return storedUuid || legacyPromptUuid(dirPath);
}

interface PromptSaveOptions {
	historyReason?: PromptHistoryReason | string;
	forceHistory?: boolean;
	skipHistory?: boolean;
	previousId?: string;
	existingPrompt?: Prompt | null;
	/** Только эти правки подготовленной формы накладываются на фактическую запись под блокировкой UUID. */
	formEdits?: Partial<Prompt>;
	/** Исходный отчёт формы и её значение на момент отправки. Проверяются вместе с содержимым папки под блокировкой. */
	reportEdit?: { base: string; value: string };
}

/** Daily time summary for a prompt inside the selected statistics period. */
interface StatisticsPromptDailyTimeSummary {
	/** Prompt metadata retained after the current updatedAt filter. */
	prompt: PromptConfig;
	/** Prompt-writing time tracked inside the selected period. */
	writing: number;
	/** Chat implementation time tracked inside the selected period. */
	implementing: number;
	/** Direct task work time tracked inside the selected period. */
	onTask: number;
	/** Additional time tracked inside the selected period. */
	untracked: number;
	/** Combined tracked time inside the selected period. */
	total: number;
}

export class StorageService implements vscode.Disposable {
	private readonly STORAGE_DIR = '.vscode/prompt-manager';
	private readonly ARCHIVE_DIR_NAME = 'archive';
	private readonly PLAN_FILE_NAME = 'plan.md';
	private readonly REPORT_FILE_NAME = 'report.txt';
	private readonly CONFIG_FILE_NAME = 'config.json';
	/** Служебные папки хранилища, включая копии файлов быстрых заметок, не становятся папками промптов. */
	private readonly RESERVED_PROMPT_DIR_NAMES = new Set(['chat-memory', 'codemap', 'archive', 'quick-notes-files']);
	private readonly HISTORY_DIR_NAME = 'history';
	private readonly DAILY_TIME_FILE = 'daily-time.json';
	private readonly HISTORY_LIMIT = 20;
	private readonly HISTORY_WINDOW_MS = 30_000;
	private readonly CACHE_FILE = 'prompt-list.json';
	private readonly INTERNAL_CONFIG_WRITE_SUPPRESS_MS = 500;
	private readonly EXTERNAL_CONFIG_CHANGE_DEBOUNCE_MS = 120;

	private _listCache: PromptConfig[] | null = null;
	private readonly verifiedConfigFiles = new WeakMap<PromptConfig, string>();
	/** Версия изменений защищает публикацию сканирования; тесты: storageServiceContextFiles.test.ts. */
	private listCacheRevision = 0;
	/** Одна начальная загрузка не перезаписывает изменения параллельного обработчика. */
	private listCacheLoadTask: Promise<void> | null = null;
	/** Ручное обновление общее для ожидающих читателей; тесты: storageServiceContextFiles.test.ts. */
	private listCacheRefreshTask: Promise<void> | null = null;
	/** Последовательная атомарная запись кеша не оставляет частичный JSON при работе двух окон. */
	private listCacheWriteQueue: Promise<void> = Promise.resolve();
	private listCacheWriteVersion = 0;
	/** Уникальные номера чтений не переиспользуются после завершения события. */
	private promptFileReadSequence = 0;
	private pendingPromptReadsByDirectory = new Map<string, number>();
	/** Содержимое собственной записи позволяет отличить её эхо от записи другого окна. */
	private internalConfigWrites = new Map<string, { content: string; expiresAt: number }>();
	private _backgroundRefreshCancelled = false;
	private readonly _onDidExternalPromptConfigChange = new vscode.EventEmitter<ExternalPromptConfigChange[]>();
	/** Publishes completed daily time writes to dashboard consumers. */
	private readonly _onDidPromptDailyTimeChange = new vscode.EventEmitter<PromptDailyTimeChangeEvent>();
	/** Deletion events allow linked quick notes to drop stale prompt links immediately. */
	private readonly _onDidDeletePrompt = new vscode.EventEmitter<{ id: string; promptUuid?: string }>();
	/** Serializes read-modify-write operations for each prompt daily time file. */
	private readonly dailyTimeWriteQueueByPromptKey = new Map<string, Promise<void>>();
	private promptConfigWatcher: vscode.FileSystemWatcher | null = null;
	private promptConfigWatcherDisposables: vscode.Disposable[] = [];
	private externalConfigChangeTimer: NodeJS.Timeout | null = null;
	private pendingExternalConfigChanges = new Map<string, ExternalPromptConfigChange>();
	private internalWatchedFileWriteSuppressionByPath = new Map<string, number>();
	/** Последовательная запись выбранной задачи не допускает одновременной замены одного файла. */
	private activeTaskWriteQueue: Promise<void> = Promise.resolve();
	/** Новое выделение отменяет ещё не опубликованный снимок предыдущего промпта. */
	private activeTaskRequestVersion = 0;

	/** Writes prompt-load diagnostics into the shared Prompt Manager output channel. */
	private logStoragePerf(event: string, payload?: Record<string, unknown>): void {
		const serializedPayload = payload ? ` ${JSON.stringify(payload)}` : '';
		appendPromptManagerLog(`[${new Date().toISOString()}] [storage-perf] ${event}${serializedPayload}`);
	}

	public readonly onDidExternalPromptConfigChange = this._onDidExternalPromptConfigChange.event;
	/** Notifies consumers only after the prompt daily time file has been written. */
	public readonly onDidPromptDailyTimeChange = this._onDidPromptDailyTimeChange.event;
	public readonly onDidDeletePrompt = this._onDidDeletePrompt.event;

	constructor(private readonly workspaceRoot: string) {
		this.initializePromptConfigWatcher();
	}

	/** Get absolute path to storage directory */
	private get storageDir(): string {
		return path.join(this.workspaceRoot, this.STORAGE_DIR);
	}

	private get archiveStorageDir(): string {
		return path.join(this.storageDir, this.ARCHIVE_DIR_NAME);
	}

	private async ensureDirectory(dirPath: string): Promise<void> {
		const uri = vscode.Uri.file(dirPath);
		try {
			await vscode.workspace.fs.stat(uri);
		} catch {
			await vscode.workspace.fs.createDirectory(uri);
		}
	}

	/** Ensure storage directory exists */
	async ensureStorageDir(): Promise<void> {
		await this.ensureDirectory(this.storageDir);
	}

	private async ensureArchiveStorageDir(): Promise<void> {
		await this.ensureDirectory(this.archiveStorageDir);
	}

	private get cacheFilePath(): string {
		return path.join(this.storageDir, this.CACHE_FILE);
	}

	/** Сверяем UUID и версию config.json: папку с прежним именем мог занять другой промпт. */
	private async reconcileCachedPromptFolders(prompts: PromptConfig[]): Promise<PromptConfig[]> {
		const entries = await fs.promises.readdir(this.storageDir, { withFileTypes: true });
		const folders = new Set(entries.filter(entry => entry.isDirectory() && !this.isReservedPromptDirName(entry.name))
			.map(entry => entry.name));
		const cached = new Map(prompts.filter(p => folders.has(p.id)).map(p => [p.id, p]));
		const ids = [...cached.keys(), ...[...folders].filter(id => !cached.has(id))];
		const verified: PromptConfig[] = [];
		for (let i = 0; i < ids.length; i += 32) {
			const batch = await Promise.all(ids.slice(i, i + 32).map(id => this.verifyCachedPrompt(id, cached.get(id))));
			for (const config of batch) { if (config) { verified.push(config); } }
		}
		return verified.length === prompts.length && verified.every((p, i) => p === prompts[i]) ? prompts : verified;
	}

	/** Для уже проверенной строки достаточно метаданных файла; замена или запись требует проверки содержимого. */
	private async verifyCachedPrompt(id: string, previous?: PromptConfig): Promise<PromptConfig | null> {
		const dir = this.promptDir(id, false);
		const file = path.join(dir, this.CONFIG_FILE_NAME);
		try {
			const stat = await fs.promises.stat(file, { bigint: true });
			const stamp = `${stat.dev}/${stat.ino}/${stat.ctimeNs}/${stat.mtimeNs}/${stat.size}`;
			if (previous && this.verifiedConfigFiles.get(previous) === stamp) { return previous; }
			if (previous) {
				const config = JSON.parse(await fs.promises.readFile(file, 'utf8'));
				if (!config || typeof config !== 'object' || Array.isArray(config)) { return null; }
				if ((config.promptUuid || legacyPromptUuid(dir)) === previous.promptUuid
					&& config.updatedAt === previous.updatedAt && config.title === previous.title) {
					this.verifiedConfigFiles.set(previous, stamp);
					return previous;
				}
			}
			const current = await this.readConfig(id, undefined, false);
			if (current) { this.verifiedConfigFiles.set(current, stamp); }
			return current;
		} catch (error) {
			if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === 'ENOENT') { return null; }
			throw error;
		}
	}

	private async readListCache(): Promise<PromptConfig[] | null> {
		try {
			const raw = await vscode.workspace.fs.readFile(vscode.Uri.file(this.cacheFilePath));
			const parsed = JSON.parse(Buffer.from(raw).toString('utf-8'));
			if (!Array.isArray(parsed)) { return null; }
			return await this.reconcileCachedPromptFolders(parsed).catch(() => parsed);
		} catch {
			return null;
		}
	}

	/** Публикует новый снимок в памяти и атомарно сохраняет его; тесты: storageServiceContextFiles.test.ts. */
	private async writeListCache(prompts: PromptConfig[]): Promise<void> {
		this.listCacheRevision++;
		this._listCache = prompts;
		await this.writeListCacheFile(prompts);
	}

	private removeListCacheEntryFast(id: string): void {
		const current = this._listCache;
		if (current === null) { return; }
		const updated = current.filter(prompt => prompt.id !== id);
		this.listCacheRevision++;
		this._listCache = updated;
		void this.writeListCacheFile(updated).catch(() => { });
	}

	/** Update or add one entry in the cache. No-op if no cache exists yet. */
	private async updateListCacheEntry(config: PromptConfig, removedId?: string): Promise<void> {
		const current = this._listCache ?? await this.listPrompts();
		if (current === null) { return; }
		const removeIds = new Set<string>([config.id]);
		if (removedId) {
			removeIds.add(removedId);
		}
		const updated = current.filter(p => !removeIds.has(p.id));
		if (!config.archived) {
			updated.push(config);
		}
		await this.writeListCache(updated);
	}

	/** Быстрое обновление кэша: in-memory мгновенно, файловая запись в фоне */
	private updateListCacheEntryFast(config: PromptConfig, removedId?: string): void {
		const current = this._listCache;
		if (current === null) { return; }
		const removeIds = new Set<string>([config.id]);
		if (removedId) {
			removeIds.add(removedId);
		}
		const updated = current.filter(p => !removeIds.has(p.id));
		if (!config.archived) {
			updated.push(config);
		}
		this.listCacheRevision++;
		this._listCache = updated;
		// Файловая запись кэша — в фоне, не блокирует save
		void this.writeListCacheFile(updated).catch(() => { });
	}

	/** Заменяет кеш целым JSON, пропуская вытесненные записи; тесты: storageServiceContextFiles.test.ts. */
	private writeListCacheFile(prompts: PromptConfig[]): Promise<void> {
		const version = ++this.listCacheWriteVersion;
		const sharedKey = path.join(path.dirname(this.storageDir), '.prompt-manager-list-index');
		const task = this.listCacheWriteQueue.then(() => this.withStorageLock(sharedKey, async assertOwner => {
			if (version !== this.listCacheWriteVersion) { return; }
			const current = await this.reconcileCachedPromptFolders(prompts);
			if (version !== this.listCacheWriteVersion) { return; }
			if (current !== prompts && this._listCache === prompts) {
				this._listCache = current;
				this.listCacheRevision++;
			}
			const temporaryPath = `${this.cacheFilePath}.${crypto.randomUUID()}.tmp`;
			try {
				await fs.promises.writeFile(temporaryPath, JSON.stringify(current, null, 2), 'utf-8');
				if (version === this.listCacheWriteVersion) {
					assertOwner();
					await fs.promises.rename(temporaryPath, this.cacheFilePath);
				}
			} finally {
				await fs.promises.rm(temporaryPath, { force: true });
			}
		}));
		// Кеш восстанавливается из папок; отказ его записи не отменяет сохранённый промпт.
		this.listCacheWriteQueue = task.catch(() => { });
		return this.listCacheWriteQueue;
	}

	/** Run best-effort storage work outside the visible save path. */
	private scheduleBackgroundStorageTask(task: () => Promise<void>, delayMs: number = 0): void {
		const timer = setTimeout(() => {
			void task().catch(() => { });
		}, delayMs);
		timer.unref?.();
	}

	/** Remove one entry from the cache by id. No-op if no cache exists yet. */
	private async removeListCacheEntry(id: string): Promise<void> {
		const current = this._listCache ?? await this.listPrompts();
		if (current === null) { return; }
		await this.writeListCache(current.filter(p => p.id !== id));
	}

	/** Get path to a prompt folder */
	private promptDir(id: string, archived: boolean = false): string {
		return path.join(archived ? this.archiveStorageDir : this.storageDir, id);
	}

	/** Build a compact lowercase search corpus for sidebar full-text matching. */
	private normalizeSidebarSearchText(...parts: Array<string | null | undefined>): string {
		return parts
			.map(part => typeof part === 'string' ? part : '')
			.filter(Boolean)
			.join('\n')
			.replace(/\s+/g, ' ')
			.trim()
			.toLocaleLowerCase();
	}

	/** Read text file content with a safe empty-string fallback. */
	private async readTextFileOrEmpty(filePath: string): Promise<string> {
		try {
			const raw = await vscode.workspace.fs.readFile(vscode.Uri.file(filePath));
			return Buffer.from(raw).toString('utf-8');
		} catch {
			return '';
		}
	}

	/** Resolve the stored HTTP examples path using the same workspace-relative semantics as other files. */
	private resolveHttpExamplesPath(filePath: string): string | null {
		return this.resolveStoredContextFilePath(filePath);
	}

	/** Build runtime-only sidebar search text from prompt-local support files. */
	private async buildSidebarSearchText(promptDirPath: string, httpExamples: string): Promise<string> {
		const [planText, reportText, httpExamplesText] = await Promise.all([
			this.readTextFileOrEmpty(path.join(promptDirPath, this.PLAN_FILE_NAME)),
			this.readTextFileOrEmpty(path.join(promptDirPath, this.REPORT_FILE_NAME)),
			(async () => {
				const resolvedHttpExamplesPath = this.resolveHttpExamplesPath(httpExamples);
				if (!resolvedHttpExamplesPath) {
					return '';
				}

				return this.readTextFileOrEmpty(resolvedHttpExamplesPath);
			})(),
		]);

		return this.normalizeSidebarSearchText(planText, reportText, httpExamplesText);
	}

	/** Attach the runtime sidebar search corpus without mutating persisted config fields. */
	private async attachSidebarSearchText(config: PromptConfig, promptDirPath: string): Promise<PromptConfig> {
		const sidebarSearchText = await this.buildSidebarSearchText(promptDirPath, config.httpExamples || '');
		return {
			...config,
			sidebarSearchText,
		};
	}

	/** Serialize only persisted prompt-config fields and omit runtime-only state. */
	private serializeStoredPromptConfig(config: PromptConfig): string {
		const {
			progress: _progress,
			sidebarSearchText: _sidebarSearchText,
			...storedConfig
		} = config;

		return JSON.stringify(storedConfig, null, 2);
	}

	private directoryExistsSync(dirPath: string): boolean {
		try {
			return fs.statSync(dirPath).isDirectory();
		} catch {
			return false;
		}
	}

	/** Проверяет, что путь существует и указывает на файл. */
	private fileExistsSync(filePath: string): boolean {
		try {
			return fs.statSync(filePath).isFile();
		} catch {
			return false;
		}
	}

	/** Приводит абсолютный путь файла к формату, который хранится в config.json. */
	private toStoredContextFileReference(filePath: string): string {
		const normalizedFsPath = path.normalize(filePath);
		if (this.workspaceRoot) {
			const relativePath = path.relative(this.workspaceRoot, normalizedFsPath);
			if (relativePath && !relativePath.startsWith('..') && !path.isAbsolute(relativePath)) {
				return normalizeContextFileReference(relativePath);
			}
		}

		return normalizeContextFileReference(normalizedFsPath);
	}

	/** Разворачивает сохранённую ссылку на context file в абсолютный путь. */
	private resolveStoredContextFilePath(filePath: string): string | null {
		const normalizedReference = normalizeContextFileReference(filePath);
		if (!normalizedReference) {
			return null;
		}

		const expandedHomePath = normalizedReference.startsWith('~/')
			? path.join(os.homedir(), normalizedReference.slice(2))
			: normalizedReference.startsWith('~\\')
				? path.join(os.homedir(), normalizedReference.slice(2))
				: normalizedReference;

		if (isAbsoluteContextFileReference(expandedHomePath) || expandedHomePath.startsWith('//')) {
			return path.normalize(expandedHomePath);
		}

		if (!this.workspaceRoot) {
			return null;
		}

		return path.normalize(path.join(this.workspaceRoot, expandedHomePath));
	}

	/**
	 * Восстанавливает prompt-local ссылки на context files после rename/move папки prompt.
	 * Если старый путь уже не существует, но файл есть в текущем prompt/context, ссылка переписывается.
	 */
	private repairPromptContextFileReferences(
		contextFiles: string[] | undefined,
		promptDirPath: string,
	): { contextFiles: string[]; changed: boolean } {
		const rawNormalizedFiles = (contextFiles || [])
			.map(filePath => normalizeContextFileReference(filePath))
			.filter(Boolean);
		const normalizedFiles = dedupeContextFileReferences(rawNormalizedFiles);
		const nextFiles: string[] = [];
		const normalizedPromptDirPath = path.normalize(promptDirPath);
		const storageRoots = [this.storageDir, this.archiveStorageDir].map(root => path.normalize(root));
		let changed = JSON.stringify(rawNormalizedFiles) !== JSON.stringify(normalizedFiles);

		for (const filePath of normalizedFiles) {
			const resolvedPath = this.resolveStoredContextFilePath(filePath);
			let nextReference = filePath;

			if (resolvedPath && !this.fileExistsSync(resolvedPath)) {
				for (const storageRoot of storageRoots) {
					const relativePath = path.relative(storageRoot, resolvedPath);
					if (!relativePath || relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
						continue;
					}

					const segments = relativePath.split(path.sep).filter(Boolean);
					if (segments.length < 3 || segments[1] !== 'context') {
						continue;
					}

					const candidatePath = path.join(normalizedPromptDirPath, 'context', ...segments.slice(2));
					if (!this.fileExistsSync(candidatePath)) {
						continue;
					}

					nextReference = this.toStoredContextFileReference(candidatePath);
					break;
				}
			}

			if (nextReference !== filePath) {
				changed = true;
			}

			nextFiles.push(nextReference);
		}

		return { contextFiles: nextFiles, changed };
	}

	private resolvePromptStorageLocationSync(id: string): PromptStorageLocation | null {
		const normalizedId = (id || '').trim();
		if (!normalizedId) {
			return null;
		}

		const activeDir = this.promptDir(normalizedId, false);
		if (this.directoryExistsSync(activeDir)) {
			return { id: normalizedId, archived: false, dirPath: activeDir };
		}

		const archivedDir = this.promptDir(normalizedId, true);
		if (this.directoryExistsSync(archivedDir)) {
			return { id: normalizedId, archived: true, dirPath: archivedDir };
		}

		return null;
	}

	private normalizePromptId(baseId: string): string {
		const trimmed = (baseId || '').trim();
		return trimmed || 'prompt';
	}

	private isReservedPromptDirName(id: string): boolean {
		const name = (id || '').trim();
		return this.RESERVED_PROMPT_DIR_NAMES.has(name) || /^\.prompt-manager-stage-[a-z0-9]+$/i.test(name);
	}

	private ensurePromptUuid<T extends Prompt | PromptConfig>(prompt: T): T {
		prompt.promptUuid = (prompt.promptUuid || '').trim() || crypto.randomUUID();
		return prompt;
	}

	/** Восстанавливает identity по файлам при устаревшем кеше; тесты: storageServiceContextFiles.test.ts. */
	private async findPromptLocationByUuid(promptUuid: string, rejectAmbiguous = false): Promise<PromptStorageLocation | undefined> {
		const uuid = (promptUuid || '').trim();
		if (!uuid) { return undefined; }
		const cached = this._listCache?.filter(prompt => prompt.promptUuid === uuid) ?? [];
		// При переименовании из другого окна кеш не является источником истины.
		const scanRevision = this.listCacheRevision;
		// Поиск identity не читает plan.md, report.txt и вложения каждого промпта.
		const locations = await Promise.all([false, true].map(async archived => {
			const root = archived ? this.archiveStorageDir : this.storageDir;
			const entries = await fs.promises.readdir(root, { withFileTypes: true }).catch(error => {
				if (error.code === 'ENOENT') { return []; }
				throw error;
			});
			const candidates = entries.filter(entry => entry.isDirectory() && !this.isReservedPromptDirName(entry.name));
			return Promise.all(candidates.map(async entry => {
				const dirPath = path.join(root, entry.name);
				const config = await fs.promises.readFile(path.join(dirPath, this.CONFIG_FILE_NAME), 'utf-8')
					.catch(error => {
						if (error.code === 'ENOENT') { return undefined; }
						throw error;
					});
				if (!config) { return undefined; }
				try {
					if (promptUuidFromJson(config, dirPath) === uuid) { return { id: entry.name, archived, dirPath }; }
				} catch { /* Файлы с некорректным JSON также исключены из списка промптов. */ }
				return undefined;
			}));
		}));
		const matches = locations.flat().filter((entry): entry is PromptStorageLocation => Boolean(entry));
		if (matches.length > 1) {
			if (rejectAmbiguous) { throw new Error('Найдено несколько папок одного промпта. Уточните его каталог.'); }
			return undefined;
		}
		const found = matches[0];
		if (scanRevision === this.listCacheRevision && this._listCache) {
			for (const stale of cached) {
				if (!this.resolvePromptStorageLocationSync(stale.id)) { this.removeListCacheEntryFast(stale.id); }
			}
			if (found && !found.archived && !cached.some(entry => entry.id === found.id)) {
				const revision = this.listCacheRevision;
				const config = await this.readConfig(found.id, found, false);
				if (config?.promptUuid === uuid && revision === this.listCacheRevision) { this.updateListCacheEntryFast(config); }
			}
		}
		return found;
	}

	/** Открывает стабильный UUID даже после переименования в другом окне; тесты: storageServiceContextFiles.test.ts. */
	async getPromptByUuid(promptUuid: string, rejectAmbiguous = false): Promise<Prompt | null> {
		for (let attempt = 0; attempt < 2; attempt++) {
			const location = await this.findPromptLocationByUuid(promptUuid, rejectAmbiguous);
			if (!location) { return null; }
			const prompt = await this.readPromptAtLocation(location.id, location);
			if (prompt?.promptUuid === promptUuid.trim()) { return prompt; }
			// Папка могла переехать между поиском метаданных и чтением содержимого.
		}
		return null;
	}

	/** Восстанавливает каталог по UUID при смене slug, переиспользовании имени или переносе в архив. */
	private async locateStoredPrompt(id: string, uuid: string): Promise<PromptStorageLocation | null> {
		const direct = this.resolvePromptStorageLocationSync(id);
		if (direct && this.readStoredConfig(direct)?.promptUuid === uuid) { return direct; }
		return await this.findPromptLocationByUuid(uuid) ?? null;
	}

	/** Читает идентификатор с диска и допускает отсутствие файла только при первом сохранении. */
	private readStoredConfig(location: PromptStorageLocation | null): Partial<PromptConfig> | null {
		if (!location) { return null; }
		try {
			const config = JSON.parse(fs.readFileSync(path.join(location.dirPath, this.CONFIG_FILE_NAME), 'utf-8'));
			if (!config || typeof config !== 'object' || Array.isArray(config)) { return null; }
			if (typeof config.promptUuid === 'string') { config.promptUuid = config.promptUuid.trim(); }
			return config;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') { return null; }
			throw error;
		}
	}

	/** Чтение старого формата добавляет report.txt только в существующую папку и сохраняет параллельную запись. */
	private async ensurePromptReportFile(id: string, reportContent: string = '', archived: boolean = false): Promise<void> {
		const reportPath = path.join(this.promptDir(id, archived), 'report.txt');
		try {
			await fs.promises.writeFile(reportPath, reportContent, { flag: 'wx' });
			this.markInternalWatchedPromptFileWrite(vscode.Uri.file(reportPath));
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code;
			if (code !== 'EEXIST' && code !== 'ENOENT') { throw error; }
		}
	}

	/** Get absolute URI to prompt.md for prompt id */
	getPromptMarkdownUri(id: string): vscode.Uri {
		return vscode.Uri.file(path.join(this.getPromptDirectoryPath(id), 'prompt.md'));
	}

	/** Get absolute URI to report.txt for prompt id */
	getPromptReportUri(id: string): vscode.Uri {
		return vscode.Uri.file(path.join(this.getPromptDirectoryPath(id), 'report.txt'));
	}

	/** Get absolute URI to config.json for prompt id */
	getPromptConfigUri(id: string): vscode.Uri {
		return vscode.Uri.file(path.join(this.getPromptDirectoryPath(id), 'config.json'));
	}

	/** Get absolute URI to plan.md for prompt id */
	getPromptPlanUri(id: string): vscode.Uri {
		return vscode.Uri.file(path.join(this.getPromptDirectoryPath(id), 'plan.md'));
	}

	/** Mark an internally-authored watched prompt file write so external-sync watchers can ignore the echo. */
	markInternalWatchedPromptFileWrite(uri: vscode.Uri): void {
		this.markInternalWatchedFileWrite(uri.fsPath);
	}

	/** Get absolute path to storage directory */
	getStorageDirectoryPath(): string {
		return this.storageDir;
	}

	/**
	 * Сохраняет выбранную задачу без чтения текста и отчёта; проверки: storageServiceContextFiles.test.ts.
	 * onlyIfUnset восстанавливает начальное выделение, только если ещё не зарегистрирован другой выбор.
	 */
	saveActiveTask(
		promptId: string | null,
		promptUuid?: string | null,
		options: { onlyIfUnset?: boolean } = {},
	): Promise<void> {
		if (options.onlyIfUnset && this.activeTaskRequestVersion > 0) {
			return this.activeTaskWriteQueue;
		}
		// Версию фиксируем до первого await, чтобы медленное чтение не меняло порядок пользовательских действий.
		const requestVersion = ++this.activeTaskRequestVersion;
		const id = (promptId || '').trim();
		const uuid = (promptUuid || '').trim();
		const writeTask = this.activeTaskWriteQueue.then(async () => {
			if (requestVersion !== this.activeTaskRequestVersion) {
				return;
			}

			// Пустой выбор и новый несохранённый промпт явно снимают прежнюю активную задачу.
			let activeTask: (Pick<PromptConfig, 'id' | 'promptUuid' | 'taskNumber' | 'title' | 'archived'> & {
				/** Абсолютный путь к фактической папке, включая архив и переименование. */
				promptDirectory: string;
			}) | null = null;
			if (id && id !== '__new__') {
				// Идентификатор каталога не должен позволять читать конфигурацию за пределами хранилища.
				if (id === '.' || id === '..' || /[/\\\0]/.test(id) || this.isReservedPromptDirName(id)) {
					return;
				}
				const location = uuid ? await this.locateStoredPrompt(id, uuid) : this.resolvePromptStorageLocationSync(id);
				if (!location) { return; }
				const raw = await vscode.workspace.fs.readFile(vscode.Uri.file(path.join(location.dirPath, this.CONFIG_FILE_NAME)));
				const config = JSON.parse(Buffer.from(raw).toString('utf8')) as Partial<PromptConfig> | null;
				if (!config || typeof config !== 'object' || Array.isArray(config) || (uuid && config.promptUuid !== uuid)) { return; }
				activeTask = {
					id: location.id,
					promptUuid: typeof config.promptUuid === 'string' ? config.promptUuid : '',
					taskNumber: typeof config.taskNumber === 'string' ? config.taskNumber : '',
					title: typeof config.title === 'string' ? config.title : '',
					archived: location.archived,
					promptDirectory: path.resolve(location.dirPath),
				};
			}
			if (requestVersion !== this.activeTaskRequestVersion) {
				return;
			}

			// Публикуем готовый JSON атомарной заменой, чтобы внешний читатель не увидел частичную запись.
			await this.ensureStorageDir();
			const targetPath = path.join(this.storageDir, 'task-active.json');
			const temporaryPath = `${targetPath}.${crypto.randomUUID()}.tmp`;
			try {
				await fs.promises.writeFile(temporaryPath, `${JSON.stringify(activeTask, null, 2)}\n`, 'utf-8');
				if (requestVersion === this.activeTaskRequestVersion) {
					await fs.promises.rename(temporaryPath, targetPath);
				}
			} finally {
				await fs.promises.rm(temporaryPath, { force: true });
			}
		});
		// Ошибка не ломает открытие редактора и не блокирует сохранение следующего выбора.
		this.activeTaskWriteQueue = writeTask.catch(() => {
			appendPromptManagerLog('[storage] Не удалось сохранить task-active.json.');
		});
		return this.activeTaskWriteQueue;
	}

	/** Get absolute path to a prompt folder */
	getPromptDirectoryPath(id: string): string {
		return this.resolvePromptStorageLocationSync(id)?.dirPath || this.promptDir(id, false);
	}

	/** Путь для шаблона существует и принадлежит открытому промпту, включая архив и старый формат UUID. */
	getSavedPromptDirectoryPath(id: string, uuid: string, inArchive = false): string | undefined {
		if (!id || !uuid || id === '__new__' || id === '.' || id === '..' || /[/\\\0]/.test(id) || this.isReservedPromptDirName(id)) return;
		// Active and archived prompts can reuse a folder name. Resolve the actual open prompt by identity.
		for (const archived of [inArchive, !inArchive]) {
			const dirPath = this.promptDir(id, archived);
			const config = this.readStoredConfig({ id, archived, dirPath });
			if (config) {
				const stored = typeof config.promptUuid === 'string' && config.promptUuid.trim();
				if ((stored || legacyPromptUuid(dirPath)) === uuid) return dirPath;
			}
		}
		return undefined;
	}

	private initializePromptConfigWatcher(): void {
		if (this.promptConfigWatcher) {
			return;
		}

		const configWatcher = vscode.workspace.createFileSystemWatcher(
			new vscode.RelativePattern(this.workspaceRoot, `${this.STORAGE_DIR}/**/${this.CONFIG_FILE_NAME}`)
		);
		const planWatcher = vscode.workspace.createFileSystemWatcher(
			new vscode.RelativePattern(this.workspaceRoot, `${this.STORAGE_DIR}/**/${this.PLAN_FILE_NAME}`)
		);
		const reportWatcher = vscode.workspace.createFileSystemWatcher(
			new vscode.RelativePattern(this.workspaceRoot, `${this.STORAGE_DIR}/**/${this.REPORT_FILE_NAME}`)
		);

		this.promptConfigWatcher = configWatcher;
		this.promptConfigWatcherDisposables = [
			configWatcher,
			configWatcher.onDidCreate((uri) => {
				void this.handleWatchedPromptConfigChange(uri, 'created');
			}),
			configWatcher.onDidChange((uri) => {
				void this.handleWatchedPromptConfigChange(uri, 'changed');
			}),
			configWatcher.onDidDelete((uri) => {
				void this.handleWatchedPromptConfigChange(uri, 'deleted');
			}),
			planWatcher,
			planWatcher.onDidCreate((uri) => {
				void this.handleWatchedPromptSearchSupportFileChange(uri, this.PLAN_FILE_NAME);
			}),
			planWatcher.onDidChange((uri) => {
				void this.handleWatchedPromptSearchSupportFileChange(uri, this.PLAN_FILE_NAME);
			}),
			planWatcher.onDidDelete((uri) => {
				void this.handleWatchedPromptSearchSupportFileChange(uri, this.PLAN_FILE_NAME);
			}),
			reportWatcher,
			reportWatcher.onDidCreate((uri) => {
				void this.handleWatchedPromptSearchSupportFileChange(uri, this.REPORT_FILE_NAME);
			}),
			reportWatcher.onDidChange((uri) => {
				void this.handleWatchedPromptSearchSupportFileChange(uri, this.REPORT_FILE_NAME);
			}),
			reportWatcher.onDidDelete((uri) => {
				void this.handleWatchedPromptSearchSupportFileChange(uri, this.REPORT_FILE_NAME);
			}),
		];
	}

	private clearExternalConfigChangeTimer(): void {
		if (!this.externalConfigChangeTimer) {
			return;
		}

		clearTimeout(this.externalConfigChangeTimer);
		this.externalConfigChangeTimer = null;
	}

	private cleanupInternalWatchedFileWriteSuppression(now: number = Date.now()): void {
		for (const [filePath, expiresAt] of this.internalWatchedFileWriteSuppressionByPath.entries()) {
			if (expiresAt <= now) {
				this.internalWatchedFileWriteSuppressionByPath.delete(filePath);
			}
		}
	}

	private markInternalWatchedFileWrite(filePath: string): void {
		const normalizedPath = path.normalize(filePath);
		const now = Date.now();
		this.cleanupInternalWatchedFileWriteSuppression(now);
		this.internalWatchedFileWriteSuppressionByPath.set(normalizedPath, now + this.INTERNAL_CONFIG_WRITE_SUPPRESS_MS);
	}

	private shouldIgnoreInternalWatchedFileChange(uri: vscode.Uri): boolean {
		const normalizedPath = path.normalize(uri.fsPath);
		const now = Date.now();
		this.cleanupInternalWatchedFileWriteSuppression(now);
		const expiresAt = this.internalWatchedFileWriteSuppressionByPath.get(normalizedPath);
		return typeof expiresAt === 'number' && expiresAt > now;
	}

	/** Запоминает точные байты записи, не скрывая изменения другого окна в течение suppression-интервала. */
	private markInternalConfigWrite(configPath: string, content: string): void {
		const now = Date.now();
		for (const [key, entry] of this.internalConfigWrites) {
			if (entry.expiresAt <= now) { this.internalConfigWrites.delete(key); }
		}
		this.internalConfigWrites.set(path.normalize(configPath), {
			content, expiresAt: now + this.INTERNAL_CONFIG_WRITE_SUPPRESS_MS,
		});
	}

	/** Подавляет только совпадающее эхо записи; тесты: storageServiceContextFiles.test.ts. */
	private async shouldIgnoreWatchedPromptConfigChange(uri: vscode.Uri): Promise<boolean> {
		const key = path.normalize(uri.fsPath);
		const ownWrite = this.internalConfigWrites.get(key);
		if (!ownWrite) { return false; }
		if (ownWrite.expiresAt <= Date.now()) {
			this.internalConfigWrites.delete(key);
			return false;
		}
		try {
			const raw = await vscode.workspace.fs.readFile(uri);
			return Buffer.from(raw).toString('utf-8') === ownWrite.content;
		} catch {
			return false;
		}
	}

	/** Регистрирует чтение папки до await; более новое событие отменяет прежний результат. */
	private beginPromptFileRead(directory: string): number {
		this.listCacheRevision++;
		const version = ++this.promptFileReadSequence;
		this.pendingPromptReadsByDirectory.set(directory, version);
		return version;
	}

	private shouldIgnoreWatchedPromptSearchSupportFileChange(uri: vscode.Uri): boolean {
		return this.shouldIgnoreInternalWatchedFileChange(uri);
	}

	private resolvePromptStorageFilePathDetails(
		uri: vscode.Uri,
		expectedFileName: string,
	): { id: string; archived: boolean } | null {
		const normalizedFilePath = path.normalize(uri.fsPath);
		const archiveRoot = path.normalize(this.archiveStorageDir);
		const activeRoot = path.normalize(this.storageDir);

		if (normalizedFilePath.startsWith(`${archiveRoot}${path.sep}`)) {
			const relativePath = path.relative(archiveRoot, normalizedFilePath);
			const segments = relativePath.split(path.sep).filter(Boolean);
			if (segments.length === 2 && segments[1] === expectedFileName && !this.isReservedPromptDirName(segments[0])) {
				return { id: segments[0], archived: true };
			}
			return null;
		}

		if (!normalizedFilePath.startsWith(`${activeRoot}${path.sep}`)) {
			return null;
		}

		const relativePath = path.relative(activeRoot, normalizedFilePath);
		const segments = relativePath.split(path.sep).filter(Boolean);
		if (segments.length !== 2 || segments[1] !== expectedFileName || this.isReservedPromptDirName(segments[0])) {
			return null;
		}

		return { id: segments[0], archived: false };
	}

	private resolvePromptConfigPathDetails(uri: vscode.Uri): { id: string; archived: boolean } | null {
		return this.resolvePromptStorageFilePathDetails(uri, this.CONFIG_FILE_NAME);
	}

	private queueExternalPromptConfigChange(change: ExternalPromptConfigChange): void {
		const queueKey = `${change.archived ? 'archive' : 'active'}:${change.id}`;
		this.pendingExternalConfigChanges.set(queueKey, change);
		this.clearExternalConfigChangeTimer();
		this.externalConfigChangeTimer = setTimeout(() => {
			this.externalConfigChangeTimer = null;
			const changes = [...this.pendingExternalConfigChanges.values()];
			this.pendingExternalConfigChanges.clear();
			if (changes.length > 0) {
				this._onDidExternalPromptConfigChange.fire(changes);
			}
		}, this.EXTERNAL_CONFIG_CHANGE_DEBOUNCE_MS);
	}

	private async resolvePromptConfigFileMtime(uri: vscode.Uri): Promise<number | null> {
		try {
			const stat = await vscode.workspace.fs.stat(uri);
			return typeof stat.mtime === 'number' && Number.isFinite(stat.mtime) ? stat.mtime : null;
		} catch {
			return null;
		}
	}

	/** Применяет только последнее файловое событие папки; тесты: storageServiceContextFiles.test.ts. */
	private async handleWatchedPromptConfigChange(
		uri: vscode.Uri,
		kind: ExternalPromptConfigChange['kind'],
	): Promise<void> {
		const directory = path.normalize(path.dirname(uri.fsPath));
		const version = this.beginPromptFileRead(directory);
		const isCurrent = (): boolean => this.pendingPromptReadsByDirectory.get(directory) === version;
		try {
			const pathDetails = this.resolvePromptConfigPathDetails(uri);
			if (!pathDetails) {
				return;
			}

			await this.listPrompts();
			if (await this.shouldIgnoreWatchedPromptConfigChange(uri) || !isCurrent()) { return; }

			if (kind === 'deleted') {
				if (!pathDetails.archived) {
					this.removeListCacheEntryFast(pathDetails.id);
				}
				this.queueExternalPromptConfigChange({
					id: pathDetails.id,
					archived: pathDetails.archived,
					kind,
					config: null,
					uri,
					externalChangedAt: Date.now(),
				});
				return;
			}

			const [config, fileMtimeMs] = await Promise.all([
				this.readConfig(pathDetails.id, { archived: pathDetails.archived, dirPath: path.dirname(uri.fsPath) }),
				this.resolvePromptConfigFileMtime(uri),
			]);

			if (!isCurrent()) { return; }
			if (!config) {
				if (!pathDetails.archived) {
					this.removeListCacheEntryFast(pathDetails.id);
				}
				return;
			}

			if (!pathDetails.archived) {
				this.updateListCacheEntryFast(config);
			}

			this.queueExternalPromptConfigChange({
				id: pathDetails.id,
				archived: pathDetails.archived,
				kind,
				config,
				uri,
				externalChangedAt: normalizePromptExternalChangedAt(config.updatedAt, fileMtimeMs),
			});
		} finally {
			if (isCurrent()) { this.pendingPromptReadsByDirectory.delete(directory); }
		}
	}

	/** Обновляет поиск после внешней правки плана/отчёта, отбрасывая устаревшее чтение папки. */
	private async handleWatchedPromptSearchSupportFileChange(
		uri: vscode.Uri,
		expectedFileName: string,
	): Promise<void> {
		if (this.shouldIgnoreWatchedPromptSearchSupportFileChange(uri)) {
			return;
		}

		const pathDetails = this.resolvePromptStorageFilePathDetails(uri, expectedFileName);
		if (!pathDetails) {
			return;
		}

		const directory = path.normalize(path.dirname(uri.fsPath));
		const version = this.beginPromptFileRead(directory);
		const isCurrent = (): boolean => this.pendingPromptReadsByDirectory.get(directory) === version;
		try {
			await this.listPrompts();
			const config = await this.readConfig(pathDetails.id, {
				archived: pathDetails.archived,
				dirPath: path.dirname(uri.fsPath),
			});
			if (!config || !isCurrent()) {
				return;
			}

			if (!pathDetails.archived) {
				this.updateListCacheEntryFast(config);
			}

			this.queueExternalPromptConfigChange({
				id: pathDetails.id,
				archived: pathDetails.archived,
				kind: 'changed',
				config,
				uri,
				externalChangedAt: Date.now(),
			});
		} finally {
			if (isCurrent()) { this.pendingPromptReadsByDirectory.delete(directory); }
		}
	}

	private promptHistoryDir(promptDir: string): vscode.Uri {
		return vscode.Uri.file(path.join(promptDir, this.HISTORY_DIR_NAME));
	}

	private normalizeHistoryReason(reason?: string): PromptHistoryReason {
		switch ((reason || '').trim()) {
			case 'manual':
			case 'autosave':
			case 'status-change':
			case 'switch':
			case 'start-chat':
			case 'restore':
				return reason as PromptHistoryReason;
			default:
				return 'system';
		}
	}

	private historyTrackedFingerprint(prompt: Prompt): string {
		const stable = {
			content: prompt.content,
			report: prompt.report,
			notes: prompt.notes,
			contextFiles: [...(prompt.contextFiles || [])].map(file => file.trim()).sort(),
		};
		return JSON.stringify(stable);
	}

	private makeHistoryEntryId(): string {
		const now = new Date();
		const ts = now.toISOString().replace(/[:.]/g, '-');
		const suffix = Math.random().toString(36).slice(2, 8);
		return `${ts}-${suffix}`;
	}

	private async readHistoryEntry(historyDir: vscode.Uri, entryId: string): Promise<PromptHistoryEntry | null> {
		const fileUri = vscode.Uri.joinPath(historyDir, `${entryId}.json`);
		try {
			const raw = await vscode.workspace.fs.readFile(fileUri);
			const parsed = JSON.parse(Buffer.from(raw).toString('utf-8')) as PromptHistoryEntry;
			if (!parsed || !parsed.id || !parsed.prompt || !parsed.promptId) {
				return null;
			}
			return parsed;
		} catch {
			return null;
		}
	}

	private async trimPromptHistory(dirUri: vscode.Uri, assertOwner: () => void): Promise<void> {
		let entries: [string, vscode.FileType][] = [];
		try {
			entries = await vscode.workspace.fs.readDirectory(dirUri);
		} catch {
			return;
		}

		const files = entries
			.filter(([name, type]) => type === vscode.FileType.File && name.endsWith('.json'))
			.map(([name]) => name)
			.sort((a, b) => b.localeCompare(a));

		if (files.length <= this.HISTORY_LIMIT) {
			return;
		}

		for (const file of files.slice(this.HISTORY_LIMIT)) {
			assertOwner();
			try {
				await vscode.workspace.fs.delete(vscode.Uri.joinPath(dirUri, file));
			} catch {
				// ignore trimming issues
			}
		}
	}

	private async getLatestHistoryEntry(historyDir: vscode.Uri): Promise<PromptHistoryEntry | null> {
		const list = await this.listHistoryAt(historyDir);
		if (list.length === 0) {
			return null;
		}
		return this.readHistoryEntry(historyDir, list[0].id);
	}

	/** Сохраняет предыдущее содержимое в истории текущего каталога, включая перенос в архив. */
	private async writeHistorySnapshot(
		prompt: Prompt, reason: PromptHistoryReason, location: PromptStorageLocation, assertOwner: () => void, nextPrompt?: Prompt,
	): Promise<void> {
		const historyDirUri = this.promptHistoryDir(location.dirPath);
		const latestEntry = await this.getLatestHistoryEntry(historyDirUri);
		if (latestEntry?.prompt && this.historyTrackedFingerprint(latestEntry.prompt) === this.historyTrackedFingerprint(prompt)) {
			return;
		}

		if (nextPrompt && latestEntry && this.shouldThrottleHistorySnapshot(prompt, nextPrompt, reason, latestEntry)) {
			return;
		}
		assertOwner();
		try {
			await vscode.workspace.fs.stat(historyDirUri);
		} catch {
			assertOwner();
			await vscode.workspace.fs.createDirectory(historyDirUri);
		}

		const entry: PromptHistoryEntry = {
			id: this.makeHistoryEntryId(),
			promptId: location.id,
			createdAt: new Date().toISOString(),
			reason,
			prompt: JSON.parse(JSON.stringify(prompt)) as Prompt,
		};

		const entryUri = vscode.Uri.joinPath(historyDirUri, `${entry.id}.json`);
		assertOwner();
		await vscode.workspace.fs.writeFile(entryUri, Buffer.from(JSON.stringify(entry, null, 2), 'utf-8'));
		await this.trimPromptHistory(historyDirUri, assertOwner);
	}

	/** Throttle only automatic content edits against the last snapshot in this prompt's physical directory. */
	private shouldThrottleHistorySnapshot(
		previousPrompt: Prompt,
		nextPrompt: Prompt,
		reason: PromptHistoryReason,
		latestEntry: PromptHistoryEntry,
	): boolean {
		if (reason === 'manual' || previousPrompt.report !== nextPrompt.report || previousPrompt.notes !== nextPrompt.notes) {
			return false;
		}
		const previousFiles = [...(previousPrompt.contextFiles || [])].map(file => file.trim()).sort();
		const nextFiles = [...(nextPrompt.contextFiles || [])].map(file => file.trim()).sort();
		return JSON.stringify(previousFiles) === JSON.stringify(nextFiles)
			&& Date.now() - Date.parse(latestEntry.createdAt) < this.HISTORY_WINDOW_MS;
	}

	/** Фоновая запись истории — не блокирует основной поток сохранения */
	private async captureHistorySnapshotInBackground(
		existingPrompt: Prompt | null,
		nextPrompt: Prompt,
		reason: PromptHistoryReason,
	): Promise<void> {
		if (!existingPrompt?.id || this.historyTrackedFingerprint(existingPrompt) === this.historyTrackedFingerprint(nextPrompt)) {
			return;
		}
		try {
			await this.withPromptWriteLock(existingPrompt.promptUuid, async assertOwner => {
				const location = await this.locateStoredPrompt(existingPrompt.id, existingPrompt.promptUuid);
				if (location) { await this.writeHistorySnapshot(existingPrompt, reason, location, assertOwner, nextPrompt); }
			});
		} catch {
			// Ошибка записи истории не должна влиять на работу расширения
		}
	}

	/** Читает кеш или явно пересобирает его из папок; тесты: storageServiceContextFiles.test.ts. */
	async listPrompts(options?: { includeArchived?: boolean; forceRefresh?: boolean; verifyFolders?: boolean }): Promise<PromptConfig[]> {
		if (options?.forceRefresh) {
			await this.refreshListCacheFromDisk();
		}
		await this.ensureStorageDir();
		if (this.listCacheRefreshTask) {
			// Автоматическое обновление sidebar не должно обогнать ручное со старым кешем.
			// Ошибку получает ручная команда; обычные читатели продолжают работать с сохранённым кешем.
			await this.listCacheRefreshTask.catch(() => undefined);
		}

		if (this._listCache === null) {
			if (!this.listCacheLoadTask) {
				this.listCacheLoadTask = (async () => {
					const cached = await this.readListCache();
					if (this._listCache === null) {
						if (cached) { this._listCache = cached; }
						else { await this._scanAndCachePrompts(); }
					}
				})().finally(() => { this.listCacheLoadTask = null; });
			}
			await this.listCacheLoadTask;
		} else if (options?.verifyFolders && !options.forceRefresh) {
			const previous = this._listCache;
			const verified = await this.reconcileCachedPromptFolders(previous).catch(() => previous);
			if (this._listCache === previous && verified !== previous) { await this.writeListCache(verified); }
		}
		const prompts = this._listCache || [];
		if (!options?.includeArchived) {
			return prompts;
		}

		const archivedPrompts = await this.listArchivedPrompts();
		return [...prompts, ...archivedPrompts];
	}

	/** Восстанавливает список даже после пропущенного watcher-события; тесты: storageServiceContextFiles.test.ts. */
	private refreshListCacheFromDisk(): Promise<void> {
		if (this.listCacheRefreshTask) { return this.listCacheRefreshTask; }
		this.listCacheRefreshTask = (async () => {
			await this.ensureStorageDir();
			await this.listCacheLoadTask;
			// Запоздавшее чтение старой папки и фоновый обход не отменяют явное обновление.
			this.pendingPromptReadsByDirectory.clear();
			this.listCacheRevision++;
			for (let attempt = 0; attempt < 3; attempt++) {
				const revision = this.listCacheRevision;
				const prompts = await this.readPromptConfigsFromDirectory(this.storageDir, false, true);
				if (revision !== this.listCacheRevision) { continue; }
				await this.writeListCache(prompts);
				return;
			}
			// При непрерывных изменениях сохраняем действующий кеш и позволяем повторить обновление.
			throw new Error('Список промптов изменяется во время чтения. Повторите обновление.');
		})().finally(() => { this.listCacheRefreshTask = null; });
		return this.listCacheRefreshTask;
	}

	async listArchivedPrompts(): Promise<PromptConfig[]> {
		await this.ensureStorageDir();
		return this.readPromptConfigsFromDirectory(this.archiveStorageDir, true);
	}

	/** При явном обновлении ошибка доступа не превращается в успешный пустой список. */
	private async readPromptConfigsFromDirectory(
		dirPath: string, archived: boolean, throwOnDirectoryReadError = false,
	): Promise<PromptConfig[]> {
		let entries: [string, vscode.FileType][];
		try {
			entries = await vscode.workspace.fs.readDirectory(vscode.Uri.file(dirPath));
		} catch (error) {
			if (throwOnDirectoryReadError) { throw error; }
			return [];
		}

		const dirs = entries
			.filter(([name, type]) => type === vscode.FileType.Directory && !this.isReservedPromptDirName(name))
			.map(([name]) => name);
		const configs = await Promise.all(dirs.map(name => this.readConfig(name, {
			archived,
			dirPath: this.promptDir(name, archived),
		}).catch(() => null)));
		return configs.filter(Boolean) as PromptConfig[];
	}

	private async _scanAndCachePrompts(): Promise<void> {
		const prompts = await this.readPromptConfigsFromDirectory(this.storageDir, false);
		await this.writeListCache(prompts);
	}

	/** Publish normalized JSON while the UUID lock excludes saves and folder moves. */
	private async backfillPromptConfig(configPath: string, raw: Uint8Array, config: PromptConfig, lockKey: string): Promise<boolean> {
		return this.withPromptWriteLock(lockKey, async assertOwner => {
			// Opening the original for writing respects a read-only file even in a writable directory.
			const original = await fs.promises.open(configPath, 'r+');
			try {
				if (!(await original.readFile()).equals(raw)) { return false; }
				const stat = await original.stat();
				const temporaryPath = `${configPath}.${crypto.randomUUID()}.tmp`;
				const temporary = await fs.promises.open(temporaryPath, 'wx', stat.mode & 0o777);
				try {
					const content = this.serializeStoredPromptConfig(config);
					try {
						await temporary.writeFile(content);
						if (process.platform !== 'win32') {
							const target = await temporary.stat();
							if (target.uid !== stat.uid || target.gid !== stat.gid) { await temporary.chown(stat.uid, stat.gid); }
							await temporary.chmod(stat.mode & 0o777);
						}
					} finally {
						await temporary.close();
					}
					// External edits can bypass the extension's lock. Check the source before replacing it.
					if (!(await fs.promises.readFile(configPath)).equals(raw)) { return false; }
					assertOwner();
					this.markInternalConfigWrite(configPath, content);
					await fs.promises.rename(temporaryPath, configPath);
					return true;
				} finally {
					await fs.promises.rm(temporaryPath, { force: true });
				}
			} finally {
				await original.close();
			}
		});
	}

	/** Read config.json and optionally persist legacy fields outside an existing save lock. */
	private async readConfig(
		id: string, options?: { archived?: boolean; dirPath?: string }, persistRepairs = true,
	): Promise<PromptConfig | null> {
		const archived = options?.archived === true;
		const dirPath = options?.dirPath || this.promptDir(id, archived);
		const configPath = path.join(dirPath, this.CONFIG_FILE_NAME);
		try {
			const raw = await vscode.workspace.fs.readFile(vscode.Uri.file(configPath));
			const parsed = JSON.parse(Buffer.from(raw).toString('utf-8')) as Partial<PromptConfig>;
			const { config, shouldBackfillPromptUuid } = normalizeStoredPromptConfig(
				id,
				parsed,
				() => legacyPromptUuid(dirPath),
			);
			const repairedContextFiles = this.repairPromptContextFileReferences(config.contextFiles, dirPath);
			if (repairedContextFiles.changed) {
				config.contextFiles = repairedContextFiles.contextFiles;
			}

			config.archived = archived;
			const shouldBackfillArchived = archived ? parsed.archived !== true : parsed.archived === true;

			if (persistRepairs && (shouldBackfillPromptUuid || shouldBackfillArchived || repairedContextFiles.changed)) {
				const hasUuid = typeof parsed.promptUuid === 'string' && Boolean(parsed.promptUuid.trim());
				// A folder without a persisted UUID has the same relative name on every mounted workspace.
				const lockKey = hasUuid ? config.promptUuid : `legacy-folder/${archived ? 'archive/' : ''}${id}`;
				let published = false;
				try {
					published = await this.backfillPromptConfig(configPath, raw, config, lockKey);
				} catch (error) {
					if (!isWriteAccessDenied(error)) { throw error; }
				}
				if (!published) {
					const current = await this.readConfig(id, options, false);
					const sameFolder = !hasUuid && legacyPromptUuid(dirPath) === config.promptUuid;
					return sameFolder || current?.promptUuid === config.promptUuid ? current : null;
				}
			}

			return this.attachSidebarSearchText(config, dirPath);
		} catch {
			return null;
		}
	}

	/** Читает только текст без миграций и отчётов; проверки: storageServiceHoverPreview.test.ts. */
	async getPromptHoverPreview(target: PromptHoverTarget): Promise<PromptHoverPreviewResult> {
		// Вход webview не может задавать путь вне непосредственной папки промпта.
		if (!target || typeof target.id !== 'string' || !target.id.trim()
			|| /[/\\\x00]/.test(target.id) || target.id === '.' || target.id === '..'
			|| this.isReservedPromptDirName(target.id) || target.id === '__new__'
			|| typeof target.promptUuid !== 'string' || !target.promptUuid.trim()
			|| typeof target.archived !== 'boolean') {
			return { state: 'missing' };
		}
		try {
			// Проверяем реальные пути: симлинк не должен раскрывать файлы вне этой папки.
			const root = await fs.promises.realpath(target.archived ? this.archiveStorageDir : this.storageDir);
			const directory = await fs.promises.realpath(path.join(root, target.id));
			if (path.dirname(directory) !== root) { return { state: 'missing' }; }
			const [configPath, contentPath] = await Promise.all([
				fs.promises.realpath(path.join(directory, this.CONFIG_FILE_NAME)),
				fs.promises.realpath(path.join(directory, 'prompt.md')),
			]);
			if (path.dirname(configPath) !== directory || path.dirname(contentPath) !== directory) {
				return { state: 'missing' };
			}
			const readOwner = async () => promptUuidFromJson(await fs.promises.readFile(configPath, 'utf8'), directory);
			if (await readOwner() !== target.promptUuid) { return { state: 'missing' }; }
			const content = await fs.promises.readFile(contentPath, 'utf8');
			// Повторная проверка не даёт выдать текст другой задачи при замене папки во время чтения.
			if (await readOwner() !== target.promptUuid) { return { state: 'missing' }; }
			return { state: 'ready', content };
		} catch (error) {
			const code = (error as NodeJS.ErrnoException).code;
			return { state: code === 'ENOENT' || code === 'ENOTDIR' ? 'missing' : 'error' };
		}
	}

	/** Read full prompt (config + markdown) */
	getPrompt(id: string): Promise<Prompt | null> {
		return this.readPromptAtLocation(id, this.resolvePromptStorageLocationSync(id));
	}

	/** Читает данные из выбранного каталога, включая архив с повторно занятым именем. */
	private async readPromptAtLocation(id: string, location: PromptStorageLocation | null, underWriteLock = false): Promise<Prompt | null> {
		const promptStartedAt = Date.now();
		const normalizedPromptId = (id || '').trim();
		if (!location) {
			this.logStoragePerf('getPrompt.missingLocation', {
				promptId: normalizedPromptId,
				durationMs: Date.now() - promptStartedAt,
			});
			return null;
		}

		const configStartedAt = Date.now();
		const config = await this.readConfig(id, location, !underWriteLock);
		const configDurationMs = Date.now() - configStartedAt;
		if (!config) {
			this.logStoragePerf('getPrompt.missingConfig', {
				promptId: normalizedPromptId,
				archived: location.archived,
				configDurationMs,
				durationMs: Date.now() - promptStartedAt,
			});
			return null;
		}

		const mdPath = path.join(location.dirPath, 'prompt.md');
		const reportPath = path.join(location.dirPath, 'report.txt');
		const legacyReportPath = path.join(location.dirPath, 'report.md');

		// Параллельное чтение content и report для ускорения
		const fileReadStartedAt = Date.now();
		const [contentResult, reportResult] = await Promise.allSettled([
			vscode.workspace.fs.readFile(vscode.Uri.file(mdPath)),
			vscode.workspace.fs.readFile(vscode.Uri.file(reportPath)),
		]);
		const parallelReadDurationMs = Date.now() - fileReadStartedAt;

		const content = contentResult.status === 'fulfilled'
			? Buffer.from(contentResult.value).toString('utf-8')
			: '';

		let report = '';
		let hasReportTxt = true;
		let legacyReportReadDurationMs = 0;
		if (reportResult.status === 'fulfilled') {
			report = Buffer.from(reportResult.value).toString('utf-8');
		} else {
			hasReportTxt = false;
			const legacyReportStartedAt = Date.now();
			try {
				const raw = await vscode.workspace.fs.readFile(vscode.Uri.file(legacyReportPath));
				report = Buffer.from(raw).toString('utf-8');
			} catch {
				// No report file yet
			} finally {
				legacyReportReadDurationMs = Date.now() - legacyReportStartedAt;
			}
		}

		let ensureReportDurationMs = 0;
		if (!hasReportTxt) {
			const ensureReportStartedAt = Date.now();
			const migrateReport = async () => {
				if (this.readStoredConfig(location)?.promptUuid === config.promptUuid) {
					await this.ensurePromptReportFile(id, report, location.archived);
				}
			};
			try {
				if (underWriteLock) { await migrateReport(); }
				else { await this.withPromptWriteLock(config.promptUuid, migrateReport); }
			} catch (error) {
				if (!isWriteAccessDenied(error)) { throw error; }
			}
			ensureReportDurationMs = Date.now() - ensureReportStartedAt;
		}

		this.logStoragePerf('getPrompt.completed', {
			promptId: normalizedPromptId,
			archived: location.archived,
			configDurationMs,
			parallelReadDurationMs,
			legacyReportReadDurationMs,
			ensureReportDurationMs,
			contentReadStatus: contentResult.status,
			reportReadStatus: reportResult.status,
			contentSize: content.length,
			reportSize: report.length,
			contextFileCount: config.contextFiles.length,
			durationMs: Date.now() - promptStartedAt,
		});

		return { ...config, content, report };
	}

	/** Окна Desktop и Tunnel сериализуют сохранение одного UUID в общем хранилище. */
	async savePrompt(prompt: Prompt, options?: PromptSaveOptions): Promise<Prompt> {
		this.ensurePromptUuid(prompt);
		await this.ensureStorageDir();
		// A cold list scan may migrate other UUIDs. Finish it before locking a new prompt.
		if (!this._listCache && !options?.previousId && !options?.existingPrompt) {
			const target = this.resolvePromptStorageLocationSync(prompt.id);
			if (this.readStoredConfig(target)?.promptUuid !== prompt.promptUuid) { await this.listPrompts(); }
		}
		return this.withPromptWriteLock(prompt.promptUuid, assertOwner => this.saveLockedPrompt(prompt, assertOwner, options));
	}

	/** Фоновые записи истории и времени проверяют каталог под той же блокировкой, что и переименование. */
	private async withPromptWriteLock<T>(uuid: string, write: (assertOwner: () => void) => Promise<T>): Promise<T> {
		const hash = crypto.createHash('sha256').update(uuid).digest('hex');
		const key = path.join(path.dirname(this.storageDir), `.prompt-manager-save-${hash}`);
		return this.withStorageLock(key, write);
	}

	/** Общая файловая блокировка принадлежит текущей операции до публикации результата. */
	private async withStorageLock<T>(key: string, write: (assertOwner: () => void) => Promise<T>): Promise<T> {
		let compromised: Error | undefined;
		const assertOwner = () => { if (compromised) { throw compromised; } };
		const release = await lock(key, {
			realpath: false,
			// Потеря блокировки отклоняет операцию через её Promise. Ошибка из таймера не завершает Extension Host.
			onCompromised: error => { compromised = error; },
			retries: { retries: 60, factor: 1.3, minTimeout: 15, maxTimeout: 250 },
		});
		try {
			const result = await write(assertOwner);
			assertOwner();
			return result;
		} finally {
			if (!compromised) { await release(); }
		}
	}

	/** Проверка исходного каталога и перенос выполняются под одной блокировкой до окончания записи файлов. */
	private async saveLockedPrompt(
		prompt: Prompt, assertOwner: () => void, options?: PromptSaveOptions, sourceLocation?: PromptStorageLocation,
	): Promise<Prompt> {
		const provided = options?.existingPrompt;
		const expectedId = options?.previousId?.trim() || provided?.id;
		const sourceId = expectedId || prompt.id;
		const location = sourceLocation ?? this.resolvePromptStorageLocationSync(sourceId);
		const stored = this.readStoredConfig(location);
		const samePrompt = location && stored?.promptUuid === prompt.promptUuid;
		const staleArchive = samePrompt && (options?.formEdits
			? location.archived !== Boolean(prompt.archived) : location.archived && !prompt.archived);
		if (staleArchive || (!samePrompt && (expectedId || await this.findPromptLocationByUuid(prompt.promptUuid, true)))) {
			// Это запоздавший снимок перемещённой, удалённой или заменённой задачи.
			// Его статус и тексты нельзя переносить на актуальный промпт без повторного открытия.
			throw new Error('Каталог промпта изменился. Откройте актуальную версию перед сохранением.');
		}
		const previousId = samePrompt ? sourceId : undefined;
		const existingPrompt = previousId
			? (!options?.formEdits && !options?.reportEdit && provided?.id === previousId && provided.promptUuid === prompt.promptUuid
				? provided : await this.readPromptAtLocation(previousId, location, true))
			: null;
		if ((previousId || options?.formEdits) && !existingPrompt) {
			throw new Error('Не удалось прочитать исходный промпт для сохранения.');
		}
		// Другое окно могло записать текст после подготовки формы, но до получения блокировки.
		if (existingPrompt && options?.formEdits) {
			prompt = {
				...existingPrompt, ...options.formEdits,
				id: prompt.id, promptUuid: existingPrompt.promptUuid, archived: existingPrompt.archived,
			};
		}
		if (existingPrompt && options?.reportEdit) {
			const { base, value } = options.reportEdit;
			const diskReport = existingPrompt.report || '';
			if (value !== base && diskReport !== base && diskReport !== value) { throw new Error('REPORT_CONFLICT'); }
			prompt.report = value === base ? diskReport : value;
		}
		const reason = this.normalizeHistoryReason(options?.historyReason);
		const shouldCaptureHistory = !options?.skipHistory && Boolean(existingPrompt);
		const sourceArchived = Boolean(samePrompt && location.archived);
		const targetArchived = Boolean(prompt.archived || sourceArchived);
		prompt.archived = targetArchived;
		prompt.id = previousId === prompt.id && !this.isReservedPromptDirName(prompt.id)
			? this.normalizePromptId(prompt.id)
			: await this.uniqueId(prompt.id, previousId);

		const hasStableExistingPromptDirectory = previousId === prompt.id && sourceArchived === targetArchived;
		const dir = this.promptDir(prompt.id, targetArchived);
		assertOwner();
		if (previousId && !hasStableExistingPromptDirectory) {
			await this.renamePromptDirectory(previousId, prompt.id, {
				fromArchived: sourceArchived,
				toArchived: targetArchived,
			});
		} else if (!previousId && targetArchived) {
			await this.ensureArchiveStorageDir();
		}
		const repairedContextFiles = this.repairPromptContextFileReferences(prompt.contextFiles, dir);
		prompt.contextFiles = repairedContextFiles.contextFiles;

		// Проверяем актуальный файл после переноса каталога: снимок редактора может содержать устаревший ноль.
		const configPath = path.join(dir, this.CONFIG_FILE_NAME);
		const storedTime = previousId && prompt.timeSpentImplementing === 0
			? this.readStoredConfig({ id: prompt.id, archived: targetArchived, dirPath: dir })?.timeSpentImplementing
			: undefined;
		const preservedImplementingTime = prompt.timeSpentImplementing === 0
			&& typeof storedTime === 'number' && Number.isFinite(storedTime) && storedTime > 0 ? storedTime : 0;
		if (preservedImplementingTime) { prompt.timeSpentImplementing = preservedImplementingTime; }

		// Save config.json (without content field)
		const { content, report, progress: _progress, sidebarSearchText: _sidebarSearchText, ...config } = prompt;
		config.updatedAt = new Date().toISOString();
		config.archived = targetArchived;

		const configJson = this.serializeStoredPromptConfig(config);
		const nextContent = content || '';
		const nextReport = report || '';
		const shouldWritePromptContent = !existingPrompt || (existingPrompt.content || '') !== nextContent;
		const shouldWriteReportContent = !existingPrompt || (existingPrompt.report || '') !== nextReport;
		const canSkipStableStructureChecks = Boolean(
			hasStableExistingPromptDirectory
			&& !shouldWritePromptContent
			&& !shouldWriteReportContent
			&& !repairedContextFiles.changed,
		);
		// Ставим suppression до локальной записи, чтобы watcher не подхватил наш же config.json.
		this.listCacheRevision++;
		this.pendingPromptReadsByDirectory.delete(path.normalize(dir));
		this.markInternalConfigWrite(configPath, configJson);
		// Первый save становится виден только с полным набором файлов. Сбой оставляет slug свободным для повтора.
		// The private wrapper inherits the destination's group and default ACL, as does its ordinary child.
		const stage = previousId ? null : await fs.promises.mkdtemp(path.join(path.dirname(dir), '.prompt-manager-stage-'));
		const writeDir = stage ? path.join(stage, 'prompt') : dir;
		try {
			assertOwner();
			if (stage) { await fs.promises.mkdir(writeDir); }
			if (canSkipStableStructureChecks) {
				fs.writeFileSync(configPath, configJson, 'utf-8');
			} else {
				const writes: Array<PromiseLike<unknown>> = [
					vscode.workspace.fs.writeFile(vscode.Uri.file(path.join(writeDir, this.CONFIG_FILE_NAME)), Buffer.from(configJson)),
					fs.promises.mkdir(path.join(writeDir, 'context')).catch(error => {
						if (error.code !== 'EEXIST') { throw error; }
					}),
				];
				if (shouldWritePromptContent) {
					writes.push(vscode.workspace.fs.writeFile(vscode.Uri.file(path.join(writeDir, 'prompt.md')), Buffer.from(nextContent)));
				}
				if (shouldWriteReportContent) {
					this.markInternalWatchedPromptFileWrite(vscode.Uri.file(path.join(dir, 'report.txt')));
					writes.push(vscode.workspace.fs.writeFile(vscode.Uri.file(path.join(writeDir, 'report.txt')), Buffer.from(nextReport)));
				} else {
					writes.push(this.ensurePromptReportFile(prompt.id, '', targetArchived));
				}
				// Завершаем все записи до освобождения блокировки или удаления временной папки.
				const results = await Promise.allSettled(writes);
				for (const result of results) {
					if (result.status === 'rejected') { throw result.reason; }
				}
			}
			if (stage) {
				assertOwner();
				await vscode.workspace.fs.rename(vscode.Uri.file(writeDir), vscode.Uri.file(dir), { overwrite: false });
			}
		} finally {
			if (stage) { await fs.promises.rm(stage, { recursive: true, force: true }); }
		}

		// История стартует после durable write, чтобы не конкурировать с первым status-save.
		if (shouldCaptureHistory) {
			this.scheduleBackgroundStorageTask(
				() => this.captureHistorySnapshotInBackground(existingPrompt, prompt, reason),
				canSkipStableStructureChecks ? 1000 : 0,
			);
		}

		// Старый формат можно удалить только из той же папки, пока она принадлежит текущему UUID.
		const legacyReportPath = path.join(dir, 'report.md');
		if (fs.existsSync(legacyReportPath)) {
			assertOwner();
			await fs.promises.unlink(legacyReportPath).catch(error => {
				if (error.code !== 'ENOENT') { this.logStoragePerf('legacyReportCleanup.failed', { promptId: prompt.id }); }
			});
		}

		// Daily time stays off the visible save path and is serialized per prompt to avoid lost deltas.
		if (existingPrompt) {
			// Сохранённое извне время уже учтено: его восстановление не является новым приростом за сегодня.
			const dailyTimeBasePrompt = preservedImplementingTime > 0
				? { ...existingPrompt, timeSpentImplementing: preservedImplementingTime }
				: existingPrompt;
			this.scheduleBackgroundStorageTask(
				() => this.enqueueDailyTimeUpdate(prompt.id, dailyTimeBasePrompt, prompt),
				canSkipStableStructureChecks ? 1000 : 0,
			);
		}

		const cachedConfig = await this.attachSidebarSearchText(config, dir);

		// Обновление in-memory кэша — мгновенно; файловая запись в фоне
		// Restoring an archived revision never removes an active prompt with the same folder name.
		if (!sourceLocation?.archived) {
			this.updateListCacheEntryFast(cachedConfig, previousId && previousId !== prompt.id ? previousId : undefined);
		}

		// Возвращаем полный Prompt (config + content + report) чтобы не требовался повторный getPrompt()
		return { ...cachedConfig, content, report };
	}

	/** Bind a history operation to the selected folder and reject a later occupant with the same name. */
	private async resolveHistoryOwner(promptId: string, expected?: Pick<Prompt, 'promptUuid' | 'archived'>) {
		const archived = Boolean(expected?.archived);
		const location = expected
			? { id: promptId, archived, dirPath: this.promptDir(promptId, archived) }
			: this.resolvePromptStorageLocationSync(promptId);
		if (!location) { return null; }
		const config = await this.readConfig(promptId, location, !expected);
		if (!config || (expected && config.promptUuid !== expected.promptUuid)) { return null; }
		return { location, promptUuid: config.promptUuid };
	}

	async listPromptHistory(promptId: string, expected?: Pick<Prompt, 'promptUuid' | 'archived'>) {
		const owner = await this.resolveHistoryOwner(promptId, expected);
		return owner ? this.listHistoryAt(this.promptHistoryDir(owner.location.dirPath)) : [];
	}

	/** Read every summary from the same directory even when active and archived prompts share a name. */
	private async listHistoryAt(dirUri: vscode.Uri): Promise<Array<Pick<PromptHistoryEntry, 'id' | 'createdAt' | 'reason'>>> {
		let entries: [string, vscode.FileType][] = [];
		try {
			entries = await vscode.workspace.fs.readDirectory(dirUri);
		} catch {
			return [];
		}

		const result: Array<{ id: string; createdAt: string; reason: PromptHistoryReason }> = [];
		for (const [name, type] of entries) {
			if (type !== vscode.FileType.File || !name.endsWith('.json')) {
				continue;
			}
			const id = name.slice(0, -5);
			const entry = await this.readHistoryEntry(dirUri, id);
			if (!entry) {
				continue;
			}
			result.push({ id: entry.id, createdAt: entry.createdAt, reason: entry.reason });
		}

		return result.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
	}

	async restorePromptHistory(
		promptId: string, entryId: string, expected?: Pick<Prompt, 'promptUuid' | 'archived'>,
	): Promise<Prompt | null> {
		const selected = await this.resolveHistoryOwner(promptId, expected);
		if (!selected) { return null; }
		const { location } = selected;

		// A restore must see the current binding and record the previous content before releasing the owner's lock.
		return this.withPromptWriteLock(selected.promptUuid, async assertOwner => {
			if (this.readStoredConfig(location)?.promptUuid !== selected.promptUuid) { return null; }
			const targetEntry = await this.readHistoryEntry(this.promptHistoryDir(location.dirPath), entryId);
			if (!targetEntry) { return null; }
			const current = await this.readPromptAtLocation(promptId, location, true);
			if (current?.promptUuid !== selected.promptUuid) { return null; }
			const restored: Prompt = { ...targetEntry.prompt, id: promptId, promptUuid: current.promptUuid, archived: current.archived };
			if (targetEntry.prompt.promptUuid !== current.promptUuid) {
				// Imported history may contain the original prompt's session or pending launch.
				restored.claudeChat = current.claudeChat;
			}

			if (this.historyTrackedFingerprint(current) !== this.historyTrackedFingerprint(restored)) {
				await this.writeHistorySnapshot(current, 'restore', location, assertOwner);
			}
			return this.saveLockedPrompt(restored, assertOwner, { skipHistory: true, existingPrompt: current }, location);
		});
	}

	/** Delete a prompt folder and notify linked-note consumers only after deletion is confirmed. */
	async deletePrompt(target: Pick<PromptConfig, 'id' | 'promptUuid' | 'archived'>): Promise<boolean> {
		const { id, promptUuid, archived } = target;
		if (!id || id === '.' || id === '..' || id === '__new__' || /[/\\\0]/.test(id)
			|| this.isReservedPromptDirName(id) || !promptUuid || typeof archived !== 'boolean') { return false; }
		const dir = this.promptDir(id, archived);
		const deleted = await this.withPromptWriteLock(promptUuid, async assertOwner => {
			const stored = this.readStoredConfig({ id, archived, dirPath: dir });
			if (!stored || (stored.promptUuid?.trim() || legacyPromptUuid(dir)) !== promptUuid) { return false; }
			assertOwner();
			await vscode.workspace.fs.delete(vscode.Uri.file(dir), { recursive: true });
			return true;
		});
		if (deleted) {
			if (!archived) { await this.removeListCacheEntry(id); }
			// Старые ссылки заметок содержат только имя. В другой области может остаться одноимённая запись.
			if (!(await this.exists(id))) { this._onDidDeletePrompt.fire({ id, promptUuid }); }
		}
		return deleted;
	}

	/** Создаёт независимую копию без привязок чата; проверка: tests/storageServiceContextFiles.test.ts. */
	async duplicatePrompt(sourceId: string, newId: string): Promise<Prompt | null> {
		const source = await this.getPrompt(sourceId);
		if (!source) { return null; }

		const now = new Date().toISOString();
		const duplicate: Prompt = {
			...source,
			id: newId,
			promptUuid: '',
			archived: false,
			title: `${source.title} (copy)`,
			chatSessionIds: [],
			timeSpentWriting: 0,
			timeSpentImplementing: 0,
			timeSpentOnTask: 0,
			timeSpentUntracked: 0,
			createdAt: now,
			updatedAt: now,
		};

		// Копия не получает права переименовывать и учитывать время исходного разговора.
		delete duplicate.claudeChat;
		await this.savePrompt(duplicate);
		return duplicate;
	}

	/** Check if prompt id exists */
	async exists(id: string): Promise<boolean> {
		return this.resolvePromptStorageLocationSync(id) !== null;
	}

	/** Generate a unique id by appending number if needed */
	async uniqueId(baseId: string, excludeId?: string): Promise<string> {
		const normalizedBaseId = this.normalizePromptId(baseId);
		let id = normalizedBaseId;
		let counter = 1;
		while (this.isReservedPromptDirName(id) || ((await this.exists(id)) && id !== excludeId)) {
			id = `${normalizedBaseId}-${counter}`;
			counter++;
		}
		return id;
	}

	/** Импорт публикует самостоятельную копию с новым UUID вместе со всеми вложениями. */
	async importPrompt(sourceFolder: string): Promise<Prompt | null> {
		await this.listPrompts();
		// A source tree containing the destination would recursively copy the import into itself.
		const [sourceRoot, storageRoot] = await Promise.all([sourceFolder, this.storageDir].map(dir => fs.promises.realpath(dir)));
		const relativeStorage = path.relative(sourceRoot, storageRoot);
		if (!path.isAbsolute(relativeStorage) && relativeStorage.split(path.sep)[0] !== '..') { return null; }
		const newId = await this.uniqueId(path.basename(sourceFolder));
		const stage = await fs.promises.mkdtemp(path.join(this.storageDir, '.prompt-manager-stage-'));
		const importDir = path.join(stage, 'prompt');
		try {
			await this.copyDirectory(vscode.Uri.file(sourceFolder), vscode.Uri.file(importDir));
			const configPath = path.join(importDir, this.CONFIG_FILE_NAME);
			let config: Partial<PromptConfig> | null;
			try {
				config = this.readStoredConfig({ id: newId, archived: false, dirPath: importDir });
			} catch (error) {
				if (error instanceof SyntaxError) { return null; }
				throw error;
			}
			if (!config) { return null; }
			config.id = newId;
			config.promptUuid = crypto.randomUUID();
			config.archived = false;
			config.updatedAt = new Date().toISOString();
			delete config.claudeChat;
			await fs.promises.writeFile(configPath, JSON.stringify(config, null, 2), 'utf8');
			await vscode.workspace.fs.rename(vscode.Uri.file(importDir), vscode.Uri.file(this.promptDir(newId)), { overwrite: false });
		} finally {
			await fs.promises.rm(stage, { recursive: true, force: true });
		}
		const imported = await this.getPrompt(newId);
		if (imported) {
			const { content, report, ...config } = imported;
			this.updateListCacheEntryFast(config);
		}
		return imported;
	}

	/** Export a prompt to an external folder */
	async exportPrompt(id: string, targetFolder: string): Promise<void> {
		const sourceDir = this.getPromptDirectoryPath(id);
		const targetDir = path.join(targetFolder, id);

		await this.copyDirectory(
			vscode.Uri.file(sourceDir),
			vscode.Uri.file(targetDir)
		);
	}

	/** Read daily time data for a prompt */
	async getDailyTime(promptId: string, dirPath = this.getPromptDirectoryPath(promptId)): Promise<DailyTimeData> {
		const filePath = path.join(dirPath, this.DAILY_TIME_FILE);
		try {
			const raw = await vscode.workspace.fs.readFile(vscode.Uri.file(filePath));
			return JSON.parse(Buffer.from(raw).toString('utf-8')) as DailyTimeData;
		} catch {
			return {};
		}
	}

	/** Serialize daily time updates for one prompt before reading and writing its shared JSON file. */
	private enqueueDailyTimeUpdate(
		promptId: string,
		oldPrompt: PromptConfig,
		newPrompt: Prompt,
	): Promise<void> {
		const promptKey = (newPrompt.promptUuid || '').trim() || promptId;
		const previousUpdate = this.dailyTimeWriteQueueByPromptKey.get(promptKey) || Promise.resolve();
		const nextUpdate = previousUpdate
			.catch(() => { })
			.then(() => this.updateDailyTime(promptId, oldPrompt, newPrompt));

		this.dailyTimeWriteQueueByPromptKey.set(promptKey, nextUpdate);
		void nextUpdate.finally(() => {
			if (this.dailyTimeWriteQueueByPromptKey.get(promptKey) === nextUpdate) {
				this.dailyTimeWriteQueueByPromptKey.delete(promptKey);
			}
		}).catch(() => { });

		return nextUpdate;
	}

	/** Update daily time tracking, then notify observers after the file is durable. */
	private async updateDailyTime(promptId: string, oldPrompt: PromptConfig, newPrompt: Prompt): Promise<void> {
		const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD

		// Compute time deltas
		const dWriting = Math.max(0, (newPrompt.timeSpentWriting || 0) - (oldPrompt.timeSpentWriting || 0));
		const dImplementing = Math.max(0, (newPrompt.timeSpentImplementing || 0) - (oldPrompt.timeSpentImplementing || 0));
		const dOnTask = Math.max(0, (newPrompt.timeSpentOnTask || 0) - (oldPrompt.timeSpentOnTask || 0));
		const dUntracked = Math.max(0, (newPrompt.timeSpentUntracked || 0) - (oldPrompt.timeSpentUntracked || 0));

		// Skip if no time change
		if (dWriting === 0 && dImplementing === 0 && dOnTask === 0 && dUntracked === 0) {
			return;
		}

		await this.withPromptWriteLock(newPrompt.promptUuid, async assertOwner => {
			const location = await this.locateStoredPrompt(promptId, newPrompt.promptUuid);
			if (!location) { return; }
			// Read existing daily time data
			const dailyData = await this.getDailyTime(location.id, location.dirPath);
			const entry = dailyData[today] || { writing: 0, implementing: 0, onTask: 0, untracked: 0 };
			entry.writing += dWriting;
			entry.implementing += dImplementing;
			entry.onTask += dOnTask;
			entry.untracked += dUntracked;
			dailyData[today] = entry;

			// Write back
			const filePath = path.join(location.dirPath, this.DAILY_TIME_FILE);
			assertOwner();
			await vscode.workspace.fs.writeFile(
				vscode.Uri.file(filePath),
				Buffer.from(JSON.stringify(dailyData, null, 2), 'utf-8')
			);

			this._onDidPromptDailyTimeChange.fire({
				id: location.id,
				promptUuid: (newPrompt.promptUuid || '').trim() || undefined,
				archived: location.archived,
			});
		});
	}

	/** Get total time from daily data within a date range */
	getDailyTimeTotalInRange(dailyData: DailyTimeData, dateFrom: string, dateTo: string): number {
		return this.getDailyTimeSummaryInRange(dailyData, dateFrom, dateTo).total;
	}

	/** Get categorized daily time totals from daily data within a date range. */
	private getDailyTimeSummaryInRange(
		dailyData: DailyTimeData,
		dateFrom: string,
		dateTo: string,
	): Omit<StatisticsPromptDailyTimeSummary, 'prompt'> {
		const summary = {
			writing: 0,
			implementing: 0,
			onTask: 0,
			untracked: 0,
			total: 0,
		};

		for (const [date, entry] of Object.entries(dailyData)) {
			if (date >= dateFrom && date <= dateTo) {
				summary.writing += entry.writing || 0;
				summary.implementing += entry.implementing || 0;
				summary.onTask += entry.onTask || 0;
				summary.untracked += entry.untracked || 0;
			}
		}

		summary.total = summary.writing + summary.implementing + summary.onTask + summary.untracked;
		return summary;
	}

	/** Read daily-time.json once per prompt and attach period totals for statistics filters. */
	private async getPromptDailyTimeSummariesInRange(
		prompts: PromptConfig[],
		dateFrom: string,
		dateTo: string,
	): Promise<StatisticsPromptDailyTimeSummary[]> {
		return Promise.all(prompts.map(async (prompt) => {
			const dailyData = await this.getDailyTime(prompt.id);
			const summary = this.getDailyTimeSummaryInRange(dailyData, dateFrom, dateTo);
			return { prompt, ...summary };
		}));
	}

	/** Compute statistics across all prompts, optionally filtered by date range */
	async getStatistics(filter?: { dateFrom?: string; dateTo?: string; minFiveMin?: boolean }): Promise<PromptStatistics> {
		let prompts = await this.listPrompts({ includeArchived: true });
		const hasDateRange = filter?.dateFrom && filter?.dateTo;
		let periodDailySummaries: StatisticsPromptDailyTimeSummary[] | null = null;

		// Filter by updatedAt within date range
		if (hasDateRange) {
			prompts = prompts.filter(p => {
				const dateStr = p.updatedAt.slice(0, 10); // YYYY-MM-DD
				return dateStr >= filter.dateFrom! && dateStr <= filter.dateTo!;
			});

			// Period statistics are based only on prompts that have tracked daily time in range.
			periodDailySummaries = (await this.getPromptDailyTimeSummariesInRange(
				prompts,
				filter.dateFrom!,
				filter.dateTo!,
			)).filter(summary => summary.total > 0);
			prompts = periodDailySummaries.map(summary => summary.prompt);
		}

		// Filter by ≥5 min total daily time in date range without re-reading daily-time.json.
		if (filter?.minFiveMin && periodDailySummaries) {
			const MIN_TIME_MS = 5 * 60 * 1000; // 5 minutes
			periodDailySummaries = periodDailySummaries.filter(summary => summary.total >= MIN_TIME_MS);
			prompts = periodDailySummaries.map(summary => summary.prompt);
		}
		const periodDailySummaryById = new Map((periodDailySummaries || []).map(summary => [summary.prompt.id, summary]));

		const byStatus: Record<PromptStatus, number> = {
			draft: 0,
			'in-progress': 0,
			stopped: 0,
			cancelled: 0,
			completed: 0,
			report: 0,
			review: 0,
			closed: 0,
		};
		let totalTimeWriting = 0;
		let totalTimeImplementing = 0;
		let totalTimeOnTask = 0;
		let totalTimeUntracked = 0;
		let favoriteCount = 0;

		for (const p of prompts) {
			byStatus[p.status] = (byStatus[p.status] || 0) + 1;
			if (p.favorite) favoriteCount++;
			const periodSummary = periodDailySummaryById.get(p.id);
			totalTimeWriting += periodSummary?.writing ?? (p.timeSpentWriting || 0);
			totalTimeImplementing += periodSummary?.implementing ?? (p.timeSpentImplementing || 0);
			totalTimeOnTask += periodSummary?.onTask ?? (p.timeSpentOnTask || 0);
			totalTimeUntracked += periodSummary?.untracked ?? (p.timeSpentUntracked || 0);
		}

		const totalTime = totalTimeWriting + totalTimeImplementing + totalTimeOnTask + totalTimeUntracked;
		const avgTimePerPrompt = prompts.length > 0 ? totalTime / prompts.length : 0;

		const recentActivity = [...prompts]
			.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
			.slice(0, 10)
			.map(p => ({ id: p.id, title: p.title, updatedAt: p.updatedAt }));

		const reportRowPrompts = await Promise.all(prompts.map(async (promptConfig) => {
			const fullPrompt = await this.getPrompt(promptConfig.id);
			return fullPrompt || ({ ...createDefaultPrompt(promptConfig.id), ...promptConfig } as Prompt);
		}));

		const reportRows = reportRowPrompts.map(p => {
			// Period summary keeps report rows aligned with the aggregated statistics totals.
			const periodSummary = periodDailySummaryById.get(p.id);
			const fallbackTotalTime = (p.timeSpentWriting || 0)
				+ (p.timeSpentImplementing || 0)
				+ (p.timeSpentOnTask || 0)
				+ (p.timeSpentUntracked || 0);

			return {
				taskNumber: p.taskNumber || '',
				title: p.title || p.id,
				timeWriting: periodSummary?.writing ?? (p.timeSpentWriting || 0),
				timeImplementing: periodSummary?.implementing ?? (p.timeSpentImplementing || 0),
				timeOnTask: periodSummary?.onTask ?? (p.timeSpentOnTask || 0),
				timeUntracked: periodSummary?.untracked ?? (p.timeSpentUntracked || 0),
				totalTime: periodSummary?.total ?? fallbackTotalTime,
				status: p.status,
				reportSummary: summarizePromptReport(p.report || ''),
			};
		});

		return {
			totalPrompts: prompts.length,
			byStatus,
			totalTimeWriting,
			totalTimeImplementing,
			totalTimeOnTask,
			totalTimeUntracked,
			totalTime,
			favoriteCount,
			avgTimePerPrompt,
			recentActivity,
			reportRows,
		};
	}

	/** Recursively copy a directory */
	private async copyDirectory(source: vscode.Uri, target: vscode.Uri): Promise<void> {
		try {
			await vscode.workspace.fs.stat(target);
		} catch {
			await vscode.workspace.fs.createDirectory(target);
		}

		const entries = await vscode.workspace.fs.readDirectory(source);
		for (const [name, type] of entries) {
			const srcUri = vscode.Uri.joinPath(source, name);
			const tgtUri = vscode.Uri.joinPath(target, name);

			if (type === vscode.FileType.Directory) {
				await this.copyDirectory(srcUri, tgtUri);
			} else {
				const data = await vscode.workspace.fs.readFile(srcUri);
				await vscode.workspace.fs.writeFile(tgtUri, data);
			}
		}
	}

	private async renamePromptDirectory(
		oldId: string,
		newId: string,
		options?: { fromArchived?: boolean; toArchived?: boolean },
	): Promise<void> {
		const fromArchived = options?.fromArchived === true;
		const toArchived = options?.toArchived === true;
		if (!oldId || !newId || (oldId === newId && fromArchived === toArchived)) {
			return;
		}

		const oldUri = vscode.Uri.file(this.promptDir(oldId, fromArchived));
		const newUri = vscode.Uri.file(this.promptDir(newId, toArchived));
		this.listCacheRevision++;
		this.pendingPromptReadsByDirectory.delete(path.normalize(oldUri.fsPath));
		this.pendingPromptReadsByDirectory.delete(path.normalize(newUri.fsPath));

		if (toArchived) {
			await this.ensureArchiveStorageDir();
		} else {
			await this.ensureStorageDir();
		}

		await vscode.workspace.fs.rename(oldUri, newUri, { overwrite: false });
	}

	async archivePrompt(id: string): Promise<Prompt | null> {
		const prompt = await this.getPrompt(id);
		if (!prompt) {
			return null;
		}

		if (prompt.archived) {
			return prompt;
		}

		prompt.archived = true;
		return this.savePrompt(prompt, {
			previousId: id,
			skipHistory: true,
		});
	}

	/**
	 * Start a low-priority background scan to sync the cache with any manual
	 * file-system changes (e.g. user renamed a folder or edited config.json).
	 * Reads each prompt folder sequentially with small pauses to minimise disk
	 * and CPU pressure.  Calls `onComplete` only when actual changes are found.
	 */
	startBackgroundCacheRefresh(onComplete?: () => void): void {
		this._backgroundRefreshCancelled = false;
		setTimeout(() => void this._runBackgroundRefresh(onComplete), 0);
	}

	cancelBackgroundCacheRefresh(): void {
		this._backgroundRefreshCancelled = true;
	}

	private async _runBackgroundRefresh(onComplete?: () => void): Promise<void> {
		// Give the extension time to fully initialise before touching the disk.
		await new Promise<void>(resolve => setTimeout(resolve, 2000));
		if (this._backgroundRefreshCancelled) { return; }

		const scanRevision = this.listCacheRevision;
		let entries: [string, vscode.FileType][];
		try {
			await this.ensureStorageDir();
			entries = await vscode.workspace.fs.readDirectory(vscode.Uri.file(this.storageDir));
		} catch {
			return;
		}

		const dirs = entries
			.filter(([name, type]) => type === vscode.FileType.Directory && !this.isReservedPromptDirName(name))
			.map(([name]) => name);

		const freshConfigs: PromptConfig[] = [];
		for (const name of dirs) {
			if (this._backgroundRefreshCancelled) { return; }
			try {
				const config = await this.readConfig(name);
				if (config) { freshConfigs.push(config); }
			} catch {
				// skip corrupted folders
			}
			// Low-priority pause — keeps disk and CPU pressure minimal.
			await new Promise<void>(resolve => setTimeout(resolve, 30));
		}

		if (this._backgroundRefreshCancelled) { return; }

		// Compare fresh data against the current cache.
		const cached = this._listCache ?? await this.readListCache();
		let hasChanges = cached === null;

		if (!hasChanges && cached !== null) {
			const freshById = new Map(freshConfigs.map(c => [c.id, c]));
			const cachedById = new Map(cached.map(c => [c.id, c]));
			if (freshById.size !== cachedById.size) {
				hasChanges = true;
			} else {
				for (const [id, fresh] of freshById) {
					const existing = cachedById.get(id);
					if (!existing || fresh.updatedAt !== existing.updatedAt) {
						hasChanges = true;
						break;
					}
				}
			}
		}

		// Файловые события и сохранения уже обновляют кеш; старый проход не отменяет их результат.
		if (hasChanges && !this._backgroundRefreshCancelled && scanRevision === this.listCacheRevision) {
			await this.writeListCache(freshConfigs);
			onComplete?.();
		}
	}

	/** Get absolute URI to agent.json for prompt id */
	getPromptAgentUri(id: string): vscode.Uri {
		return vscode.Uri.file(path.join(this.getPromptDirectoryPath(id), 'agent.json'));
	}

	/**
	 * Read agent progress from agent.json in the prompt directory.
	 * Returns a number 0–100, or undefined if the file does not exist or is invalid.
	 */
	async readAgentProgress(id: string): Promise<number | undefined> {
		const agentUri = this.getPromptAgentUri(id);
		try {
			const raw = await vscode.workspace.fs.readFile(agentUri);
			const parsed = JSON.parse(Buffer.from(raw).toString('utf-8'));
			const value = parsed?.progress;
			if (typeof value === 'number' && Number.isFinite(value)) {
				return Math.max(0, Math.min(100, Math.round(value)));
			}
			return undefined;
		} catch {
			return undefined;
		}
	}

	/**
	 * Create agent.json with initial progress value in the prompt directory.
	 * Does nothing if the file already exists.
	 */
	async createAgentFile(id: string): Promise<void> {
		const agentUri = this.getPromptAgentUri(id);
		try {
			await vscode.workspace.fs.stat(agentUri);
			return;
		} catch {
			// File does not exist — create it
		}

		const content = JSON.stringify({ progress: 0 }, null, 2) + '\n';
		await vscode.workspace.fs.writeFile(agentUri, Buffer.from(content, 'utf-8'));
	}

	dispose(): void {
		this.cancelBackgroundCacheRefresh();
		this.clearExternalConfigChangeTimer();
		this.dailyTimeWriteQueueByPromptKey.clear();
		this.pendingExternalConfigChanges.clear();
		this.pendingPromptReadsByDirectory.clear();
		this.internalConfigWrites.clear();
		for (const disposable of this.promptConfigWatcherDisposables) {
			disposable.dispose();
		}
		this.promptConfigWatcherDisposables = [];
		this.promptConfigWatcher = null;
		this._onDidExternalPromptConfigChange.dispose();
		this._onDidPromptDailyTimeChange.dispose();
		this._onDidDeletePrompt.dispose();
	}
}
