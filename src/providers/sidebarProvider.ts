/**
 * Sidebar webview provider — shows prompt list in the activity bar panel
 */

import * as vscode from 'vscode';
import { getWebviewHtml } from '../utils/webviewHtml.js';
import type { WebviewToExtensionMessage, ExtensionToWebviewMessage, PromptEditorOpenRequest } from '../types/messages.js';
import { isPromptStatus, markPromptChatAutoCompleteAfter, type PromptStatus } from '../types/prompt.js';
import type { ChatMemoryInstructionService } from '../services/chatMemoryInstructionService.js';
import type { CustomGroupsService } from '../services/customGroupsService.js';
import type { ExternalPromptConfigChange, StorageService } from '../services/storageService.js';
import type { AiService } from '../services/aiService.js';
import type { WorkspaceService } from '../services/workspaceService.js';
import type { GitService } from '../services/gitService.js';
import type { StateService } from '../services/stateService.js';

export class SidebarProvider implements vscode.WebviewViewProvider {
	public static readonly viewType = 'promptManager.sidebar';

	private static readonly AGENT_JSON_DEBOUNCE_MS = 300;

	private _view?: vscode.WebviewView;
	/** Последний запрос списка отменяет доставку более старого снимка; тесты: sidebarProvider.test.ts. */
	private listRefreshVersion = 0;
	/** Отложенное чтение папки не может вернуть выделение после следующего выбора или создания. */
	private selectionVersion = 0;
	private lastSelectionRequestId?: string;
	private _onDidOpenPrompt = new vscode.EventEmitter<PromptEditorOpenRequest>();
	public readonly onDidOpenPrompt = this._onDidOpenPrompt.event;
	private _onDidDeletePrompt = new vscode.EventEmitter<{ id: string; promptUuid?: string; archived?: boolean }>();
	public readonly onDidDeletePrompt = this._onDidDeletePrompt.event;
	private _onDidSave = new vscode.EventEmitter<ExternalPromptConfigChange[]>();
	public readonly onDidSave = this._onDidSave.event;

	/** FileSystemWatcher for agent.json changes (progress updates) */
	private agentJsonWatcher: vscode.FileSystemWatcher | null = null;
	private agentJsonWatcherDisposables: vscode.Disposable[] = [];
	private agentJsonDebounceTimer: NodeJS.Timeout | null = null;

	constructor(
		private readonly extensionUri: vscode.Uri,
		private readonly storageService: StorageService,
		private readonly aiService: AiService,
		private readonly workspaceService: WorkspaceService,
		private readonly gitService: GitService,
		private readonly stateService: StateService,
		private readonly getChatMemoryInstructionService?: () =>
			ChatMemoryInstructionService | undefined | Promise<ChatMemoryInstructionService | undefined>,
		private readonly customGroupsService?: CustomGroupsService,
	) {
		this.initializeAgentJsonWatcher();
		if (this.customGroupsService) {
			this.customGroupsService.onDidChangeGroups(groups => {
				this.postMessage({ type: 'customGroups', groups });
			});
		}
	}

	private async updateStoredPromptStatus(promptId: string, status: PromptStatus): Promise<ExternalPromptConfigChange[] | null> {
		const prompt = await this.storageService.getPrompt(promptId);
		if (!prompt || prompt.status === status) {
			return null;
		}

		prompt.status = status;
		if (status === 'in-progress') {
			markPromptChatAutoCompleteAfter(prompt);
		}
		const savedPrompt = await this.storageService.savePrompt(prompt, { historyReason: 'status-change' });
		if (savedPrompt.status !== 'in-progress') {
			try {
				const memory = await this.getChatMemoryInstructionService?.();
				await memory?.handlePromptStatusChange(savedPrompt);
			} catch {
				// keep sidebar responsive if session cleanup fails
			}
		}

		const { content, report, ...config } = savedPrompt;
		return [{
			id: savedPrompt.id,
			archived: Boolean(savedPrompt.archived),
			kind: 'changed',
			config,
			uri: vscode.Uri.file(''),
			externalChangedAt: Date.now(),
		}];
	}

	resolveWebviewView(
		webviewView: vscode.WebviewView,
		_context: vscode.WebviewViewResolveContext,
		_token: vscode.CancellationToken,
	): void {
		this._view = webviewView;

		webviewView.webview.options = {
			enableScripts: true,
			localResourceRoots: [this.extensionUri],
		};

		webviewView.webview.html = getWebviewHtml(
			webviewView.webview,
			this.extensionUri,
			'dist/webview/sidebar.js',
			'Prompt Manager',
			vscode.env.language
		);

		webviewView.webview.onDidReceiveMessage(
			(msg: WebviewToExtensionMessage) => this.handleMessage(msg)
		);
	}

	/** Send message to sidebar webview */
	postMessage(msg: ExtensionToWebviewMessage): void {
		this._view?.webview.postMessage(msg);
	}

	/** Trigger create flow in sidebar UI (same as "+ Новый") */
	triggerCreatePromptUi(): boolean {
		if (!this._view) {
			return false;
		}
		this.postMessage({ type: 'triggerCreatePrompt' });
		return true;
	}

	/** Публикует только актуальное обновление списка; тесты: sidebarProvider.test.ts. */
	async refreshList(options?: { forceRefresh?: boolean }): Promise<void> {
		const requestVersion = ++this.listRefreshVersion;
		const [prompts, archivedPrompts] = await Promise.all([
			this.storageService.listPrompts({ ...options, verifyFolders: true }),
			this.storageService.listArchivedPrompts(),
		]);

		/* Enrich in-progress prompts with agent.json progress */
		const inProgressPrompts = prompts.filter(p => p.status === 'in-progress');
		if (inProgressPrompts.length > 0) {
			const progressResults = await Promise.all(
				inProgressPrompts.map(p => this.storageService.readAgentProgress(p.id)),
			);
			for (let i = 0; i < inProgressPrompts.length; i++) {
				inProgressPrompts[i].progress = progressResults[i];
			}
		}

		if (requestVersion === this.listRefreshVersion) {
			this.postMessage({ type: 'prompts', prompts, archivedPrompts });
		}
	}

	/** Запоздалое открытие из трекера или команды не возвращает выделение после нового щелчка в списке. */
	async syncSelectionAfterOpen(id: string, open: () => Promise<void>): Promise<void> {
		const version = ++this.selectionVersion;
		await open();
		if (version !== this.selectionVersion) { return; }
		await Promise.all([
			this.syncSelectedPrompt(id),
			id !== '__new__' ? this.stateService.saveLastPromptId(id) : undefined,
		]);
	}

	async syncSelectedPrompt(id: string | null): Promise<void> {
		const version = ++this.selectionVersion;
		const requestId = this.lastSelectionRequestId;
		const normalizedId = (id || '').trim() || null;
		let selectedPromptUuid: string | null = null;

		if (normalizedId && normalizedId !== '__new__') {
			const prompt = await this.storageService.getPrompt(normalizedId);
			selectedPromptUuid = (prompt?.promptUuid || '').trim() || null;
		}

		if (version !== this.selectionVersion) { return; }
		const state = this.stateService.getSidebarState();
		if (state.selectedPromptId !== normalizedId || state.selectedPromptUuid !== selectedPromptUuid) {
			await this.stateService.saveSidebarState({
				...state,
				selectedPromptId: normalizedId,
				selectedPromptUuid,
			});
		}
		if (version === this.selectionVersion) {
			this.postMessage({ type: 'sidebarSelectionChanged', id: normalizedId, promptUuid: selectedPromptUuid, requestId });
		}
	}

	/** Обрабатывает действия списка, включая сохранение выбора; проверки: sidebarProvider.test.ts. */
	private async handleMessage(msg: WebviewToExtensionMessage): Promise<void> {
		switch (msg.type) {
			case 'getPromptHoverPreview': {
				// Отдельный ответ не запускает refreshList/openPrompt и не раскрывает текст ошибки файловой системы.
				if (typeof msg.requestId !== 'string' || !msg.requestId) { break; }
				try {
					const result = await this.storageService.getPromptHoverPreview(msg.target);
					this.postMessage({ type: 'promptHoverPreview', target: msg.target, requestId: msg.requestId, result });
				} catch {
					this.postMessage({
						type: 'promptHoverPreview', target: msg.target, requestId: msg.requestId, result: { state: 'error' },
					});
				}
				break;
			}
			case 'ready':
			case 'getPrompts': {
				// Восстановление списка не должно перезаписать более новый выбор редактора или пользователя.
				const restoredState = this.stateService.getSidebarState();
				void this.storageService.saveActiveTask(
					restoredState.selectedPromptId, restoredState.selectedPromptUuid, { onlyIfUnset: true },
				);
				await this.refreshList();
				const state = this.stateService.getSidebarState();
				this.postMessage({ type: 'sidebarState', state, supportsDraftIdentity: true, supportsSelectionRequests: true, requestId: this.lastSelectionRequestId });
				if (this.customGroupsService) {
					try {
						const groups = await this.customGroupsService.listGroups();
						this.postMessage({ type: 'customGroups', groups });
					} catch {
						// keep sidebar resilient if custom groups storage is broken
					}
				}
				break;
			}

			case 'openPrompt': {
				this.lastSelectionRequestId = msg.requestId;
				++this.selectionVersion;
				this._onDidOpenPrompt.fire({ id: msg.id, promptUuid: msg.promptUuid });
				if (msg.id === '__new__') { break; }
				await Promise.all([this.syncSelectedPrompt(msg.id), this.stateService.saveLastPromptId(msg.id)]);
				break;
			}

			case 'createPrompt': {
				++this.selectionVersion;
				const requestId = msg.requestId;
				this.lastSelectionRequestId = requestId;
				this._onDidOpenPrompt.fire({ id: '__new__', onDraftResolved: requestId
					? selection => this.postMessage({ type: 'sidebarDraftResolved', requestId, selection })
					: undefined });
				break;
			}

			case 'deletePrompt':
			case 'deleteStoredPrompt': {
				const confirmed = msg.type === 'deleteStoredPrompt'
					? await this.storageService.deletePrompt(msg) : msg.id === '__new__' && Boolean(msg.promptUuid);
				if (!confirmed) {
					void vscode.window.showWarningMessage('Не удалось подтвердить выбранную запись. Обновите список промптов.');
					await this.refreshList();
					break;
				}
				const state = this.stateService.getSidebarState();
				if (state.selectedPromptId === msg.id && (!state.selectedPromptUuid || state.selectedPromptUuid === msg.promptUuid)) {
					await this.syncSelectedPrompt(null);
				}
				this._onDidDeletePrompt.fire(msg);
				this.postMessage({ type: 'promptDeleted', id: msg.id, promptUuid: msg.promptUuid });
				await this.refreshList();
				break;
			}

			case 'duplicatePrompt': {
				const slug = await this.storageService.uniqueId(`${msg.id}-copy`);
				const dup = await this.storageService.duplicatePrompt(msg.id, slug);
				if (dup) {
					const { content, ...config } = dup;
					this.postMessage({ type: 'promptDuplicated', prompt: config });
					await this.refreshList();
					this._onDidOpenPrompt.fire({ id: slug, promptUuid: dup.promptUuid });
				}
				break;
			}

			case 'toggleFavorite': {
				const prompt = await this.storageService.getPrompt(msg.id);
				if (prompt) {
					prompt.favorite = !prompt.favorite;
					await this.storageService.savePrompt(prompt);
					await this.refreshList();
				}
				break;
			}

			case 'importPrompt': {
				const uris = await vscode.window.showOpenDialog({
					canSelectFolders: true,
					canSelectFiles: false,
					canSelectMany: false,
					openLabel: 'Импортировать промпт',
				});
				if (uris && uris.length > 0) {
					const imported = await this.storageService.importPrompt(uris[0].fsPath);
					if (imported) {
						await this.refreshList();
						this._onDidOpenPrompt.fire({ id: imported.id, promptUuid: imported.promptUuid });
						vscode.window.showInformationMessage(`Промпт "${imported.title || imported.id}" импортирован.`);
					}
				}
				break;
			}

			case 'exportPrompt': {
				const uris = await vscode.window.showOpenDialog({
					canSelectFolders: true,
					canSelectFiles: false,
					canSelectMany: false,
					openLabel: 'Экспортировать в папку',
				});
				if (uris && uris.length > 0) {
					await this.storageService.exportPrompt(msg.id, uris[0].fsPath);
					vscode.window.showInformationMessage(`Промпт экспортирован в ${uris[0].fsPath}`);
				}
				break;
			}

			case 'saveSidebarState': {
				// Фильтры и сортировка не должны повторно объявлять старое выделение активной задачей.
				const previousState = this.stateService.getSidebarState();
				if (previousState.selectedPromptId !== msg.state.selectedPromptId
					|| previousState.selectedPromptUuid !== msg.state.selectedPromptUuid) {
					void this.storageService.saveActiveTask(msg.state.selectedPromptId, msg.state.selectedPromptUuid);
				}
				await this.stateService.saveSidebarState(msg.state);
				break;
			}

			case 'getSidebarState': {
				const state = this.stateService.getSidebarState();
				this.postMessage({ type: 'sidebarState', state, supportsDraftIdentity: true, supportsSelectionRequests: true, requestId: this.lastSelectionRequestId });
				break;
			}

			case 'showStatistics': {
				await vscode.commands.executeCommand('promptManager.showStatistics');
				break;
			}

			case 'updatePromptStatus': {
				if (!isPromptStatus(msg.status)) {
					break;
				}

				const changes = await this.updateStoredPromptStatus(msg.id, msg.status);
				if (changes) {
					this._onDidSave.fire(changes);
					await this.refreshList();
				}
				break;
			}

			case 'getWorkspaceFolders': {
				const folders = this.workspaceService.getWorkspaceFolders();
				this.postMessage({ type: 'workspaceFolders', folders });
				break;
			}

			case 'getBranches': {
				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const branches = await this.gitService.getBranches(paths, msg.projects);
				this.postMessage({ type: 'branches', branches });
				break;
			}

			case 'getCustomGroups': {
				if (this.customGroupsService) {
					try {
						const groups = await this.customGroupsService.listGroups();
						this.postMessage({ type: 'customGroups', groups });
					} catch (error) {
						this.postMessage({ type: 'error', message: `Custom groups load failed: ${(error as Error).message}` });
					}
				}
				break;
			}

			case 'createCustomGroup': {
				if (this.customGroupsService) {
					try {
						await this.customGroupsService.createGroup(msg.group);
					} catch (error) {
						this.postMessage({ type: 'error', message: `Custom group create failed: ${(error as Error).message}` });
					}
				}
				break;
			}

			case 'updateCustomGroup': {
				if (this.customGroupsService) {
					try {
						await this.customGroupsService.updateGroup(msg.id, msg.patch);
					} catch (error) {
						this.postMessage({ type: 'error', message: `Custom group update failed: ${(error as Error).message}` });
					}
				}
				break;
			}

			case 'deleteCustomGroup': {
				if (this.customGroupsService) {
					try {
						await this.customGroupsService.deleteGroup(msg.id);
					} catch (error) {
						this.postMessage({ type: 'error', message: `Custom group delete failed: ${(error as Error).message}` });
					}
				}
				break;
			}

			case 'replaceCustomGroups': {
				if (this.customGroupsService) {
					try {
						await this.customGroupsService.replaceAll(msg.groups);
					} catch (error) {
						this.postMessage({ type: 'error', message: `Custom groups save failed: ${(error as Error).message}` });
					}
				}
				break;
			}

			case 'updatePromptCustomGroups': {
				try {
					const prompt = await this.storageService.getPrompt(msg.id);
					if (prompt) {
						prompt.customGroupIds = Array.from(new Set(msg.customGroupIds.filter(id => typeof id === 'string' && id.trim().length > 0)));
						await this.storageService.savePrompt(prompt);
						await this.refreshList();
					}
				} catch (error) {
					this.postMessage({ type: 'error', message: `Prompt custom groups update failed: ${(error as Error).message}` });
				}
				break;
			}

			default:
				break;
		}
	}

	/** Initialize FileSystemWatcher for agent.json changes to update progress in real time */
	private initializeAgentJsonWatcher(): void {
		if (this.agentJsonWatcher) {
			return;
		}

		const storageDir = this.storageService.getStorageDirectoryPath();
		const watcher = vscode.workspace.createFileSystemWatcher(
			new vscode.RelativePattern(storageDir, '**/agent.json'),
		);

		this.agentJsonWatcher = watcher;

		const handleChange = () => {
			if (this.agentJsonDebounceTimer) {
				clearTimeout(this.agentJsonDebounceTimer);
			}
			this.agentJsonDebounceTimer = setTimeout(() => {
				this.agentJsonDebounceTimer = null;
				void this.refreshList();
			}, SidebarProvider.AGENT_JSON_DEBOUNCE_MS);
		};

		this.agentJsonWatcherDisposables = [
			watcher,
			watcher.onDidCreate(handleChange),
			watcher.onDidChange(handleChange),
			watcher.onDidDelete(handleChange),
		];
	}

	/** Dispose watcher resources */
	dispose(): void {
		if (this.agentJsonDebounceTimer) {
			clearTimeout(this.agentJsonDebounceTimer);
			this.agentJsonDebounceTimer = null;
		}
		for (const disposable of this.agentJsonWatcherDisposables) {
			disposable.dispose();
		}
		this.agentJsonWatcherDisposables = [];
		this.agentJsonWatcher = null;
		this._onDidOpenPrompt.dispose();
		this._onDidDeletePrompt.dispose();
		this._onDidSave.dispose();
	}
}
