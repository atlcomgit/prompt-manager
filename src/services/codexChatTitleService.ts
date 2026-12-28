import { randomUUID } from 'node:crypto';
import { constants, watchFile, unwatchFile, type Stats } from 'node:fs';
import { open } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { codexSidebarTitles, type CodexTitleParts } from '../utils/codexRequestFile.js';
import { withCodexAppServer, type CodexRequest } from './codexAppServer.js';

/** Одноразовая метка остаётся целой после экранирования Markdown в редакторе Codex. */
export function createCodexChatMarker(): string {
	return 'PMCODEX' + randomUUID().replaceAll('-', '');
}

/** Контекст ровно одного нажатия «Начать чат». Содержимое задачи не хранится. */
export interface CodexChatLaunch {
	/** Случайная строка в первом сообщении. */
	marker: string;
	/** Подпись из шапки на момент запуска. */
	title: string;
	/** Поля для той же короткой подписи, которая предложена в стартовом запросе. */
	titleParts?: CodexTitleParts;
	/** Папки окна VS Code, в котором начата задача. */
	roots: string[];
	/** Время до передачи текста в расширение, в миллисекундах Unix. */
	startedAt: number;
	/** Только успешно прикреплённый task.md для Web, где вместо текста может прийти ссылка на файл. */
	requestFile?: string;
}

/** Два источника сокращений, у каждого своя однократная коррекция. */
type TitleCorrection = 'hint' | 'clipped';

/** Ожидание ручной отправки ограничено, после подтверждения проверяется только известное сокращение имени. */
interface PendingTitle extends CodexChatLaunch {
	/** После привязки повторное использование метки в другом чате не меняет цель. */
	threadId?: string;
	/** Успешное чтение полного названия из Codex. */
	confirmed?: boolean;
	/** Какое из двух точных сокращений уже исправлялось после первого подтверждения. */
	restored?: TitleCorrection;
	/** При потере ответа следующая сверка продолжает подтверждение той же коррекции. */
	pendingCorrection?: { kind: TitleCorrection; accepted: boolean };
	/** Подписи вычисляются один раз из снимка запуска, до первого события индекса. */
	variants?: ReturnType<typeof codexSidebarTitles>;
	/** Позволяет дождаться первой автоматической подписи клиента без постоянного опроса. */
	awaitingName?: boolean;
	/** Ошибки RPC не должны вызывать бесконечные повторы. */
	errors: number;
}

/** Только необходимые для привязки поля ответа thread/list и thread/read. */
interface CodexThread {
	id: string;
	name: string | null;
	preview: string;
	cwd: string;
	createdAt: number;
	source: string;
	forkedFromId?: string | null;
	parentThreadId?: string | null;
	sessionId?: string;
}

/** Пропускает исходный запрос редактора, исключая копии с наследованной историей. См. codexChatTitle.test.ts. */
function matchesLaunch(thread: CodexThread, launch: CodexChatLaunch): boolean {
	return thread?.source === 'vscode' && !thread.forkedFromId && !thread.parentThreadId
		&& (!thread.sessionId || thread.sessionId === thread.id)
		&& typeof thread.id === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(thread.id)
		&& thread.createdAt >= Math.floor(launch.startedAt / 1000)
		&& typeof thread.cwd === 'string' && launch.roots.some(root => resolve(root) === resolve(thread.cwd))
		&& typeof thread.preview === 'string' && (hasMarker(thread.preview, launch.marker)
			|| Boolean(launch.requestFile && !/PMCODEX[0-9a-f]{32}/.test(thread.preview)
				&& thread.preview.trimStart().startsWith('# Files mentioned by the user:')
				&& thread.preview.split(/\r?\n/).find(line => line.startsWith('## ')) === '## task.md: ' + launch.requestFile));
}

/** Codex добавляет обратную косую черту перед переводом строки при передаче текста из редактора. */
function hasMarker(text: string, marker: string): boolean {
	return text.includes(marker) && text.split(/\r?\n/).some(line => line === marker || line === marker + '\\');
}

/** При повторном запуске task.md заменяется. Сам путь без актуальной метки не подтверждает запуск. */
async function verifyRequestFile(launch: CodexChatLaunch): Promise<boolean> {
	if (!launch.requestFile) return false;
	const handle = await open(launch.requestFile, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
	try {
		const stat = await handle.stat();
		if (!stat.isFile() || stat.nlink !== 1 || stat.mtimeMs < launch.startedAt - 1000) return false;
		// Метка стоит перед описанием задачи. Вложения и весь текст большого запроса не нужны.
		const buffer = Buffer.alloc(64 * 1024);
		const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
		return hasMarker(buffer.toString('utf8', 0, bytesRead), launch.marker);
	} finally { await handle.close(); }
}

/** Получает свежую карточку без загрузки переписки или возобновления потока. */
async function readThread(request: CodexRequest, threadId: string): Promise<CodexThread> {
	const result = await request('thread/read', { threadId, includeTurns: false }) as { thread?: CodexThread };
	if (!result?.thread || result.thread.id !== threadId) throw new Error('Codex не подтвердил идентификатор чата.');
	return result.thread;
}

/**
 * Читает только локальный список Codex. Перед записью ещё раз проверяет диалог, после неё — имя.
 * Возвращает true, когда дальнейшая сверка не нужна. Тесты в codexChatTitle.test.ts.
 */
async function reconcileTitle(
	request: CodexRequest, launch: PendingTitle, candidates: CodexThread[], active: () => boolean,
): Promise<boolean> {
	if (!launch.threadId) {
		const matches = candidates.filter(thread => matchesLaunch(thread, launch));
		if (matches.length > 1) throw new Error('Неоднозначная метка запуска Codex.');
		if (!matches.length) return false;
		launch.threadId = matches[0].id;
	}
	const id = launch.threadId;
	const current = await readThread(request, id);
	if (!active() || !matchesLaunch(current, launch)) return true;
	if (!hasMarker(current.preview, launch.marker) && !await verifyRequestFile(launch)) return true;
	if (!active()) return true;
	// Если задать имя раньше автоматического заголовка, клиент может сразу же затереть его.
	launch.awaitingName = !current.name && Date.now() < current.createdAt * 1000 + 45_000;
	if (launch.awaitingName) return false;
	const variants = launch.variants;
	if (current.name !== launch.title) {
		// Генератор и клиент могут независимо вернуть короткую подпись. Любая другая правка завершает наблюдение.
		if (launch.confirmed) {
			if (!variants) return true;
			let correction: TitleCorrection;
			if (current.name === variants.clipped) correction = 'clipped';
			else if (variants.hint && current.name === variants.hint) correction = 'hint';
			else return true;
			if (correction === launch.restored) return false;
			// Смена подписи после отказа не доказывает запись. Учитываем только принятый запрос.
			const previous = launch.pendingCorrection;
			if (previous?.accepted && previous.kind !== correction) {
				launch.restored = previous.kind;
			}
			launch.pendingCorrection = { kind: correction, accepted: false };
		}
		await request('thread/name/set', { threadId: id, name: launch.title });
		if (launch.pendingCorrection) launch.pendingCorrection.accepted = true;
		const saved = await readThread(request, id);
		if (saved.name !== launch.title) throw new Error('Codex не подтвердил сохранение названия.');
	}
	// И немедленное чтение, и успешная сверка после сбоя подтверждают одну и ту же запись.
	launch.confirmed = true;
	if (launch.pendingCorrection) {
		if (launch.restored || !variants?.hint) return true;
		launch.restored = launch.pendingCorrection.kind;
		launch.pendingCorrection = undefined;
	}
	return !variants;
}

/** Запуск CLI подменяется в тестах. Расширение не пишет в индекс, историю и SQLite Codex напрямую. */
type RunServer = (run: (request: CodexRequest) => Promise<void>) => Promise<void>;

/** Максимальное время ожидания отправки черновика и поздней автоподписи редактора. */
const DRAFT_WAIT_MS = 30 * 60_000;
const TITLE_WAIT_MS = 24 * 60 * 60_000;

/**
 * Изменение индекса служит только сигналом перечитать имена через API. Общий процесс запускается
 * на время проверки всех ожидающих чатов. В отсутствие запусков нет ни процесса, ни таймера.
 */
export class CodexChatTitleService {
	/** Независимые запуски даже для повторного открытия одного и того же промпта. */
	private readonly pending = new Map<string, PendingTitle>();
	/** Один таймер и один запрос к CLI на окно, в том числе при нескольких быстрых запусках. */
	private timer?: NodeJS.Timeout;
	private running = false;
	private dirty = false;
	private disposed = false;
	/** Только имя файла, его содержимое и пути в журнал не передаются. */
	private readonly index: string;
	private readonly run: RunServer;

	/** Используется CLI установленного расширения и его локальный профиль. См. codexChatTitle.test.ts. */
	constructor(home: string, executable: string, private readonly warn: (message: string) => void, run?: RunServer) {
		this.index = join(home, 'session_index.jsonl');
		this.run = run ?? (callback => withCodexAppServer(executable, home, callback));
	}

	/** У открытого окна нет причин запускать CLI в ответ на изменение заголовка в другом проекте. */
	private readonly onIndex = (current: Stats, previous: Stats): void => {
		if (this.disposed || !this.pending.size) return;
		if ([...this.pending.values()].some(item => !item.confirmed)) {
			this.schedule(1500);
			return;
		}
		// Для уже названных чатов ищем только идентификаторы в дописанном участке. Подтверждает имя сам API.
		const size = current.size - previous.size;
		if (size <= 0 || size > 128 * 1024 || previous.ino !== current.ino) {
			this.schedule(1500);
			return;
		}
		void this.indexMentionsPending(previous.size, size).then(changed => {
			if (changed) this.schedule(1500);
		}, () => this.schedule(1500));
	};

	/** Проверяет сигнал индекса без хранения содержимого. См. codexChatTitle.test.ts. */
	private async indexMentionsPending(offset: number, size: number): Promise<boolean> {
		const handle = await open(this.index, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
		try {
			const buffer = Buffer.alloc(size);
			const { bytesRead } = await handle.read(buffer, 0, size, offset);
			if (bytesRead !== size) return true;
			return [...this.pending.values()].some(item => !item.threadId || buffer.includes(item.threadId));
		} finally { await handle.close(); }
	}

	/** Начинает наблюдение после подготовки. Не подтверждает отправку и не очищает план. */
	track(launch: CodexChatLaunch): void {
		if (this.disposed || !launch.title || !launch.roots.length || !/^PMCODEX[0-9a-f]{32}$/.test(launch.marker)) return;
		if (!this.pending.size) {
			try { watchFile(this.index, { persistent: false, interval: 2000 }, this.onIndex); }
			catch { this.warn('Codex не разрешил наблюдение за именами чатов.'); }
		}
		const variants = codexSidebarTitles(launch.title, launch.titleParts);
		this.pending.set(launch.marker, { ...launch, variants, errors: 0 });
		this.schedule(3000);
	}

	/** Совмещает близкие события, не запуская два процесса на одни и те же диалоги. */
	private schedule(delay: number): void {
		if (this.disposed || !this.pending.size) return;
		if (this.running) { this.dirty = true; return; }
		clearTimeout(this.timer);
		this.timer = setTimeout(() => { void this.refresh(); }, delay);
		this.timer.unref();
	}

	/** Проверяет метки и обрабатывает повторные записи штатного клиента. */
	async refresh(): Promise<void> {
		if (this.running || this.disposed || !this.pending.size) return;
		clearTimeout(this.timer);
		this.running = true;
		const launches = [...this.pending.values()];
		let retry = false;
		const active = (item: PendingTitle) => !this.disposed && this.pending.get(item.marker) === item
			&& Date.now() < item.startedAt + (item.confirmed ? TITLE_WAIT_MS : DRAFT_WAIT_MS);
		const failed = (item: PendingTitle) => {
			if (!active(item)) return;
			if (++item.errors < 3) { retry = true; return; }
			this.pending.delete(item.marker);
			this.warn('Codex не подтвердил название чата. Запрос не отправлялся повторно.');
		};
		try {
			await this.run(async request => {
				const roots = [...new Set(launches.filter(item => !item.threadId).flatMap(item => item.roots))];
				const list = roots.length ? await request('thread/list', {
					cwd: roots, sourceKinds: ['vscode'], limit: 50, useStateDbOnly: true,
				}) as { data: CodexThread[] } : { data: [] };
				for (const item of launches) {
					if (!active(item)) continue;
					try {
						if (await reconcileTitle(request, item, list.data, () => active(item))) this.pending.delete(item.marker);
						item.errors = 0;
					} catch { failed(item); }
				}
			});
		} catch { launches.forEach(failed); }
		finally {
			this.running = false;
			const changed = this.dirty;
			this.dirty = false;
			this.prune();
			if (changed || retry) this.schedule(changed ? 1500 : 5000);
			else if ([...this.pending.values()].some(item => item.awaitingName
				|| (!item.threadId && Date.now() - item.startedAt < 45_000))) this.schedule(15_000);
		}
	}

	/** Снимает наблюдение по сроку без фоновых обращений к API в простое. */
	private prune(): void {
		const now = Date.now();
		let next = Infinity;
		for (const item of this.pending.values()) {
			const end = item.startedAt + (item.confirmed ? TITLE_WAIT_MS : DRAFT_WAIT_MS);
			if (end <= now) this.pending.delete(item.marker);
			else next = Math.min(next, end);
		}
		if (!this.pending.size) { unwatchFile(this.index, this.onIndex); return; }
		this.timer = setTimeout(() => this.prune(), next - now);
		this.timer.unref();
	}

	/** Останавливает наблюдение и запрещает отложенную запись после закрытия хоста. */
	dispose(): void {
		this.disposed = true;
		this.pending.clear();
		clearTimeout(this.timer);
		unwatchFile(this.index, this.onIndex);
	}
}
