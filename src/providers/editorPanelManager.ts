import type { PromptUiSettingsSnapshot } from '../types/promptEditorLayout.js';
import { PROMPT_UI_SETTING_KEYS } from '../services/stateService.js';
import { QuickCommandConflict } from '../services/quickCommandSettings.js';
import {
	isDashboardQuickCommandTarget,
	normalizePromptDashboardHiddenSections,
	type DashboardQuickCommandTarget,
} from '../types/promptDashboardPreferences.js';
import { expandQuickCommandText, type QuickCommandTemplateResult } from '../utils/quickCommandTemplate.js';
/**
 * Webview-редактор промпта — одна переиспользуемая страница настройки промпта в VS Code.
 */

import * as vscode from 'vscode';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { copyFile, mkdir, mkdtemp, readdir, realpath, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { spawn } from 'child_process';
import { CopilotCodexSessionService } from '../services/copilotCodexSessionService.js';
import { CodexChatTitleService, createCodexChatMarker } from '../services/codexChatTitleService.js';
import { findCodexExecutable, resolveCodexHome } from '../services/codexAccountService.js';
import * as os from 'os';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { ClaudeChatSessionService } from '../services/claudeChatSessionService.js';
import { getOpenCodeTerminalPromptUuid, OpenCodeCliService } from '../services/openCodeCliService.js';
import type { ClaudeChatSessionSnapshot } from '../types/claudeChat.js';
import { createClaudeChatLaunchMarker, normalizeClaudeChatState } from '../utils/claudeChat.js';
import { normalizeChatTarget } from '../utils/promptConfig.js';
import MarkdownIt from 'markdown-it';
import { getWebviewHtml } from '../utils/webviewHtml.js';
import { generateSmartTitle } from '../utils/smartTitle.js';
import { isKeepCurrentChatModel } from '../constants/ai.js';
import type {
	ChatMemoryCodemapSummary,
	ChatMemoryContextFilesSummary,
	ChatMemoryInstructionFile,
	ChatMemoryInstructionSourceKind,
	ChatMemorySummary,
	EditorPromptViewState,
	EditorPromptViewStateKeySource,
	EditorPromptPlanViewMode,
	Prompt,
	PromptChatTarget,
	PromptContextFileCard,
	PromptContextFileKind,
} from '../types/prompt.js';
import {
	createDefaultEditorPromptViewState,
	createDefaultPrompt,
	getEditorPromptViewStateStorageKeys,
	getEditorPromptPlanViewModeKeys,
	markPromptChatAutoCompleteAfter,
	normalizeEditorPromptViewState,
	shouldAutoCompletePromptFromChatRequest,
	shouldShowPromptPlanForStatus,
} from '../types/prompt.js';
import type {
	ClipboardImagePayload,
	WebviewToExtensionMessage,
	ExtensionToWebviewMessage,
	GitOverlayBusyReason,
	PromptOpenTarget,
	PromptEditorOpenRequest,
} from '../types/messages.js';
import type { GitOverlayProjectSnapshot, GitOverlaySnapshot } from '../types/git.js';
import type {
	PromptDashboardCollapsedSections,
	PromptDashboardLayoutMode,
	PromptDashboardLayouts,
	PromptDashboardSectionOrder,
	PromptDashboardSectionKey,
	PromptDashboardWidgetKind,
} from '../types/promptDashboard.js';
import {
	PROMPT_DASHBOARD_SECTION_KEYS,
	mergePromptDashboardHiddenSections,
	normalizePromptDashboardCollapsedSections,
	normalizePromptDashboardLayouts,
	normalizePromptDashboardSectionOrder,
	resolveCollapsedPromptDashboardWidgets,
	shouldSkipPromptDashboardWidgetRefresh,
} from '../types/promptDashboard.js';
import type { StorageService } from '../services/storageService.js';
import type { AiService } from '../services/aiService.js';
import { areInternalAiFeaturesEnabled, getAiSettingsFromConfiguration } from '../services/aiSettingsConfig.js';
import type { PromptVoiceService } from '../services/promptVoice/promptVoiceService.js';
import type { PromptDashboardService } from '../services/promptDashboardService.js';
import { isDockerActiveLifecycleStatus, type DockerContainersService } from '../services/dockerContainersService.js';
import type { WorkspaceService } from '../services/workspaceService.js';
import type { ChatMemoryInstructionService, ChatMemorySessionRecord } from '../services/chatMemoryInstructionService.js';
import type { CustomGroupsService } from '../services/customGroupsService.js';
import { getMemorySettings } from '../services/memorySettingsConfig.js';
import type { CodeMapChatInstructionService } from '../codemap/codeMapChatInstructionService.js';
import { GitService } from '../services/gitService.js';
import type { GlobalAgentContextSource, StateService } from '../services/stateService.js';
import { TimeTrackingService } from '../services/timeTrackingService.js';
import { decideFileReportSync, isLatestPersistedReport } from '../utils/reportSync.js';
import {
	buildChatContextFiles,
	getChatMemoryDirectoryPath,
	getProjectInstructionsFilePath,
} from '../utils/chatContextFiles.js';
import { buildChatMessage } from '../utils/chatMessageBuilder.js';
import { formatPromptHeaderTitle, normalizeChatTitle, normalizePromptTaskNumber } from '../utils/promptTitle.js';
import { splitCodexPasteText } from '../utils/codexClipboard.js';
import { buildCodexRequestFileContent, CODEX_REQUEST_FILE_NAME } from '../utils/codexRequestFile.js';
import type { ChatMessageContext } from '../utils/chatMessageBuilder.js';
import {
	applyGitOverlayOtherProjectsExcludedPaths,
	buildGitOverlayReviewCliSetupCommand,
	normalizeGitOverlayOtherProjectsExcludedPaths,
	replaceGeneratedCommitMessageTrackedBranch,
	resolveGitOverlaySnapshotProjectScope,
} from '../utils/gitOverlay.js';
import { appendPromptManagerLog, getPromptManagerOutputChannel } from '../utils/promptManagerOutput.js';
import { appendPromptAiLog } from '../utils/promptAiLogger.js';
import { filterPromptHookIdsForPhase } from '../utils/promptHookPhase.js';
import { resolvePromptEditorPanelSwitchStrategy } from '../utils/editorPanelSwitch.js';
import { resolveBoundChatSessionToOpen } from '../utils/chatSessionSelection.js';
import {
	normalizeInstructionMarkdownContent,
	stripLegacyInstructionFrontmatter,
} from '../utils/instructionFrontmatter.js';
import { getCodeMapSettings } from '../codemap/codeMapConfig.js';
import { shouldIgnoreRealtimeRefreshPath } from '../codemap/codeMapRealtimeRefresh.js';
import { fetchRemoteText } from '../utils/remoteText.js';
import {
	applyPromptConfigSnapshotToPrompt,
	diffPromptFormSyncFields,
	mergePromptExternalConfig,
	PROMPT_CONFIG_SYNC_FIELDS,
	type PromptConfigFieldChangedAt,
	type PromptConfigSyncField,
	PROMPT_FORM_SYNC_FIELDS,
	type PromptFormSyncField,
} from '../utils/promptExternalSync.js';
import { buildPromptDashboardFileDiffTitle } from '../utils/promptDashboard.js';
import { DASHBOARD_QUICK_COMMAND_REPLY_TIMEOUT_MS, DASHBOARD_QUICK_COMMAND_TIMEOUT_MS, EDITOR_WEBVIEW_ASSET_VERSION } from '../constants/webview.js';
import {
	buildReservedArchiveRenameNotice,
	mergeEnrichedPrompt,
	type PromptFieldChange,
	shouldApplySavedPromptToPanel,
	shouldNotifyReservedArchiveRename,
} from '../utils/promptSaveFeedback.js';
import { resolveEffectiveProjectNames } from '../utils/projectScope.js';
import {
	isCodexAgentHostSessionType,
	NEW_CHAT_SESSION_AGENT_MODE,
	NEW_CHAT_SESSION_DEFAULT_MODE_KEY,
	NEW_CHAT_SESSION_DEFAULT_MODE_SECTION,
	resolveChatModeForSessionType,
	shouldSetNewSessionDefaultAgentMode,
} from '../utils/sessionTypeChatModel.js';
import {
	buildSaveQueueKey,
	findPendingSaveEntry,
	type PendingSaveEntry,
} from '../utils/promptSaveQueue.js';
import {
	resolvePromptOpenEditorViewState,
	shouldPreservePromptIdAfterChatStart,
} from '../utils/promptEditorBehavior.js';
import type { ExternalPromptConfigChange } from '../services/storageService.js';
import {
	dedupeContextFileReferences,
	extractContextFilePathsFromClipboardText,
	formatContextFileSize,
	getContextFileDirectoryLabel,
	getContextFileDisplayName,
	getContextFileExtension,
	getContextFileExtensionFromMimeType,
	getContextFileKind,
	getContextFileTileLabel,
	getContextFileTypeLabel,
	hasContextFileParentTraversal,
	isContextFilePreviewSupported,
	normalizeContextFileReference,
} from '../utils/contextFiles.js';
import type { QuickNotesChannel, QuickNotesHostController } from './quickNotesHostController.js';
import type { BashScriptsHostController } from './bashScriptsHostController.js';
import { buildQuickNoteStoredName } from '../utils/quickNotes.js';

/** Tracks open editor panels */
const openPanels = new Map<string, vscode.WebviewPanel>();
const SINGLE_EDITOR_PANEL_KEY = '__prompt_editor_singleton__';
const PROMPT_LOCAL_REVISION_DEFAULT = 0;
const EDITOR_PANEL_VIEW_TYPE = 'promptManager.editor';
const GLOBAL_AGENT_CONTEXT_SYNC_DELAY_MS = 500;
const PROMPT_PANEL_TITLE_MAX_LENGTH = 30;
const GIT_OVERLAY_AUTO_REFRESH_DEBOUNCE_MS = 600;
/** Предел ожидания буфера обмена при передаче текста в чат, мс. */
const CHAT_CLIPBOARD_TIMEOUT_MS = 2000;
/** Срок доставки изменения модели из workbench в extension host после возврата команды. */
const CHAT_INPUT_CONFIRMATION_TIMEOUT_MS = 1000;
/** VS Code синхронизирует модели встроенного поля чата с Extension Host по этим схемам URI. */
function isDashboardNativeChatInput(document: vscode.TextDocument | undefined): document is vscode.TextDocument {
	const scheme = document?.uri.scheme?.toLowerCase();
	return document !== undefined && !document.isClosed && (scheme === 'chatsessioninput' || scheme === 'sessions-chat');
}

type DashboardChatAgent = 'copilot' | 'codex' | 'claude';

/** Взаимоисключающие условия commandPalette показывают одну строку для текущего расположения панелей. */
const dashboardChatViews: ReadonlyArray<{ agent: DashboardChatAgent; command: string; views: string[] }> = [
	{ agent: 'codex', command: 'promptManager.openChat', views: ['chatgpt.sidebarSecondaryView', 'chatgpt.sidebarView'] },
	{ agent: 'claude', command: 'promptManager.startChat', views: ['claudeVSCodeSidebar', 'claudeVSCodeSidebarSecondary'] },
	{ agent: 'copilot', command: 'promptManager.copilotUsageDiagnostics', views: ['workbench.panel.chat.view.copilot'] },
];

interface DashboardChatWindow {
	part: 'main' | 'auxiliary-first-group' | 'auxiliary-later-group';
	views: Set<DashboardChatAgent>;
	claudeSidebar?: string;
}

/** VS Code 1.96+ возвращает строки палитры с выполненным when в окне клиента, включая подключение через Tunnel. */
async function readVisibleDashboardChatViews(): Promise<DashboardChatWindow | undefined> {
	const entries = await Promise.resolve(vscode.commands.executeCommand('_getAllCommands', true)).catch(() => undefined);
	if (!Array.isArray(entries)) return undefined;
	const visible = new Set<DashboardChatAgent>();
	let claudeSidebar: string | undefined;
	for (const { agent, command, views } of dashboardChatViews) {
		const rows = entries.filter(entry => entry?.command === command);
		// В версии 1.95 приходят обе строки. При неизвестном формате используем только признаки из API вкладок.
		if (rows.length !== 1 || typeof rows[0].precondition !== 'string') return undefined;
		const condition: string = rows[0].precondition;
		const keys = views.map(view => `view.${view}.visible`).sort();
		if (agent === 'claude' && keys.includes(condition)) {
			claudeSidebar = views.find(view => condition === `view.${view}.visible`);
			visible.add(agent);
		} else if (condition.split(' || ').sort().join(' || ') === keys.join(' || ')) {
			visible.add(agent);
		} else if (condition.split(' && ').sort().join(' && ') !== keys.map(key => '!' + key).join(' && ')) {
			return undefined;
		}
	}
	const windows = entries.filter(entry => entry?.command === 'promptManager.openPrompt');
	if (windows.length !== 1 || typeof windows[0].precondition !== 'string') return undefined;
	const conditions: string[] = windows[0].precondition.split(' && ');
	if (conditions.length === 1 && conditions[0] === '!isAuxiliaryWindowFocusedContext') return { part: 'main', views: visible, claudeSidebar };
	// Боковые панели принадлежат основному окну. Их ключи могут оставаться true при фокусе в вынесенном окне.
	if (conditions.length !== 2 || !conditions.includes('isAuxiliaryWindowFocusedContext')) return undefined;
	if (conditions.includes('activeEditorGroupIndex <= 1')) return { part: 'auxiliary-first-group', views: new Set(), claudeSidebar };
	if (conditions.includes('activeEditorGroupIndex > 1')) return { part: 'auxiliary-later-group', views: new Set(), claudeSidebar };
	return undefined;
}

/** Layout активного окна содержит дерево групп; tabGroups.all содержит группы всех окон этой рабочей области. */
function getDashboardLayoutGroupCount(layout: unknown): number {
	if (!layout || typeof layout !== 'object' || !('groups' in layout) || !Array.isArray(layout.groups)) return 0;
	let count = 0;
	for (const node of layout.groups) {
		if (!node || typeof node !== 'object') return 0;
		const leaves = 'groups' in node ? getDashboardLayoutGroupCount(node) : 1;
		if (!leaves) return 0;
		count += leaves;
	}
	return count;
}

/** Начальная глобальная колонка активного окна; при неоднозначной раскладке возвращает undefined. */
function getDashboardWindowFirstColumn(
	groups: readonly vscode.TabGroup[], activeColumn: number, windowGroupCount: number, snapshot?: DashboardChatWindow,
): number | undefined {
	let firstColumn = 1;
	if (windowGroupCount !== groups.length) {
		// viewColumn нумеруется по порядку сетки: сначала группы основного окна, затем каждого вынесенного.
		if (!snapshot) return undefined;
		const columns = groups.map(group => group.viewColumn);
		if (new Set(columns).size !== groups.length
			|| columns.some(column => !Number.isInteger(column) || column < 1 || column > groups.length)) return undefined;
		if (snapshot.part === 'auxiliary-first-group') firstColumn = activeColumn;
		if (snapshot.part === 'auxiliary-later-group') {
			const earliest = Math.max(2, activeColumn - windowGroupCount + 1);
			const latest = Math.min(activeColumn - 1, groups.length - windowGroupCount + 1);
			// При нескольких вынесенных окнах принимаем только доказанные границы своего окна.
			if (earliest !== latest) return undefined;
			firstColumn = earliest;
		}
		if (firstColumn + windowGroupCount - 1 > groups.length || activeColumn < firstColumn
			|| activeColumn >= firstColumn + windowGroupCount || (snapshot.part !== 'main' && firstColumn < 2)) return undefined;
	}
	return firstColumn;
}

/** Горизонтальный узел Editor Layout хранит размеры двух соседних групп в порядке слева направо. */
interface WorkbenchEditorGroupLayout {
	orientation?: number;
	groups?: WorkbenchEditorGroupLayout[];
	size?: number;
}

/** Доля ширины промпта при скрытом «Обзоре»; используется для распознавания закрытия соседней группы. */
function getHiddenDashboardGroupWidthFraction(layout: WorkbenchEditorGroupLayout, columnInWindow: number): number | undefined {
	let { orientation, groups } = layout;
	if (orientation !== 0 && orientation !== 1) return undefined;
	// На каждом следующем уровне VS Code меняет ось. Число конечных групп проверено вызывающей стороной.
	while (groups?.length === 1) {
		orientation = 1 - orientation;
		groups = groups[0].groups;
	}
	if (orientation !== 0 || groups?.length !== 2 || (columnInWindow !== 1 && columnInWindow !== 2)) return undefined;
	const width = groups[columnInWindow - 1].size;
	const neighborWidth = groups[2 - columnInWindow].size;
	if (typeof width !== 'number' || !Number.isFinite(width) || width <= 0
		|| typeof neighborWidth !== 'number' || !Number.isFinite(neighborWidth) || neighborWidth < width) return undefined;
	const fraction = width / (width + neighborWidth);
	return fraction > 0 ? fraction : undefined;
}

/** Только подтверждённая геометрия текущего окна позволяет опередить ответ host при следующем resize. */
interface PromptEditorGroupGeometry {
	singleGroup: boolean;
	hideDashboard?: boolean;
	/** Доля ширины промпта в паре соседних групп, только когда «Обзор» скрыт. */
	groupWidthFraction?: number;
}

/** Срок загрузки панели Codex в браузере, в течение которого запоздавший «Новый чат» сбрасывает файлы, мс. */
const CODEX_WEB_PANEL_LOAD_WINDOW_MS = 15000;
/** Интервал повторного прикрепления файлов, пока панель Codex может ещё загружаться, мс. */
const CODEX_WEB_ATTACH_RETRY_INTERVAL_MS = 3000;
/** Объединяет поток файловых изменений в одно обновление за пять секунд. */
const PROMPT_DASHBOARD_FILE_AUTO_REFRESH_DELAY_MS = 5000;
/** Ограничивает частоту фоновых Git-расчётов даже при смешанных событиях. */
const PROMPT_DASHBOARD_REACTIVE_REFRESH_MIN_INTERVAL_MS = 5000;

interface ExternalChatDispatchResult {
	dispatched: boolean;
	message?: string;
	/** Путь передаётся для проверки метки только после принятия команды прикрепления в Web. */
	requestFile?: string;
}

/** Результат отдельного шага автоматизации внешнего поля ввода. */
interface XdotoolSubmitResult {
	ok: boolean;
	reason?: string;
	stdout?: string;
	/** Этап подготовки Codex, на котором завершилась операция. */
	stage?: 'focus' | 'paste' | 'submit';
	/** Команда вставки уже могла передать часть текста; повторять весь запрос автоматически нельзя. */
	partialPaste?: boolean;
}
interface XdotoolWindowGeometry {
	x: number;
	y: number;
	width: number;
	height: number;
}
const PROMPT_DASHBOARD_INITIAL_VISIBLE_REFRESH_GRACE_MS = 1500;
const GIT_OVERLAY_OTHER_PROJECTS_DELAY_MS = 250;
const GIT_OVERLAY_OPEN_HYDRATION_DELAY_MS = 250;
const GIT_OVERLAY_POST_MESSAGE_HISTORY_LIMIT = 4;
const PROMPT_AGENT_JSON_SYNC_DEBOUNCE_MS = 1000;
/** Coalesce frequent autosave time writes before rebuilding the global activity widget. */
const PROMPT_DASHBOARD_ACTIVITY_REFRESH_DEBOUNCE_MS = 500;
const EDITOR_WEBVIEW_PROMPT_IDENTITY_STATE_KEY = 'pm.editor.promptIdentity';
/** Give VS Code a short extra window to surface a late chat session before showing a timeout. */
const CHAT_START_CONFIRMATION_GRACE_TIMEOUT_MS = 2500;
const CHAT_START_CONFIRMATION_GRACE_POLL_INTERVAL_MS = 250;
const CHAT_START_CONFIRMATION_ACTIVE_SESSION_POLL_INTERVAL_MS = 150;
/** Limit parallel file metadata probes during prompt editor hydration. */
const CONTEXT_FILE_CARD_HYDRATION_CONCURRENCY = 8;

type GitOverlayRefreshMode = 'local' | 'fetch' | 'sync';
type GitOverlaySnapshotDetailLevel = 'full' | 'summary';
type GitOverlaySnapshotMetricSource = 'open' | 'refresh' | 'action';
type GitOverlayOtherProjectsMetricSource = GitOverlaySnapshotMetricSource | 'peer-refresh';

/** Snapshot of the external report editor binding observed during a save pass. */
type ReportBindingSnapshot = { content: string; lastModifiedMs: number | null };

interface GitOverlaySession {
	active: boolean;
	promptBranch: string;
	selectedProjects: string[];
	snapshotProjects: string[];
	snapshotVersion: number;
	lastSnapshot: GitOverlaySnapshot | null;
	postMessage: (message: ExtensionToWebviewMessage) => void;
	postMessageHistory?: Array<(message: ExtensionToWebviewMessage) => void>;
	refreshTimer: NodeJS.Timeout | null;
	refreshInFlight: boolean;
	refreshQueued: boolean;
	queuedMode: GitOverlayRefreshMode | null;
	queuedBusyReason: GitOverlayBusyReason | null;
}

/** Снимок формы до подстановки серверных полей, переименования и сохранения. */
interface EditorFormSave {
	readonly panelKey: string;
	readonly owner: Prompt;
	readonly snapshot: Prompt;
	readonly folderIdOnly?: boolean;
	readonly observed?: ObservedEditorFields;
	/** База локальной правки отчёта меняется только после подтверждённой записи предыдущего снимка. */
	reportBase: string;
	/** Смена статуса переносит только выбранный статус и внесённые в форме правки. */
	readonly statusEdits?: Partial<Prompt>;
}

/** Ожидающие сохранения формы следуют за уже записанными изменениями при переименовании. */
interface QueuedEditorSave extends EditorFormSave {
	base: Prompt;
	baseRevision: number;
	movedTo?: Prompt;
}

/** Для прежнего имени храним версию полей, которую ещё может прислать эта страница редактора. */
interface PendingEditorFolders {
	saved: Prompt;
	sources: Map<string, { base: Prompt; revision: number; previousAutoTitle?: string }>;
}

/** Версии и значения только показанных странице внешних полей; снимок одного запроса больше не меняется. */
interface ObservedEditorFields {
	revision: number;
	fields: Map<PromptFormSyncField, { revision: number; value: Prompt[PromptFormSyncField]; formValue: Prompt[PromptFormSyncField] }>;
}

/** Координирует редактор промпта, запуск чатов и связанные операции VS Code. */
export class EditorPanelManager {
	/** Терминалы OpenCode не используют привязки и историю Copilot; tests/editorPanelManager.test.ts. */
	private openCodeCliService?: OpenCodeCliService;
	/** Действия с командами используют общий буфер и выполняются в окне последовательно. */
	private dashboardQuickCommandInProgress = false;
	/** Защищает весь стартовый сценарий, включая сохранение и hooks, от повторного клика. */
	private readonly openCodeCliLaunches = new Set<string>();
	/** Инвалидирует старое ручное подтверждение уже при принятии запуска, до контекста и hooks. */
	private readonly openCodeCliLaunchGenerations = new Map<string, symbol>();
	/** Лениво читает только историю выбранных Claude-сессий; tests/editorPanelManager.test.ts. */
	private claudeChatService?: ClaudeChatSessionService;
	/** Наблюдение за именами запускается только для отдельного расширения Codex. */
	private codexChatTitles?: CodexChatTitleService;
	/** Подписки живут независимо от вкладки редактора и освобождаются вместе с manager. */
	private readonly claudeChatTracking = new Map<string, vscode.Disposable>();
	/** Объединяет файловые события и исключает двойной запуск одного промпта. */
	private readonly claudeChatRefreshes = new Map<string, Promise<{ totalMs: number; sessionsCount: number; completionOk: boolean }>>();
	private readonly claudeChatLaunches = new Set<string>();
	/** Сверки идут по очереди для UUID, но каждая папка сохраняет собственный признак изменения названия. */
	private readonly claudeChatRefreshAgain = new Map<string, Map<string, boolean>>();
	/** Запоминает подтверждённое имя и одну коррекцию возврата короткой подписи активным клиентом. */
	private readonly claudeChatRenamedTitles = new Map<string, { title: string; restored: boolean }>();
	private _onDidSave = new vscode.EventEmitter<string>();
	private readonly draftClosed = new vscode.EventEmitter<string>();
	readonly onDidCloseDraft = this.draftClosed.event;
	public readonly onDidSave = this._onDidSave.event;
	private _onDidSaveStateChange = new vscode.EventEmitter<{ id: string; promptUuid?: string; saving: boolean }>();
	public readonly onDidSaveStateChange = this._onDidSaveStateChange.event;
	private _onDidPromptAiEnrichmentStateChange = new vscode.EventEmitter<{
		promptId: string;
		promptUuid?: string;
		title: boolean;
		description: boolean;
	}>();
	public readonly onDidPromptAiEnrichmentStateChange = this._onDidPromptAiEnrichmentStateChange.event;
	private panelPromptConfigFieldChangedAt = new Map<string, PromptConfigFieldChangedAt>();
	private panelLatestLocalPromptRevisions = new Map<string, number>();
	private chatTrackingDisposables = new Map<string, vscode.Disposable>();
	/** Не даёт двум запускам переключить общий Copilot composer между настройкой разрешений и отправкой. */
	private preparingCopilotCodexChat = false;
	private panelDirtySetters = new Map<string, (v: boolean) => void>();
	private panelDirtyFlags = new Map<string, boolean>();
	private panelLatestPromptSnapshots = new Map<string, Prompt | null>();
	private panelBasePrompts = new Map<string, Prompt>();
	private panelPromptRefs = new Map<string, Prompt>();
	private silentClosePanels = new Set<vscode.WebviewPanel>();
	/** Копии после полного отказа восстановления живут до записи соответствующей формы. */
	private readonly recoveryDrafts = new Map<string, { draft: Prompt; base: Prompt | null; owner?: Prompt }>();
	private readonly hooksOutput = getPromptManagerOutputChannel();
	/** После первого запуска в браузере панель Codex считается загруженной до конца сеанса расширения. */
	private codexWebPanelLoaded = false;
	/** Срок и интервал повторного прикрепления файлов Codex; отдельные поля позволяют сокращать ожидание в тестах. */
	private codexWebPanelLoadWindowMs = CODEX_WEB_PANEL_LOAD_WINDOW_MS;
	private codexWebAttachRetryIntervalMs = CODEX_WEB_ATTACH_RETRY_INTERVAL_MS;
	private readonly reportDebugOutput = getPromptManagerOutputChannel();
	private contentEditorByPanelKey = new Map<string, { uri: vscode.Uri; lastSyncedContent: string }>();
	private panelKeyByContentEditorUri = new Map<string, string>();
	private contentEditorLastActivityByPanelKey = new Map<string, number>();
	private reportEditorByPanelKey = new Map<string, { uri: vscode.Uri; lastSyncedContent: string; lastModifiedMs: number | null }>();
	private panelKeyByReportEditorUri = new Map<string, string>();
	private reportEditorPanels = new Map<string, vscode.WebviewPanel>();
	/** Панели prompt editor, созданные текущим extension host, для silent cleanup дублей. */
	private promptEditorPanels = new Set<vscode.WebviewPanel>();
	/** Debounces reactive dashboard project-widget refreshes per visible editor panel. */
	private promptDashboardReactiveRefreshTimers = new Map<string, NodeJS.Timeout>();
	/** Не допускает очереди параллельных расчётов для одной панели. */
	private promptDashboardReactiveRefreshInFlight = new Map<string, object>();
	/** Хранит время начала последнего фонового расчёта для ограничения частоты. */
	private promptDashboardReactiveRefreshStartedAt = new Map<string, number>();
	/** Накапливает workspace-проекты из debounce-окна для точечного reactive refresh. */
	private promptDashboardReactiveProjectsByPanel = new Map<string, Set<string>>();
	/** Сохраняет необходимость ToDo refresh после workspace file events. */
	private promptDashboardReactiveFileRefreshByPanel = new Set<string>();
	/** Сохраняет необходимость обновить проекты после изменений Git или рабочих файлов. */
	private promptDashboardReactiveGitRefreshByPanel = new Set<string>();
	/** Marks hidden prompt editors that must catch up on the next reveal. */
	private promptDashboardPendingRefreshOnReveal = new Set<string>();
	/** Skips the first visible dashboard refresh right after a prompt is opened or switched. */
	private promptDashboardVisibleRefreshGraceUntilByPanel = new Map<string, number>();
	/** Debounce cleanup вкладок, чтобы дождаться обновления VS Code tabGroups после reveal/create. */
	private promptEditorTabCleanupTimer: NodeJS.Timeout | null = null;
	private promptPlanByPanelKey = new Map<string, {
		uri: vscode.Uri;
		lastSyncedContent: string;
		exists: boolean;
		disposables: vscode.Disposable[];
	}>();
	private panelBootIds = new Map<string, string>();
	/** Keeps the exact open payload until the next ready handshake after a webview reboot. */
	private pendingReadyPromptMessages = new Map<string, ExtensionToWebviewMessage>();
	private pendingPanelMessages = new Map<string, ExtensionToWebviewMessage[]>();
	private panelForceMainTabOnNextOpen = new Set<string>();
	private promptIdLocksAfterChatStart = new Set<string>();
	private pendingReportPersistByPromptId = new Map<string, Promise<Prompt | null>>();
	private contentSyncDisposables: vscode.Disposable[] = [];
	/** Контроллер быстрых заметок; null, пока расширение его не подключило. */
	private quickNotesController: QuickNotesHostController | null = null;
	private bashScriptsController?: BashScriptsHostController;
	private gitOverlaySessions = new Map<string, GitOverlaySession>();
	/** Стабильный postMessage callback панели: async Git overlay шаги сопоставляются с сессией по ссылке на него. */
	private panelPostMessageCallbacks = new WeakMap<vscode.WebviewPanel, (message: ExtensionToWebviewMessage) => Promise<void>>();
	private gitOverlayReactiveDisposables: vscode.Disposable[] = [];
	private gitOverlayBuiltInRepositoryDisposables = new Map<string, vscode.Disposable>();
	private gitOverlayReactiveSourcesReady: Promise<void> | null = null;
	private agentProgressSyncTimer: NodeJS.Timeout | null = null;
	/** Debounces global activity reads triggered by consecutive daily time writes. */
	private promptDashboardActivityRefreshTimer: NodeJS.Timeout | null = null;
	private openPromptQueue: Promise<void> | null = null;
	/** Новая форма дожидается сохранения и очистки закрываемой панели. */
	private pendingEditorClose: Promise<void> | null = null;
	private pendingOpenPromptTarget: PromptEditorOpenRequest | null = null;
	private openPromptRequestVersion = 0;
	private inFlightOpen?: { version: number; target: PromptEditorOpenRequest };
	private pendingPromptSaveByPanelKey = new Map<string, Promise<void>>();
	private pendingPromptSaveChainByPromptKey = new Map<string, Promise<void>>();
	private pendingPromptEditorViewStateSaves = new Map<string, {
		source: EditorPromptViewStateKeySource | null | undefined;
		state: EditorPromptViewState;
	}>();
	private latestPromptEditorViewStateByQueueKey = new Map<string, EditorPromptViewState>();
	/** Immediate per-prompt override while the standalone preference write is pending. */
	private latestPromptPlanModeByKey = new Map<string, EditorPromptPlanViewMode>();
	private promptEditorViewStateSaveFlushScheduled = false;
	private promptEditorViewStateSaveQueue: Promise<void> = Promise.resolve();
	/** Ограничивает обновление assets одной попыткой на панель; параллельный ready не запускает вторую. */
	private readonly panelAssetReloadState = new WeakMap<vscode.WebviewPanel, 'pending' | 'retried'>();
	/** Два независимых профиля и текущий режим для фонового обновления видимых карточек. */
	private promptDashboardLayoutsState: PromptDashboardLayouts = normalizePromptDashboardLayouts();
	private promptDashboardLayoutMode: PromptDashboardLayoutMode = 'two-columns';
	/** Виджеты, скрытые меню «⋯» панели: их данные не загружаются, как у свёрнутых. Общие для обеих ширин. */
	private promptDashboardHiddenSections: PromptDashboardSectionKey[] = [];
	/** Неподтверждённое раскрытие сохраняет политику видимой страницы при внешних изменениях настроек. */
	private readonly promptDashboardCollapseOverrides: Record<PromptDashboardLayoutMode,
		Map<PromptDashboardSectionKey, { revision: number; collapsed: boolean }>> = {
		'single-column': new Map(), 'two-columns': new Map(),
	};
	private promptDashboardCollapseRevision = 0;
	/** Очередь ожидающих сохранений по составному ключу (uuid::id). Хранит снимок и промис завершения. */
	private pendingSaveQueue = new Map<string, PendingSaveEntry>();
	private readonly queuedEditorSaves = new Set<QueuedEditorSave>();
	/** Только выполненные этим хостом переносы остаются доступны исходной форме до подтверждения папки. */
	private readonly pendingEditorFolders = new WeakMap<Prompt, PendingEditorFolders>();
	private readonly observedEditorFields = new WeakMap<Prompt, ObservedEditorFields>();
	/** Только последнее чтение config.json может обновить исходную форму. */
	private readonly externalConfigReads = new WeakMap<Prompt, symbol>();
	private readonly localReportEdits = new WeakMap<Prompt, { base: string; value: string }>();
	private isShuttingDown = false;
	/** Stable keys промптов, для которых уже запущено фоновое AI-обогащение (дедупликация) */
	private pendingEnrichmentPromptKeys = new Set<string>();
	private pendingPromptAiEnrichmentStates = new Map<string, { title: boolean; description: boolean }>();
	private readonly markdownRenderer = new MarkdownIt({
		html: false,
		linkify: true,
		breaks: false,
		typographer: false,
	});
	private pendingGlobalAgentContextSync: string | null = null;
	private globalAgentContextSyncTimer: NodeJS.Timeout | null = null;
	private isGlobalAgentContextSyncInProgress = false;
	private globalAgentContextPersistQueue: Promise<void> = Promise.resolve();

	private syncStartupEditorRestoreState(): void {
		if (this.isShuttingDown) {
			return;
		}

		const promptId = (this.panelPromptRefs.get(SINGLE_EDITOR_PANEL_KEY)?.id || '').trim() || null;
		void this.stateService.saveStartupEditorRestoreState(Boolean(openPanels.get(SINGLE_EDITOR_PANEL_KEY)), promptId);
	}

	/** Match both the public panel type and the internal type exposed by VS Code's tabs API. */
	private isPromptEditorTab(tab: vscode.Tab): boolean {
		const input = tab.input as { viewType?: unknown } | null | undefined;
		if (!input || typeof input !== 'object') {
			return false;
		}
		// Restored/inactive tabs may have no WebviewPanel handle yet, especially over a remote tunnel.
		return input.viewType === EDITOR_PANEL_VIEW_TYPE
			|| input.viewType === `mainThreadWebview-${EDITOR_PANEL_VIEW_TYPE}`;
	}

	/** Сначала получает геометрию workbench, затем сопоставляет её с актуальными вкладками после Split Left/Right. */
	private async readPromptEditorGroupGeometry(
		panel: vscode.WebviewPanel, readWindowScope: (activeColumn: number) => Promise<DashboardChatWindow | undefined>,
	): Promise<PromptEditorGroupGeometry | undefined> {
		const layout = await vscode.commands.executeCommand<WorkbenchEditorGroupLayout>('vscode.getEditorLayout');
		const count = getDashboardLayoutGroupCount(layout);
		const tabs = vscode.window.tabGroups;
		const groups = tabs.all;
		// Сетка уже перестроена, но модель вкладок ещё в пути. Следующее событие групп подтвердит новую сторону.
		if (count > groups.length) return undefined;
		const visiblePrompts = groups.filter(group => group.activeTab && this.isPromptEditorTab(group.activeTab));
		const column = visiblePrompts.length === 1 ? visiblePrompts[0].viewColumn : panel.viewColumn;
		if (!count || !column) return { singleGroup: false, hideDashboard: false };
		const activeColumn = tabs.activeTabGroup.viewColumn;
		if (count !== 2 && (count === groups.length || column === activeColumn)) {
			return { singleGroup: count === 1, hideDashboard: false };
		}
		const scope = count === groups.length ? undefined : await readWindowScope(activeColumn);
		const first = getDashboardWindowFirstColumn(groups, activeColumn, count, scope);
		if (first === undefined) return { singleGroup: false };
		if (column < first || column >= first + count) {
			// Окно промпта отдельно. Его единственную группу можно доказать по оставшемуся числу групп.
			return groups.length - count === 1 ? { singleGroup: true, hideDashboard: false } : { singleGroup: false };
		}
		const groupWidthFraction = count === 2 ? getHiddenDashboardGroupWidthFraction(layout, column - first + 1) : undefined;
		return groupWidthFraction === undefined
			? { singleGroup: count === 1, hideDashboard: false }
			: { singleGroup: false, hideDashboard: true, groupWidthFraction };
	}

	/** Возвращает все видимые вкладки prompt editor независимо от внутреннего Map-трекинга. */
	private getPromptEditorTabs(): vscode.Tab[] {
		return vscode.window.tabGroups.all
			.flatMap(group => [...group.tabs])
			.filter(tab => this.isPromptEditorTab(tab));
	}

	/** Выбирает вкладку prompt editor, которую нужно оставить открытой. */
	private resolvePromptEditorTabToKeep(tabs: vscode.Tab[]): vscode.Tab | undefined {
		const activeGroupTab = vscode.window.tabGroups.activeTabGroup.activeTab;
		if (activeGroupTab && tabs.includes(activeGroupTab)) {
			return activeGroupTab;
		}

		return tabs.find(tab => tab.isActive) || tabs[0];
	}

	/** Закрывает лишние VS Code вкладки prompt editor, даже если они выпали из openPanels. */
	private closeDuplicatePromptEditorTabs(): void {
		const tabs = this.getPromptEditorTabs();
		if (tabs.length <= 1) {
			return;
		}

		const tabToKeep = this.resolvePromptEditorTabToKeep(tabs);
		const tabsToClose = tabToKeep ? tabs.filter(tab => tab !== tabToKeep) : tabs.slice(1);
		if (tabsToClose.length === 0) {
			return;
		}

		void vscode.window.tabGroups.close(tabsToClose, true);
	}

	/** Планирует cleanup дублей после того, как VS Code применит изменение tabGroups. */
	private schedulePromptEditorTabCleanup(): void {
		if (this.promptEditorTabCleanupTimer) {
			clearTimeout(this.promptEditorTabCleanupTimer);
		}

		this.promptEditorTabCleanupTimer = setTimeout(() => {
			this.promptEditorTabCleanupTimer = null;
			this.closeDuplicatePromptEditorTabs();
		}, 0);
	}

	/** Silent-dispose известных дублей, чтобы их dispose-handler не перезаписал активный промпт. */
	private disposeTrackedDuplicatePromptEditorPanels(panelToKeep: vscode.WebviewPanel): void {
		for (const panel of [...this.promptEditorPanels]) {
			if (panel === panelToKeep || this.silentClosePanels.has(panel)) {
				continue;
			}

			this.silentClosePanels.add(panel);
			panel.dispose();
		}
	}

	/** Закрепляет singleton prompt editor на уровне WebviewPanel и вкладок VS Code. */
	private enforceSinglePromptEditorPage(panelToKeep: vscode.WebviewPanel): void {
		this.disposeTrackedDuplicatePromptEditorPanels(panelToKeep);
		this.schedulePromptEditorTabCleanup();
	}

	/** Переключает prompt панели и очищает reactive state предыдущей identity. */
	private setPanelPromptRef(panelKey: string, prompt: Prompt): void {
		const previousPrompt = this.panelPromptRefs.get(panelKey);
		const promptIdentityChanged = !previousPrompt
			|| (previousPrompt.id || '').trim() !== (prompt.id || '').trim()
			|| (previousPrompt.promptUuid || '').trim() !== (prompt.promptUuid || '').trim();
		if (promptIdentityChanged) {
			this.clearPromptDashboardReactiveRefreshTimer(panelKey, true);
			this.promptDashboardPendingRefreshOnReveal.delete(panelKey);
			this.promptDashboardVisibleRefreshGraceUntilByPanel.set(
				panelKey,
				Date.now() + PROMPT_DASHBOARD_INITIAL_VISIBLE_REFRESH_GRACE_MS,
			);
		}

		this.panelPromptRefs.set(panelKey, prompt);
		if (prompt.chatTarget === 'claude' && prompt.claudeChat) {
			// Наблюдение и SDK не задерживают первую отрисовку редактора.
			void Promise.resolve().then(async () => {
				if (this.whenProvidersReady && (!await this.whenProvidersReady() || this.panelPromptRefs.get(panelKey) !== prompt)) {
					return;
				}
				await this.trackClaudePrompt(prompt);
				return this.refreshClaudePrompt(prompt);
			}).catch(error => this.reportClaudeTrackingError(error));
		}
		if (panelKey === SINGLE_EDITOR_PANEL_KEY) {
			this.syncStartupEditorRestoreState();
		}
	}

	private resolvePromptSaveSerializationKey(prompt: Pick<Prompt, 'id' | 'promptUuid'>): string {
		const normalizedPromptUuid = (prompt.promptUuid || '').trim();
		if (normalizedPromptUuid) {
			return normalizedPromptUuid;
		}

		return (prompt.id || '').trim() || '__unknown_prompt__';
	}

	private enqueuePromptSaveOperation<T>(
		prompt: Pick<Prompt, 'id' | 'promptUuid'>,
		operation: () => Promise<T>,
	): Promise<T> {
		const serializationKey = this.resolvePromptSaveSerializationKey(prompt);
		const previousOperation = this.pendingPromptSaveChainByPromptKey.get(serializationKey) || Promise.resolve();
		const currentOperation = previousOperation
			.catch(() => undefined)
			.then(() => operation());

		const barrier = currentOperation
			.catch(() => undefined)
			.then(() => undefined);

		this.pendingPromptSaveChainByPromptKey.set(serializationKey, barrier);
		void barrier.finally(() => {
			if (this.pendingPromptSaveChainByPromptKey.get(serializationKey) === barrier) {
				this.pendingPromptSaveChainByPromptKey.delete(serializationKey);
			}
		});

		return currentOperation;
	}

	private setPendingSaveEntry(queueKey: string, entry: PendingSaveEntry): void {
		this.pendingSaveQueue.set(queueKey, entry);
	}

	private movePendingSaveEntry(currentKey: string, nextKey: string, entry: PendingSaveEntry): void {
		const currentEntry = this.pendingSaveQueue.get(currentKey);
		if (!currentEntry || currentEntry.operationId !== entry.operationId) {
			return;
		}

		if (currentKey !== nextKey) {
			this.pendingSaveQueue.delete(currentKey);
		}

		this.pendingSaveQueue.set(nextKey, entry);
	}

	private clearPendingSaveEntry(queueKey: string, operationId: string): void {
		const entry = this.pendingSaveQueue.get(queueKey);
		if (entry?.operationId === operationId) {
			this.pendingSaveQueue.delete(queueKey);
		}
	}

	private normalizePromptConfigFieldChangedAt(
		changedAt?: Record<string, number> | PromptConfigFieldChangedAt | null,
	): PromptConfigFieldChangedAt {
		const normalized: PromptConfigFieldChangedAt = {};
		if (!changedAt) {
			return normalized;
		}

		for (const field of PROMPT_CONFIG_SYNC_FIELDS) {
			const value = changedAt[field];
			if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
				normalized[field] = value;
			}
		}

		return normalized;
	}

	private getPanelPromptConfigFieldChangedAt(panelKey: string): PromptConfigFieldChangedAt {
		return this.normalizePromptConfigFieldChangedAt(this.panelPromptConfigFieldChangedAt.get(panelKey));
	}

	private normalizePromptLocalRevision(value?: number | null): number {
		if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
			return PROMPT_LOCAL_REVISION_DEFAULT;
		}

		return Math.max(PROMPT_LOCAL_REVISION_DEFAULT, Math.trunc(value));
	}

	private getPanelLatestLocalPromptRevision(panelKey: string): number {
		return this.normalizePromptLocalRevision(this.panelLatestLocalPromptRevisions.get(panelKey));
	}

	private setPanelLatestLocalPromptRevision(panelKey: string, value?: number | null): void {
		this.panelLatestLocalPromptRevisions.set(panelKey, this.normalizePromptLocalRevision(value));
	}

	private setPanelPromptConfigFieldChangedAt(
		panelKey: string,
		changedAt?: Record<string, number> | PromptConfigFieldChangedAt | null,
	): void {
		const normalized = this.normalizePromptConfigFieldChangedAt(changedAt);
		if (Object.keys(normalized).length === 0) {
			this.panelPromptConfigFieldChangedAt.delete(panelKey);
			return;
		}

		this.panelPromptConfigFieldChangedAt.set(panelKey, normalized);
	}

	private retainPanelPromptConfigFieldChangedAt(
		panelKey: string,
		retainedFields: PromptConfigSyncField[],
	): void {
		const current = this.getPanelPromptConfigFieldChangedAt(panelKey);
		const retained = new Set(retainedFields);
		const next: PromptConfigFieldChangedAt = {};

		for (const field of retained) {
			const value = current[field];
			if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
				next[field] = value;
			}
		}

		this.setPanelPromptConfigFieldChangedAt(panelKey, next);
	}

	private resolveOpenEditorPanel(panelKey: string): vscode.WebviewPanel | undefined {
		const directPanel = openPanels.get(panelKey);
		if (directPanel) {
			return directPanel;
		}

		const promptId = (this.panelPromptRefs.get(panelKey)?.id || '').trim();
		return promptId ? openPanels.get(promptId) : undefined;
	}

	/** Снимок пользовательских настроек не содержит runtime-данных и локального раскрытия Process. */
	private getPromptUiSettings(): PromptUiSettingsSnapshot {
		return {
			editorLayout: this.stateService.getPromptEditorLayout(),
			dashboardLayouts: this.stateService.getPromptDashboardLayouts(),
			dashboardPreferences: this.stateService.getPromptDashboardPreferences(),
		};
	}

	/** Объединяет серию application-записей в одну доставку подтверждённого снимка. */
	private promptUiSettingsBroadcastPending = false;

	/** Применяет настройки другого окна после принятых записей, затем уведомляет живые webview. */
	private async broadcastPromptUiSettings(): Promise<void> {
		if (this.promptUiSettingsBroadcastPending) {
			return;
		}
		this.promptUiSettingsBroadcastPending = true;
		try {
			await this.stateService.waitForPromptDashboardSaves();
			this.stateService.invalidatePromptUiSettings();
			const settings = this.getPromptUiSettings();
			this.promptDashboardLayoutsState = this.applyPromptDashboardCollapseOverrides(settings.dashboardLayouts);
			// Скрытие виджетов меню «⋯» могло измениться в другом окне: загрузка следует за подтверждённой настройкой.
			this.promptDashboardHiddenSections = settings.dashboardPreferences?.hiddenSections ?? [];
			this.syncPromptDashboardCollapsedState();
			for (const panel of new Set(openPanels.values())) {
				void Promise.resolve(panel.webview.postMessage({ type: 'promptUiSettingsChanged', settings }))
					.catch(() => undefined);
			}
		} finally {
			this.promptUiSettingsBroadcastPending = false;
		}
	}

	/** Согласует фоновую загрузку с фактически видимыми pending/failed флагами, не меняя сохранённый снимок. */
	private applyPromptDashboardCollapseOverrides(layouts: PromptDashboardLayouts): PromptDashboardLayouts {
		const next = normalizePromptDashboardLayouts(layouts);
		for (const mode of ['single-column', 'two-columns'] as const) {
			for (const [section, override] of this.promptDashboardCollapseOverrides[mode]) {
				if (override.collapsed) {
					next[mode].collapsedSections[section] = true;
				} else {
					delete next[mode].collapsedSections[section];
				}
			}
		}
		return next;
	}

	/** Новые действия вытесняют только те же флаги; независимые ошибочные изменения остаются видимыми. */
	private registerPromptDashboardCollapseChange(
		mode: PromptDashboardLayoutMode,
		state: PromptDashboardCollapsedSections,
		base?: PromptDashboardCollapsedSections,
	): number {
		const revision = ++this.promptDashboardCollapseRevision;
		for (const section of PROMPT_DASHBOARD_SECTION_KEYS) {
			if (base === undefined || (base[section] === true) !== (state[section] === true)) {
				this.promptDashboardCollapseOverrides[mode].set(section, { revision, collapsed: state[section] === true });
			}
		}
		return revision;
	}

	/** Подтверждение не удаляет более новую правку того же флага; тесты editorPanelManager.test.ts. */
	private confirmPromptDashboardCollapseChange(mode: PromptDashboardLayoutMode, revision: number): void {
		const previous = JSON.stringify(this.getPromptDashboardCollapsedSections());
		for (const [section, override] of this.promptDashboardCollapseOverrides[mode]) {
			if (override.revision === revision) {
				this.promptDashboardCollapseOverrides[mode].delete(section);
			}
		}
		this.promptDashboardLayoutsState = this.applyPromptDashboardCollapseOverrides(this.stateService.getPromptDashboardLayouts());
		if (JSON.stringify(this.getPromptDashboardCollapsedSections()) !== previous) {
			this.syncPromptDashboardCollapsedState();
		}
	}

	/** Возвращает общую для промптов карту сворачивания текущего режима ширины. */
	private getPromptDashboardCollapsedSections(): PromptDashboardCollapsedSections {
		return this.promptDashboardLayoutsState[this.promptDashboardLayoutMode].collapsedSections;
	}

	/** Возвращает общий для промптов порядок карточек текущего режима ширины. */
	private getPromptDashboardSectionOrder(): PromptDashboardSectionOrder {
		return this.promptDashboardLayoutsState[this.promptDashboardLayoutMode].sectionOrder;
	}

	/**
	 * Карта для решений о загрузке: свёрнутые секции текущей ширины и виджеты, скрытые меню «⋯».
	 * Webview получает только сохранённое сворачивание, поэтому после показа виджет остаётся в прежнем состоянии.
	 */
	private getPromptDashboardWorkCollapsedSections(): PromptDashboardCollapsedSections {
		return mergePromptDashboardHiddenSections(this.getPromptDashboardCollapsedSections(), this.promptDashboardHiddenSections);
	}

	/** Resolve host widget payloads hidden by the shared collapse state or the widgets menu. */
	private getCollapsedPromptDashboardWidgets(): PromptDashboardWidgetKind[] {
		return resolveCollapsedPromptDashboardWidgets(this.getPromptDashboardWorkCollapsedSections());
	}

	/** Check whether host-side work for one dashboard widget can be skipped. */
	private isPromptDashboardWidgetCollapsed(widget: PromptDashboardWidgetKind): boolean {
		return shouldSkipPromptDashboardWidgetRefresh(this.getPromptDashboardWorkCollapsedSections(), widget);
	}

	/** Keep prompt-dashboard refresh policy aligned with the shared collapsed dashboard state. */
	private syncPromptDashboardCollapsedState(): void {
		const promptDashboardService = this.promptDashboardService as unknown as {
			setCollapsedSections?: (state: PromptDashboardCollapsedSections) => void;
			setDockerWidgetCollapsed: (collapsed: boolean) => void;
		};
		if (typeof promptDashboardService.setCollapsedSections === 'function') {
			promptDashboardService.setCollapsedSections(this.getPromptDashboardWorkCollapsedSections());
			return;
		}

		promptDashboardService.setDockerWidgetCollapsed(this.isPromptDashboardWidgetCollapsed('docker'));
	}

	private getPromptEditorViewFallbackKey(panelKey: string): string {
		return `panel:${panelKey}`;
	}

	private getPromptEditorViewStateSource(
		panelKey: string,
		prompt?: Partial<Prompt> | null,
		overrides?: { promptId?: string | null; promptUuid?: string | null },
	): EditorPromptViewStateKeySource {
		return {
			promptUuid: overrides?.promptUuid ?? prompt?.promptUuid ?? null,
			promptId: overrides?.promptId ?? prompt?.id ?? null,
			fallbackKey: this.getPromptEditorViewFallbackKey(panelKey),
		};
	}

	private getPromptEditorViewState(
		panelKey: string,
		prompt?: Partial<Prompt> | null,
		overrides?: { promptId?: string | null; promptUuid?: string | null },
	): EditorPromptViewState {
		const source = this.getPromptEditorViewStateSource(panelKey, prompt, overrides);
		let state: EditorPromptViewState | undefined;
		for (const queueKey of this.getPromptEditorViewStateSaveQueueKeys(source)) {
			const latestQueuedState = this.latestPromptEditorViewStateByQueueKey.get(queueKey);
			if (latestQueuedState) {
				state = normalizeEditorPromptViewState(latestQueuedState);
				break;
			}
		}
		state ??= this.stateService.getPromptEditorViewState(source);
		const keys = getEditorPromptPlanViewModeKeys(source);
		const pendingMode = keys.map(key => this.latestPromptPlanModeByKey.get(key)).find(mode => mode !== undefined);
		const chosenMode = pendingMode ?? this.stateService.getPromptPlanViewMode?.(source);
		return chosenMode ? { ...state, planViewMode: chosenMode } : state;
	}

	/** Resolve all in-memory queue keys for a prompt editor view-state source. */
	private getPromptEditorViewStateSaveQueueKeys(source: EditorPromptViewStateKeySource | null | undefined): string[] {
		const keys = getEditorPromptViewStateStorageKeys(source);
		return keys.length > 0 ? keys : ['fallback:editor'];
	}

	/** Resolve the primary in-memory queue key for a prompt editor view-state save. */
	private getPromptEditorViewStateSaveQueueKey(source: EditorPromptViewStateKeySource | null | undefined): string {
		return this.getPromptEditorViewStateSaveQueueKeys(source)[0] || 'fallback:editor';
	}

	/** Resolve the target view state before the prompt payload is loaded. */
	private getPromptLoadingEditorViewState(panelKey: string, target: PromptOpenTarget): EditorPromptViewState {
		return this.getPromptEditorViewState(panelKey, null, {
			promptId: target.id,
			promptUuid: target.promptUuid,
		});
	}

	/** Force the next prompt-open payload for a panel to land on the main tab. */
	private markPanelForceMainTabOnNextOpen(panelKey: string, shouldForce: boolean): void {
		if (shouldForce) {
			this.panelForceMainTabOnNextOpen.add(panelKey);
			return;
		}

		this.panelForceMainTabOnNextOpen.delete(panelKey);
	}

	/** Consume one-shot main-tab forcing for a panel open payload. */
	private consumePanelForceMainTabOnNextOpen(panelKey: string): boolean {
		if (!this.panelForceMainTabOnNextOpen.has(panelKey)) {
			return false;
		}

		this.panelForceMainTabOnNextOpen.delete(panelKey);
		return true;
	}

	private postPromptPlanSnapshot(panelKey: string, promptId: string | undefined, exists: boolean, content: string): void {
		void this.postMessageToCurrentPanel(panelKey, {
			type: 'promptPlanUpdated',
			promptId: (promptId || '').trim() || undefined,
			exists,
			content,
		} satisfies ExtensionToWebviewMessage);
	}

	private clearPromptPlanTracking(panelKey: string): void {
		const entry = this.promptPlanByPanelKey.get(panelKey);
		if (!entry) {
			return;
		}

		for (const disposable of entry.disposables) {
			disposable.dispose();
		}

		this.promptPlanByPanelKey.delete(panelKey);
	}

	private async readPromptPlanSnapshot(panelKey: string, promptId: string, fileUri: vscode.Uri): Promise<void> {
		const entry = this.promptPlanByPanelKey.get(panelKey);
		if (!entry || entry.uri.toString() !== fileUri.toString()) {
			return;
		}

		const promptRef = this.panelPromptRefs.get(panelKey);
		const currentPromptId = (promptRef?.id || '').trim();
		if (!promptRef || !shouldShowPromptPlanForStatus(promptRef.status) || currentPromptId !== promptId) {
			// При несовпадении ID (например, после rename папки) — только чистим tracking.
			// Не отправляем пустой snapshot: актуальный план придёт через requestPromptPlanState
			// после обработки save-ответа в webview, что предотвращает мигание пустого плана.
			this.clearPromptPlanTracking(panelKey);
			return;
		}

		let content = '';
		let exists = true;
		const openDocument = vscode.workspace.textDocuments.find(document => document.uri.toString() === fileUri.toString());
		if (openDocument) {
			content = openDocument.getText();
		} else {
			try {
				const fileBytes = await vscode.workspace.fs.readFile(fileUri);
				content = Buffer.from(fileBytes).toString('utf-8');
			} catch {
				exists = false;
				content = '';
			}
		}

		if (entry.exists === exists && entry.lastSyncedContent === content) {
			return;
		}

		entry.exists = exists;
		entry.lastSyncedContent = content;
		this.postPromptPlanSnapshot(panelKey, promptId, exists, exists ? content : '');
	}

	private async syncPromptPlanSnapshot(panelKey: string, prompt: Prompt): Promise<void> {
		const promptId = (prompt.id || '').trim();
		if (!shouldShowPromptPlanForStatus(prompt.status) || !promptId) {
			this.clearPromptPlanTracking(panelKey);
			this.postPromptPlanSnapshot(panelKey, promptId || undefined, false, '');
			return;
		}

		const fileUri = this.storageService.getPromptPlanUri(promptId);
		const fileUriKey = fileUri.toString();
		let entry = this.promptPlanByPanelKey.get(panelKey);
		if (!entry || entry.uri.toString() !== fileUriKey) {
			this.clearPromptPlanTracking(panelKey);

			const watcher = vscode.workspace.createFileSystemWatcher(
				new vscode.RelativePattern(path.dirname(fileUri.fsPath), path.basename(fileUri.fsPath))
			);
			const disposables: vscode.Disposable[] = [
				watcher,
				watcher.onDidCreate(() => {
					void this.readPromptPlanSnapshot(panelKey, promptId, fileUri);
				}),
				watcher.onDidChange(() => {
					void this.readPromptPlanSnapshot(panelKey, promptId, fileUri);
				}),
				watcher.onDidDelete(() => {
					void this.readPromptPlanSnapshot(panelKey, promptId, fileUri);
				}),
			];

			entry = {
				uri: fileUri,
				lastSyncedContent: '',
				exists: false,
				disposables,
			};
			this.promptPlanByPanelKey.set(panelKey, entry);
		}

		await this.readPromptPlanSnapshot(panelKey, promptId, fileUri);
	}

	/** Guard не допускает отложенную очистку после stat, если подтверждённый запуск уже сменился. */
	private async clearPromptPlanFileIfExists(
		panelKey: string, promptId: string, isCurrent: () => boolean = () => true,
	): Promise<void> {
		const normalizedPromptId = (promptId || '').trim();
		if (!normalizedPromptId || !isCurrent()) {
			return;
		}

		const planUri = this.storageService.getPromptPlanUri(normalizedPromptId);
		try {
			await vscode.workspace.fs.stat(planUri);
		} catch {
			return;
		}
		if (!isCurrent()) return;

		try {
			const openDocument = vscode.workspace.textDocuments.find(document => document.uri.toString() === planUri.toString());
			if (openDocument) {
				const documentRange = new vscode.Range(
					openDocument.positionAt(0),
					openDocument.positionAt(openDocument.getText().length),
				);
				const edit = new vscode.WorkspaceEdit();
				edit.replace(planUri, documentRange, '');
				await vscode.workspace.applyEdit(edit);
				if (openDocument.isDirty && isCurrent()) {
					this.storageService.markInternalWatchedPromptFileWrite(planUri);
					await openDocument.save();
				}
			} else {
				this.storageService.markInternalWatchedPromptFileWrite(planUri);
				await vscode.workspace.fs.writeFile(planUri, Buffer.from('', 'utf-8'));
			}

			const trackedEntry = this.promptPlanByPanelKey.get(panelKey);
			if (isCurrent() && trackedEntry && trackedEntry.uri.toString() === planUri.toString()) {
				await this.readPromptPlanSnapshot(panelKey, normalizedPromptId, planUri);
			}
		} catch (error) {
			this.hooksOutput.appendLine(`[plan-clear] failed for prompt=${normalizedPromptId}: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	private clearGlobalAgentContextSyncTimer(): void {
		if (!this.globalAgentContextSyncTimer) {
			return;
		}

		clearTimeout(this.globalAgentContextSyncTimer);
		this.globalAgentContextSyncTimer = null;
	}

	/** Detach best-effort background timers so they do not keep the Node event loop alive on their own. */
	private unrefBackgroundTimer(timer: ReturnType<typeof setTimeout> | null | undefined): void {
		const maybeNodeTimer = timer as { unref?: () => void } | null | undefined;
		maybeNodeTimer?.unref?.();
	}

	private scheduleGlobalAgentContextSync(context: string): void {
		if (this.isShuttingDown) {
			return;
		}

		this.pendingGlobalAgentContextSync = context;
		if (this.isGlobalAgentContextSyncInProgress) {
			return;
		}

		if (!vscode.window.activeTextEditor?.document) {
			return;
		}

		this.clearGlobalAgentContextSyncTimer();
		this.globalAgentContextSyncTimer = setTimeout(() => {
			this.globalAgentContextSyncTimer = null;
			void this.flushGlobalAgentContextSync();
		}, GLOBAL_AGENT_CONTEXT_SYNC_DELAY_MS);
		this.unrefBackgroundTimer(this.globalAgentContextSyncTimer);
	}

	private async flushGlobalAgentContextSync(): Promise<void> {
		if (this.isShuttingDown || this.isGlobalAgentContextSyncInProgress) {
			return;
		}

		if (!vscode.window.activeTextEditor?.document) {
			return;
		}

		const context = this.pendingGlobalAgentContextSync;
		if (context === null) {
			return;
		}

		this.pendingGlobalAgentContextSync = null;
		this.isGlobalAgentContextSyncInProgress = true;
		try {
			await this.workspaceService.syncGlobalAgentInstructionsFile(context);
		} catch {
			// Keep UI responsive even if project instruction file sync fails.
		} finally {
			this.isGlobalAgentContextSyncInProgress = false;
			if (this.pendingGlobalAgentContextSync !== null) {
				this.scheduleGlobalAgentContextSync(this.pendingGlobalAgentContextSync);
			}
		}
	}

	private async persistGlobalAgentContext(context: string, source?: GlobalAgentContextSource): Promise<void> {
		const persist = async () => {
			await this.stateService.saveGlobalAgentContext(context, source);
			this.scheduleGlobalAgentContextSync(context);
		};

		const nextPersist = this.globalAgentContextPersistQueue.then(persist, persist);
		this.globalAgentContextPersistQueue = nextPersist.catch(() => {
			// keep the queue usable for subsequent saves
		});
		await nextPersist;
	}

	private getProjectInstructionsUri(): vscode.Uri {
		return vscode.Uri.file(getProjectInstructionsFilePath(this.storageService.getStorageDirectoryPath()));
	}

	private async ensureProjectInstructionsDirectory(): Promise<void> {
		await this.storageService.ensureStorageDir();
		const chatMemoryDirectory = getChatMemoryDirectoryPath(this.storageService.getStorageDirectoryPath());
		await vscode.workspace.fs.createDirectory(vscode.Uri.file(chatMemoryDirectory));
	}

	private async readProjectInstructionsState(): Promise<{ exists: boolean; content: string }> {
		const fileUri = this.getProjectInstructionsUri();
		try {
			const fileBytes = await vscode.workspace.fs.readFile(fileUri);
			const raw = Buffer.from(fileBytes).toString('utf-8');
			return {
				exists: true,
				content: EditorPanelManager.stripInstructionFrontmatter(raw),
			};
		} catch {
			return {
				exists: false,
				content: '',
			};
		}
	}

	private async buildProjectInstructionsMessage(): Promise<ExtensionToWebviewMessage> {
		const state = await this.readProjectInstructionsState();
		return {
			type: 'projectInstructions',
			content: state.content,
			exists: state.exists,
		};
	}

	private async broadcastProjectInstructionsState(): Promise<void> {
		const message = await this.buildProjectInstructionsMessage();
		for (const panel of openPanels.values()) {
			void panel.webview.postMessage(message);
		}
	}

	private async persistProjectInstructions(content: string): Promise<void> {
		await this.ensureProjectInstructionsDirectory();
		const fileUri = this.getProjectInstructionsUri();
		const trimmed = (typeof content === 'string' ? content : '').trim();
		const fileContent = EditorPanelManager.normalizeInstructionContent(trimmed);

		try {
			const currentBytes = await vscode.workspace.fs.readFile(fileUri);
			const currentContent = Buffer.from(currentBytes).toString('utf-8');
			if (currentContent === fileContent) {
				return;
			}
		} catch {
			// File does not exist yet.
		}

		await vscode.workspace.fs.writeFile(fileUri, Buffer.from(fileContent, 'utf-8'));
		await this.broadcastProjectInstructionsState();
	}

	private async normalizeSavedProjectInstructions(document: vscode.TextDocument): Promise<void> {
		if (!this.isProjectInstructionsUri(document.uri)) {
			return;
		}

		const normalizedContent = EditorPanelManager.normalizeInstructionContent(document.getText());
		if (normalizedContent !== document.getText()) {
			await vscode.workspace.fs.writeFile(document.uri, Buffer.from(normalizedContent, 'utf-8'));
		}

		await this.broadcastProjectInstructionsState();
	}

	private async openProjectInstructionsInEditor(): Promise<void> {
		await this.ensureProjectInstructionsDirectory();
		const fileUri = this.getProjectInstructionsUri();

		try {
			await vscode.workspace.fs.stat(fileUri);
		} catch {
			await vscode.workspace.fs.writeFile(
				fileUri,
				Buffer.from(EditorPanelManager.normalizeInstructionContent(''), 'utf-8'),
			);
		}

		const openDocument = vscode.workspace.textDocuments.find(document => document.uri.toString() === fileUri.toString());
		if (openDocument) {
			await vscode.window.showTextDocument(openDocument, {
				viewColumn: vscode.ViewColumn.Beside,
				preview: false,
				preserveFocus: false,
			});
			return;
		}

		const doc = await vscode.workspace.openTextDocument(fileUri);
		await vscode.window.showTextDocument(doc, {
			viewColumn: vscode.ViewColumn.Beside,
			preview: false,
			preserveFocus: false,
		});
	}

	private isProjectInstructionsUri(uri: vscode.Uri): boolean {
		return uri.toString() === this.getProjectInstructionsUri().toString();
	}

	private getRemoteGlobalContextUrl(): string {
		return vscode.workspace
			.getConfiguration('promptManager')
			.get<string>('editor.globalContextUrl', '')
			.trim();
	}

	private canLoadRemoteGlobalContext(): boolean {
		return this.getRemoteGlobalContextUrl().length > 0;
	}

	/** Check whether the shared-context auto-load flag is enabled in workspace settings. */
	private isRemoteGlobalContextAutoLoadEnabled(): boolean {
		return vscode.workspace
			.getConfiguration('promptManager')
			.get<boolean>('editor.autoLoadContext', true) === true;
	}

	/** OS-level auto-submit is opt-in per prompt because xdotool can target the wrong window. */
	private isPromptXdotoolAutoStartEnabled(prompt: Pick<Prompt, 'autoStartChatWithXdotool'>): boolean {
		return prompt.autoStartChatWithXdotool === true;
	}

	/** Normalize source values arriving from the webview before they are persisted. */
	private normalizeIncomingGlobalAgentContextSource(
		source: unknown,
		context: string,
	): GlobalAgentContextSource {
		const trimmedContext = (context || '').trim();
		if (!trimmedContext) {
			return 'empty';
		}

		return source === 'remote' ? 'remote' : 'manual';
	}

	/** Persist the latest webview-side context/source before start-chat decisions use workspace state. */
	private async syncIncomingGlobalAgentContextState(
		context: string | undefined,
		source: unknown,
		exceptPanel?: vscode.WebviewPanel,
	): Promise<void> {
		if (typeof context !== 'string' && typeof source !== 'string') {
			return;
		}

		const nextContext = typeof context === 'string'
			? context
			: this.stateService.getGlobalAgentContext();
		const nextSource = this.normalizeIncomingGlobalAgentContextSource(source, nextContext);
		if (
			nextContext === this.stateService.getGlobalAgentContext()
			&& nextSource === this.stateService.getGlobalAgentContextSource()
		) {
			return;
		}

		await this.persistGlobalAgentContext(nextContext, nextSource);
		this.broadcastGlobalContextState(exceptPanel);
	}

	/** Check whether Start Chat may refresh the shared agent context automatically. */
	private shouldAutoRefreshRemoteGlobalContextOnStartChat(): boolean {
		if (!this.canLoadRemoteGlobalContext()) {
			return false;
		}

		const source = this.stateService.getGlobalAgentContextSource();
		return this.isRemoteGlobalContextAutoLoadEnabled()
			&& source !== 'manual';
	}

	/** Load remote context and persist it as a remote snapshot. */
	private async loadAndPersistRemoteGlobalAgentContext(): Promise<string> {
		const context = await this.loadRemoteGlobalAgentContext();
		await this.persistGlobalAgentContext(context, 'remote');
		return context;
	}

	/** Resolve the shared agent context for chat start with safe remote-refresh fallback. */
	private async resolveGlobalAgentContextForChatStart(
		promptId: string,
		notifyState?: (state: 'started' | 'completed' | 'fallback') => void,
	): Promise<string> {
		const persistedContext = this.stateService.getGlobalAgentContext();
		if (!this.shouldAutoRefreshRemoteGlobalContextOnStartChat()) {
			return persistedContext;
		}

		try {
			notifyState?.('started');
			const refreshedContext = await this.loadAndPersistRemoteGlobalAgentContext();
			notifyState?.('completed');
			this.broadcastGlobalContextState();
			return refreshedContext;
		} catch (error) {
			notifyState?.('fallback');
			this.hooksOutput.appendLine(
				`[global-context] auto refresh failed for prompt=${promptId || '-'}: ${error instanceof Error ? error.message : String(error)}`,
			);
			return persistedContext;
		}
	}

	private getWorkspaceRootPath(): string {
		return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || '';
	}

	/** Короткое имя для шапки: сохранённая область называется по её файлу, в том числе в Tunnel. */
	private getPromptHeaderWorkspaceName(): string {
		const { workspaceFile, workspaceFolders, name } = vscode.workspace;
		if (!workspaceFile) {
			return workspaceFolders?.[0]?.name ?? name ?? '';
		}

		const suffix = '.code-workspace';
		if (workspaceFile.scheme !== 'untitled' && workspaceFile.path.toLowerCase().endsWith(suffix)) {
			return path.posix.basename(workspaceFile.path).slice(0, -suffix.length);
		}
		return name ?? '';
	}

	private toStoredContextFileReference(filePath: string): string {
		const workspaceRoot = this.getWorkspaceRootPath();
		const normalizedFsPath = path.normalize(filePath);
		if (workspaceRoot) {
			const relativePath = path.relative(workspaceRoot, normalizedFsPath);
			if (relativePath && !relativePath.startsWith('..') && !path.isAbsolute(relativePath)) {
				return normalizeContextFileReference(relativePath);
			}
		}

		return normalizeContextFileReference(normalizedFsPath);
	}

	/** Разрешает путь файла из буфера или перетаскивания по правилам файлов контекста (для быстрых заметок). */
	resolveContextFileReference(filePath: string): vscode.Uri | null {
		return this.resolveContextFileUri(filePath);
	}

	private resolveContextFileUri(filePath: string): vscode.Uri | null {
		const normalizedReference = normalizeContextFileReference(filePath);
		if (!normalizedReference) {
			return null;
		}
		if (hasContextFileParentTraversal(normalizedReference)) {
			return null;
		}

		const expandedHomePath = normalizedReference.startsWith('~/')
			? path.join(os.homedir(), normalizedReference.slice(2))
			: normalizedReference.startsWith('~\\')
				? path.join(os.homedir(), normalizedReference.slice(2))
				: normalizedReference;

		if (path.isAbsolute(expandedHomePath) || expandedHomePath.startsWith('//')) {
			return vscode.Uri.file(expandedHomePath);
		}

		const workspaceRoot = this.getWorkspaceRootPath();
		if (!workspaceRoot) {
			return null;
		}

		return vscode.Uri.file(path.join(workspaceRoot, expandedHomePath));
	}

	private getEditorWebviewLocalResourceRoots(contextFiles: string[] = []): vscode.Uri[] {
		const roots = new Map<string, vscode.Uri>();

		/** Проверяет, что parentPath совпадает с candidatePath или покрывает его как предок. */
		const isSameOrParentPath = (parentPath: string, candidatePath: string): boolean => {
			if (parentPath === candidatePath) {
				return true;
			}

			const relative = path.relative(parentPath, candidatePath);
			return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
		};

		const addRoot = (uri?: vscode.Uri | null): void => {
			if (!uri) {
				return;
			}

			const candidatePath = path.resolve(uri.fsPath);

			/** Не расширяем набор roots вложенными директориями, если предок уже добавлен. */
			for (const [existingKey, existingUri] of roots.entries()) {
				const existingPath = path.resolve(existingUri.fsPath);
				if (isSameOrParentPath(existingPath, candidatePath)) {
					return;
				}

				/** Если новый root шире, удаляем ранее добавленный вложенный root. */
				if (isSameOrParentPath(candidatePath, existingPath)) {
					roots.delete(existingKey);
				}
			}

			roots.set(candidatePath, uri);
		};

		addRoot(this.extensionUri);
		addRoot(vscode.Uri.file(this.storageService.getStorageDirectoryPath()));
		// Глобальные вложения заметок лежат вне рабочей области; постоянный корень не меняет опции при открытии окна.
		const globalQuickNotesFilesRoot = this.quickNotesController?.getGlobalFilesRoot();
		if (globalQuickNotesFilesRoot) {
			addRoot(vscode.Uri.file(globalQuickNotesFilesRoot));
		}
		for (const workspaceFolder of vscode.workspace.workspaceFolders || []) {
			addRoot(workspaceFolder.uri);
		}

		for (const contextFile of dedupeContextFileReferences(contextFiles)) {
			const fileUri = this.resolveContextFileUri(contextFile);
			if (!fileUri) {
				continue;
			}

			addRoot(vscode.Uri.file(path.dirname(fileUri.fsPath)));
		}

		return Array.from(roots.values());
	}

	private getEditorWebviewOptions(contextFiles: string[] = []): vscode.WebviewOptions {
		return {
			enableScripts: true,
			localResourceRoots: this.getEditorWebviewLocalResourceRoots(contextFiles),
		};
	}

	/** Сравнивает localResourceRoots по нормализованным путям. */
	private areEditorWebviewLocalResourceRootsEqual(
		currentRoots: readonly vscode.Uri[] | undefined,
		nextRoots: readonly vscode.Uri[] | undefined,
	): boolean {
		const left = (currentRoots || []).map((uri) => path.resolve(uri.fsPath));
		const right = (nextRoots || []).map((uri) => path.resolve(uri.fsPath));
		if (left.length !== right.length) {
			return false;
		}

		return left.every((value, index) => value === right[index]);
	}

	private updateEditorWebviewOptions(panel: vscode.WebviewPanel, contextFiles: string[] = []): void {
		const nextOptions = this.getEditorWebviewOptions(contextFiles);
		if (this.areEditorWebviewLocalResourceRootsEqual(
			panel.webview.options.localResourceRoots,
			nextOptions.localResourceRoots,
		)) {
			return;
		}

		panel.webview.options = nextOptions;
	}

	private async collectExistingContextFiles(files: string[]): Promise<{ accepted: string[]; skipped: string[] }> {
		const accepted: string[] = [];
		const skipped: string[] = [];

		for (const filePath of dedupeContextFileReferences(files)) {
			const normalizedPath = normalizeContextFileReference(filePath);
			const fileUri = this.resolveContextFileUri(normalizedPath);
			if (!fileUri) {
				skipped.push(normalizedPath);
				continue;
			}

			try {
				const stat = await vscode.workspace.fs.stat(fileUri);
				if ((stat.type & vscode.FileType.Directory) !== 0) {
					skipped.push(normalizedPath);
					continue;
				}

				accepted.push(this.toStoredContextFileReference(fileUri.fsPath));
			} catch {
				skipped.push(normalizedPath);
			}
		}

		return { accepted, skipped };
	}

	private async buildContextFileCards(files: string[], webview: vscode.Webview): Promise<PromptContextFileCard[]> {
		const normalizedPaths = dedupeContextFileReferences(files).map(filePath => normalizeContextFileReference(filePath));
		const cards = new Array<PromptContextFileCard>(normalizedPaths.length);
		let nextIndex = 0;

		/** Hydrate card metadata in stable source order while workers run in parallel. */
		const hydrateNextCard = async (): Promise<void> => {
			while (nextIndex < normalizedPaths.length) {
				const cardIndex = nextIndex;
				nextIndex += 1;

				const normalizedPath = normalizedPaths[cardIndex];
				const fileUri = this.resolveContextFileUri(normalizedPath);
				const kind = getContextFileKind(normalizedPath);
				const extension = getContextFileExtension(normalizedPath);
				const attachmentDetails = await this.resolveFileAttachmentDetails(fileUri, kind, webview);

				cards[cardIndex] = {
					path: normalizedPath,
					displayName: getContextFileDisplayName(normalizedPath),
					directoryLabel: getContextFileDirectoryLabel(normalizedPath),
					extension,
					tileLabel: getContextFileTileLabel(normalizedPath, kind),
					kind,
					typeLabel: getContextFileTypeLabel(kind, extension),
					exists: attachmentDetails.exists,
					sizeBytes: attachmentDetails.sizeBytes,
					sizeLabel: attachmentDetails.exists ? formatContextFileSize(attachmentDetails.sizeBytes) : '-',
					modifiedAt: attachmentDetails.modifiedAt,
					previewUri: attachmentDetails.previewUri,
				};
			}
		};

		const workerCount = Math.min(CONTEXT_FILE_CARD_HYDRATION_CONCURRENCY, normalizedPaths.length);
		await Promise.all(Array.from({ length: workerCount }, () => hydrateNextCard()));
		return cards.filter(Boolean);
	}

	/** Collect file-system-backed metadata for an attachment that may be rendered in the editor. */
	private async resolveFileAttachmentDetails(
		fileUri: vscode.Uri | null,
		previewKind?: PromptContextFileKind,
		webview?: vscode.Webview,
	): Promise<{ exists: boolean; sizeBytes?: number; modifiedAt?: string; previewUri?: string }> {
		const directoryFlag = typeof vscode.FileType?.Directory === 'number'
			? vscode.FileType.Directory
			: 2;
		let exists = false;
		let sizeBytes: number | undefined;
		let modifiedAt: string | undefined;
		let previewUri: string | undefined;

		if (!fileUri) {
			return { exists, sizeBytes, modifiedAt, previewUri };
		}

		try {
			const stat = await vscode.workspace.fs.stat(fileUri);
			const fileType = typeof stat.type === 'number' ? stat.type : 0;
			exists = (fileType & directoryFlag) === 0;
			sizeBytes = typeof stat.size === 'number' ? stat.size : undefined;
			modifiedAt = typeof stat.mtime === 'number' && stat.mtime > 0
				? new Date(stat.mtime).toISOString()
				: undefined;
			if (exists && previewKind && webview && isContextFilePreviewSupported(previewKind)) {
				previewUri = webview.asWebviewUri(fileUri).toString();
			}
		} catch {
			exists = false;
		}

		return { exists, sizeBytes, modifiedAt, previewUri };
	}

	private getClipboardImageDirectory(promptId?: string): string {
		const normalizedPromptId = (promptId || '').trim();
		if (normalizedPromptId && normalizedPromptId !== '__new__') {
			return path.join(this.storageService.getPromptDirectoryPath(normalizedPromptId), 'context');
		}

		return path.join(this.storageService.getStorageDirectoryPath(), 'clipboard-context');
	}

	private async persistClipboardImages(promptId: string | undefined, images: ClipboardImagePayload[]): Promise<string[]> {
		const workspaceRoot = this.getWorkspaceRootPath();
		if (!workspaceRoot) {
			return [];
		}

		await this.storageService.ensureStorageDir();
		const targetDirectory = this.getClipboardImageDirectory(promptId);
		await vscode.workspace.fs.createDirectory(vscode.Uri.file(targetDirectory));

		const timestamp = new Date().toISOString().replace(/[^0-9]/g, '').slice(0, 14);
		const savedFiles: string[] = [];

		for (const [index, image] of (images || []).entries()) {
			const dataBase64 = String(image?.dataBase64 || '').trim();
			if (!dataBase64) {
				continue;
			}

			let bytes: Uint8Array;
			try {
				bytes = Buffer.from(dataBase64, 'base64');
			} catch {
				continue;
			}

			if (bytes.byteLength === 0) {
				continue;
			}

			const extension = getContextFileExtensionFromMimeType(image.mimeType);
			const suffix = Math.random().toString(36).slice(2, 8);
			const fileName = `clipboard-image-${timestamp}-${index + 1}-${suffix}.${extension}`;
			const filePath = path.join(targetDirectory, fileName);
			await vscode.workspace.fs.writeFile(vscode.Uri.file(filePath), bytes);
			savedFiles.push(this.toStoredContextFileReference(filePath));
		}

		return dedupeContextFileReferences(savedFiles);
	}

	/** Копирует файлы в папку context/ промпта с уникальными безопасными именами и возвращает ссылки контекста. */
	private async copyFilesIntoPromptContext(promptId: string, files: Array<{ path: string; name: string }>): Promise<string[]> {
		const contextDirectory = path.join(this.storageService.getPromptDirectoryPath(promptId), 'context');
		await mkdir(contextDirectory, { recursive: true });
		const taken = new Set((await readdir(contextDirectory)).map(name => name.toLowerCase()));
		const references: string[] = [];
		for (const file of files) {
			const storedName = buildQuickNoteStoredName(file.name, taken);
			taken.add(storedName.toLowerCase());
			const target = path.join(contextDirectory, storedName);
			try {
				await copyFile(file.path, target);
				references.push(this.toStoredContextFileReference(target));
			} catch (error) {
				appendPromptManagerLog(`[quick-notes] Не удалось скопировать «${file.name}» в контекст промпта: ${
					error instanceof Error ? error.message : String(error)}`);
			}
		}
		return dedupeContextFileReferences(references);
	}

	private buildGlobalContextMessage(): ExtensionToWebviewMessage {
		return {
			type: 'globalContext',
			context: this.stateService.getGlobalAgentContext(),
			canLoadRemote: this.canLoadRemoteGlobalContext(),
			autoLoadEnabled: this.isRemoteGlobalContextAutoLoadEnabled(),
			source: this.stateService.getGlobalAgentContextSource(),
		};
	}

	private broadcastGlobalContextState(exceptPanel?: vscode.WebviewPanel): void {
		const message = this.buildGlobalContextMessage();
		for (const panel of openPanels.values()) {
			if (panel === exceptPanel) {
				continue;
			}
			void panel.webview.postMessage(message);
		}
	}

	private async loadRemoteGlobalAgentContext(): Promise<string> {
		const remoteUrl = this.getRemoteGlobalContextUrl();
		if (!remoteUrl) {
			throw new Error('URL общей инструкции не настроен в параметрах расширения.');
		}

		return fetchRemoteText(remoteUrl, {
			timeoutMs: 10000,
		});
	}

	private async syncPersistedActivePromptState(prompt: Prompt, previousId?: string): Promise<void> {
		const nextPromptId = (prompt.id || '').trim();
		if (!nextPromptId) {
			return;
		}

		await this.stateService.saveLastPromptId(nextPromptId);

		const state = this.stateService.getSidebarState();
		const normalizedPreviousId = (previousId || '').trim() || null;
		const promptUuid = (prompt.promptUuid || '').trim() || null;
		const selectedPromptId = (state.selectedPromptId || '').trim() || null;
		const selectedPromptUuid = (state.selectedPromptUuid || '').trim() || null;

		// Во время перехода предыдущая форма ещё может сохраняться, пока новая ждёт своего UUID.
		if (selectedPromptId === '__new__' && (selectedPromptUuid ? selectedPromptUuid !== promptUuid : this.openPromptQueue)) {
			return;
		}
		const shouldSyncSidebarSelection = selectedPromptId === '__new__' || selectedPromptId === nextPromptId
			|| Boolean(normalizedPreviousId && selectedPromptId === normalizedPreviousId)
			|| Boolean(promptUuid && selectedPromptUuid === promptUuid);

		if (!shouldSyncSidebarSelection) {
			return;
		}

		if (state.selectedPromptId !== nextPromptId || state.selectedPromptUuid !== promptUuid) {
			void this.storageService.saveActiveTask(nextPromptId, promptUuid);
			await this.stateService.saveSidebarState({
				...state,
				selectedPromptId: nextPromptId,
				selectedPromptUuid: promptUuid,
			});
		}
	}

	/** Sync an authoritative persisted prompt back into panel caches and flags. */
	private applyPersistedPromptToPanelState(
		panelKey: string,
		currentPrompt: Prompt,
		persistedPrompt: Prompt,
		options: { clearDirty?: boolean } = {},
	): void {
		Object.assign(currentPrompt, persistedPrompt);
		this.setPanelPromptRef(panelKey, currentPrompt);
		this.panelBasePrompts.set(panelKey, JSON.parse(JSON.stringify(persistedPrompt)));

		if (options.clearDirty) {
			this.panelDirtyFlags.set(panelKey, false);
			this.setPanelPromptConfigFieldChangedAt(panelKey, null);
			this.panelLatestPromptSnapshots.set(panelKey, null);
			return;
		}

		if (!this.panelDirtyFlags.get(panelKey)) {
			this.panelLatestPromptSnapshots.set(panelKey, null);
		}
	}

	private async syncTrackedPromptFilesForPanel(panelKey: string, prompt: Prompt, previousId?: string): Promise<void> {
		this.ensureContentEditorBinding(panelKey, prompt);
		this.ensureReportEditorBinding(panelKey, prompt);
		await this.syncPersistedActivePromptState(prompt, previousId);
		await this.syncPromptPlanSnapshot(panelKey, prompt);
	}

	prepareForShutdown(): void {
		this.isShuttingDown = true;
		this.disposeGitOverlayReactiveSources();
		const promptId = (this.panelPromptRefs.get(SINGLE_EDITOR_PANEL_KEY)?.id || '').trim() || null;
		void this.stateService.saveStartupEditorRestoreState(Boolean(openPanels.get(SINGLE_EDITOR_PANEL_KEY)), promptId);
	}

	async handleExternalPromptConfigChanges(changes: ExternalPromptConfigChange[]): Promise<void> {
		if (this.isShuttingDown || changes.length === 0) {
			return;
		}

		const openPromptEntries = [...this.panelPromptRefs.entries()];
		// В другом окне папку могут переименовать, удалить или переместить в архив без изменения полей открытой формы.
		const directoryChanges = changes.filter(change => change.kind !== 'changed');
		for (const [panelKey, prompt] of openPromptEntries) {
			if (directoryChanges.some(change => change.id === prompt.id || change.config?.promptUuid === prompt.promptUuid)) {
				const panel = this.resolveOpenEditorPanel(panelKey);
				if (panel) void this.resolvePanelPostMessageCallback(panel)({ type: 'promptDashboardQuickCommandPreviewInvalidated' });
			}
		}
		const activeChanges = changes.filter((change): change is ExternalPromptConfigChange & { config: NonNullable<ExternalPromptConfigChange['config']> } => {
			return !change.archived && change.kind !== 'deleted' && Boolean(change.config);
		});
		if (activeChanges.length === 0) {
			return;
		}

		for (const change of activeChanges) {
			const matchingPanels = openPromptEntries.filter(([, prompt]) => (prompt.id || '').trim() === change.id);
			for (const [panelKey] of matchingPanels) {
				await this.applyExternalPromptConfigChange(panelKey, change);
			}
		}
	}

	private async applyExternalPromptConfigChange(
		panelKey: string,
		change: ExternalPromptConfigChange & { config: NonNullable<ExternalPromptConfigChange['config']> },
	): Promise<void> {
		const currentPrompt = this.panelPromptRefs.get(panelKey);
		const panel = this.resolveOpenEditorPanel(panelKey);
		if (!currentPrompt || !panel || (currentPrompt.id || '').trim() !== change.id) {
			return;
		}

		const read = Symbol();
		this.externalConfigReads.set(currentPrompt, read);
		const isCurrent = () => this.externalConfigReads.get(currentPrompt) === read
			&& this.panelPromptRefs.get(panelKey) === currentPrompt && currentPrompt.id === change.id
			&& this.resolveOpenEditorPanel(panelKey) === panel;
		const promptFromStorage = await this.storageService.getPrompt(change.id);
		if (!isCurrent() || !promptFromStorage || currentPrompt.promptUuid !== promptFromStorage.promptUuid) {
			return;
		}

		const isDirty = this.panelDirtyFlags.get(panelKey) || false;
		const latestSnapshot = this.panelLatestPromptSnapshots.get(panelKey);
		const currentSnapshot = latestSnapshot
			? JSON.parse(JSON.stringify(latestSnapshot)) as Prompt
			: JSON.parse(JSON.stringify(currentPrompt)) as Prompt;
		const base = this.panelBasePrompts.get(panelKey) || currentPrompt;
		const { mergedPrompt, hasChanges, appliedExternalFields, preservedLocalFields } = mergePromptExternalConfig(
			currentSnapshot,
			promptFromStorage,
			this.getPanelPromptConfigFieldChangedAt(panelKey),
			change.externalChangedAt,
			base,
		);

		// Событие config.json обновляет только конфигурацию. Текст и отчёт в форме имеют прежнюю базу сравнения.
		const configBase = applyPromptConfigSnapshotToPrompt(base, promptFromStorage);
		// До подтверждения страницы её следующий запрос по-прежнему сравнивается с показанными ей значениями.
		this.retainFormBaseline(currentPrompt, base, configBase);
		this.panelBasePrompts.set(panelKey, configBase);
		const pending = this.pendingEditorFolders.get(currentPrompt);
		if (pending?.saved.id === change.id && pending.saved.promptUuid === promptFromStorage.promptUuid) {
			pending.saved = applyPromptConfigSnapshotToPrompt(pending.saved, promptFromStorage);
		}
		if (!hasChanges) { return; }

		Object.assign(currentPrompt, mergedPrompt);
		this.setPanelPromptRef(panelKey, currentPrompt);
		if (isDirty) {
			this.panelLatestPromptSnapshots.set(panelKey, JSON.parse(JSON.stringify(mergedPrompt)));
			this.retainPanelPromptConfigFieldChangedAt(panelKey, preservedLocalFields);
		} else {
			this.panelLatestPromptSnapshots.set(panelKey, null);
			this.setPanelPromptConfigFieldChangedAt(panelKey, null);
		}

		this.updatePromptPanelTitle(panel, currentPrompt, {
			dirty: isDirty,
			isRu: vscode.env.language.startsWith('ru'),
		});
		void panel.webview.postMessage({
			type: 'prompt',
			prompt: mergedPrompt,
			reason: 'external-config',
			externalConfigChanges: appliedExternalFields.map(field => ({ field, before: currentSnapshot[field] })),
		} satisfies ExtensionToWebviewMessage);
		// Снимок и его база публикуются до ожидания. Последующие сообщения формы уже имеют приоритет.
		await this.syncTrackedPromptFilesForPanel(panelKey, currentPrompt);
		if (isCurrent()) { void this.syncAgentProgressForPanel(panelKey); }
	}

	private async runConfiguredHooks(
		hookIds: string[],
		payload: Record<string, unknown>,
		phase: 'beforeChat' | 'afterChat' | 'chatError' | 'afterChatCompleted'
	): Promise<void> {
		const selected = filterPromptHookIdsForPhase(
			(hookIds || []).map(h => h.trim()).filter(Boolean),
			phase,
		);
		if (selected.length === 0) {
			return;
		}

		const resolved = await this.workspaceService.resolveHookExecutables(selected);
		for (const hookId of selected) {
			const executable = resolved.get(hookId);
			if (!executable) {
				this.hooksOutput.appendLine(`[${phase}] hook "${hookId}" not found in .vscode/hooks or ~/.copilot/hooks`);
				continue;
			}

			const ext = path.extname(executable).toLowerCase();
			let command = executable;
			let args: string[] = [];

			if (ext === '.py') {
				command = 'python3';
				args = [executable];
			} else if (ext === '.sh' || ext === '.bash' || ext === '.zsh') {
				command = 'bash';
				args = [executable];
			} else if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
				command = 'node';
				args = [executable];
			}

			await this.executeHookProcess(command, args, payload, hookId, phase);
		}
	}

	private async executeHookProcess(
		command: string,
		args: string[],
		payload: Record<string, unknown>,
		hookId: string,
		phase: 'beforeChat' | 'afterChat' | 'chatError' | 'afterChatCompleted'
	): Promise<void> {
		const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
		const stdinPayload = JSON.stringify(payload, null, 2);

		await new Promise<void>((resolve) => {
			const child = spawn(command, args, {
				cwd: workspaceRoot,
				env: process.env,
				stdio: ['pipe', 'pipe', 'pipe'],
			});

			let stdout = '';
			let stderr = '';
			let settled = false;

			const finish = () => {
				if (settled) {
					return;
				}
				settled = true;
				clearTimeout(timeoutHandle);
				resolve();
			};

			const timeoutHandle = setTimeout(() => {
				this.hooksOutput.appendLine(`[${phase}] hook "${hookId}" timeout after 30s`);
				try {
					child.kill('SIGTERM');
				} catch {
					// best effort
				}
				finish();
			}, 30000);

			child.stdout.on('data', (chunk: Buffer) => {
				stdout += chunk.toString('utf-8');
			});

			child.stderr.on('data', (chunk: Buffer) => {
				stderr += chunk.toString('utf-8');
			});

			child.on('error', (error) => {
				this.hooksOutput.appendLine(`[${phase}] hook "${hookId}" spawn error: ${error.message}`);
				finish();
			});

			child.on('close', (code) => {
				if (stdout.trim()) {
					this.hooksOutput.appendLine(`[${phase}] hook "${hookId}" stdout:\n${stdout.trim()}`);
				}
				if (stderr.trim()) {
					this.hooksOutput.appendLine(`[${phase}] hook "${hookId}" stderr:\n${stderr.trim()}`);
				}
				if (code !== 0) {
					this.hooksOutput.appendLine(`[${phase}] hook "${hookId}" exited with code ${code ?? 'unknown'}`);
				}
				finish();
			});

			try {
				child.stdin.write(stdinPayload);
				child.stdin.end();
			} catch {
				finish();
			}
		});
	}

	private reportDebugPreview(value: unknown, maxLength: number = 120): string {
		const text = typeof value === 'string'
			? value
			: JSON.stringify(value ?? null);
		const normalized = String(text || '').replace(/\s+/g, ' ').trim();
		if (normalized.length <= maxLength) {
			return normalized;
		}
		return `${normalized.slice(0, maxLength - 1)}…`;
	}

	private shouldWriteReportDebugEvent(event: string): boolean {
		if (/(error|failed|exception)/i.test(event)) {
			return true;
		}

		if (/^(webview\.editor-dashboard\.|promptDashboard\.)/.test(event)) {
			return true;
		}

		// Замеры генерации проходят оба фильтра: coordinator и общий канал Prompt Manager.
		return event === 'gitOverlay.commitMessage.timing'
			|| event === 'webview.editor-layout.sectionHeights.measured'
			|| event === 'webview.editor-report.mainRichText.autoResize.heightChanged'
			|| event === 'webview.editor-report.mainRichText.autoResize.deferUnstableModeSwitchMeasurement'
			|| event === 'webview.editor-report.mainRichText.mode.switch.start'
			|| event === 'webview.editor-report.mainRichText.mode.switch.restoreAttempt'
			|| event === 'webview.editor-report.mainRichText.pageScroll.snapshot'
			|| event === 'webview.editor-report.mainRichText.pageScroll.restore'
			|| event === 'webview.editor-report.mainRichText.blur.defer'
			|| event === 'webview.editor-report.mainRichText.blur.cancelDeferred'
			|| event === 'webview.editor-report.mainRichText.blur.commitDeferred'
			|| event === 'webview.editor-report.mainRichText.text.syncFromSourceSurface';
	}

	private logReportDebug(event: string, payload?: Record<string, unknown>): void {
		if (!this.isDebugLoggingEnabled()) {
			return;
		}
		if (!this.shouldWriteReportDebugEvent(event)) {
			return;
		}
		const timestamp = new Date().toISOString();
		const serializedPayload = payload ? ` ${JSON.stringify(payload)}` : '';
		this.reportDebugOutput.appendLine(`[${timestamp}] [report-debug] ${event}${serializedPayload}`);
	}

	/** Возвращает неотрицательную длительность для debug-метрик Git Flow. */
	private resolveGitOverlayDurationMs(startedAtMs: number): number {
		return Math.max(0, Date.now() - startedAtMs);
	}

	/** Пишет Git Flow debug-метрику с общей схемой durationMs. */
	private logGitOverlayTiming(
		event: string,
		startedAtMs: number,
		payload?: Record<string, unknown>,
	): void {
		this.logReportDebug(event, {
			...(payload || {}),
			durationMs: this.resolveGitOverlayDurationMs(startedAtMs),
		});
	}

	private isDebugLoggingEnabled(): boolean {
		return vscode.workspace
			.getConfiguration('promptManager')
			.get<boolean>('debugLogging.enabled', false) === true;
	}

	private buildGitOverlayReviewDebugSummary(snapshot: GitOverlaySnapshot): Array<Record<string, unknown>> {
		return (snapshot.projects || [])
			.filter(project => Boolean(project.review.remote)
				|| Boolean(project.review.setupAction)
				|| Boolean(project.review.request)
				|| Boolean(project.review.unsupportedReason)
				|| Boolean(project.review.error))
			.map(project => ({
				project: project.project,
				branch: project.currentBranch || null,
				host: project.review.remote?.host || null,
				provider: project.review.remote?.provider || null,
				cliCommand: project.review.remote?.cliCommand || null,
				cliAvailable: project.review.remote?.cliAvailable ?? null,
				setupAction: project.review.setupAction || null,
				unsupportedReason: project.review.unsupportedReason || null,
				hasRequest: Boolean(project.review.request),
				requestState: project.review.request?.state || null,
				error: project.review.error
					? this.reportDebugPreview(project.review.error, 220)
					: null,
			}));
	}

	private extractAgentResponse(chatText: string): string {
		const text = (chatText || '').replace(/\r\n?/g, '\n').trim();
		if (!text) {
			return '';
		}

		type ChatSpeaker = 'assistant' | 'user' | 'other';
		const assistantInlinePatterns = [
			/^\s*(?:#{1,6}\s*)?(?:GitHub Copilot|Copilot)\s*:\s*(.+)$/i,
		];
		const userInlinePatterns = [
			/^\s*(?:#{1,6}\s*)?(?:You|User|Me)\s*:\s*(.+)$/i,
			/^\s*(?:#{1,6}\s*)?(?:Вы|Пользователь)\s*:\s*(.+)$/i,
		];
		const assistantMarkerPatterns = [
			/^\s*(?:#{1,6}\s*)?(?:GitHub Copilot|Copilot)\s*:??\s*$/i,
		];
		const userMarkerPatterns = [
			/^\s*(?:#{1,6}\s*)?(?:You|User|Me)\s*:??\s*$/i,
			/^\s*(?:#{1,6}\s*)?(?:Вы|Пользователь)\s*:??\s*$/i,
		];

		const sections: Array<{ speaker: ChatSpeaker; content: string }> = [];
		let currentSpeaker: ChatSpeaker = 'other';
		let currentLines: string[] = [];

		const flushSection = (): void => {
			const content = currentLines.join('\n').trim();
			if (!content) {
				currentLines = [];
				return;
			}
			sections.push({ speaker: currentSpeaker, content });
			currentLines = [];
		};

		for (const line of text.split('\n')) {
			const assistantInline = assistantInlinePatterns
				.map(pattern => line.match(pattern))
				.find(Boolean);
			if (assistantInline) {
				flushSection();
				currentSpeaker = 'assistant';
				currentLines = [assistantInline[1]];
				continue;
			}

			const userInline = userInlinePatterns
				.map(pattern => line.match(pattern))
				.find(Boolean);
			if (userInline) {
				flushSection();
				currentSpeaker = 'user';
				currentLines = [userInline[1]];
				continue;
			}

			if (assistantMarkerPatterns.some(pattern => pattern.test(line))) {
				flushSection();
				currentSpeaker = 'assistant';
				continue;
			}

			if (userMarkerPatterns.some(pattern => pattern.test(line))) {
				flushSection();
				currentSpeaker = 'user';
				continue;
			}

			currentLines.push(line);
		}

		flushSection();

		const latestAssistantSection = [...sections]
			.reverse()
			.find(section => section.speaker === 'assistant' && section.content.trim());
		if (latestAssistantSection) {
			return latestAssistantSection.content.trim();
		}

		return text;
	}

	private reportHtmlToText(reportHtml: string): string {
		const html = (reportHtml || '').trim();
		if (!html) {
			return '';
		}

		return html
			.replace(/<br\s*\/?>/gi, '\n')
			.replace(/<li\b[^>]*>/gi, '- ')
			.replace(/<\/(?:p|div|section|article|li|ul|ol|h[1-6]|blockquote|pre|tr|table)>/gi, '\n')
			.replace(/<[^>]+>/g, '')
			.replace(/&nbsp;/gi, ' ')
			.replace(/&amp;/gi, '&')
			.replace(/&lt;/gi, '<')
			.replace(/&gt;/gi, '>')
			.replace(/\n{3,}/g, '\n\n')
			.trim();
	}

	/**
	 * Convert Markdown text to HTML suitable for RichTextEditor.
	 * Uses markdown-it parser to preserve list nesting and chat-like structure.
	 */
	private markdownToHtml(md: string): string {
		const text = (md || '').trim();
		if (!text) {
			return '';
		}

		let html = this.markdownRenderer.render(text).trim();

		html = html.replace(
			/^<p>\s*(?:Оптимизация выбора инструмента\.\.\.|Optimizing tool selection\.\.\.|Choosing the best tool\.\.\.)\s*/i,
			'<p>'
		);
		html = html.replace(/^<p>\s*<\/p>\s*/i, '').trim();

		return html;
	}

	private async tryReadChatMarkdownFromClipboard(): Promise<{ markdown: string; html: string }> {
		const commands = await vscode.commands.getCommands(true);
		const copyCommands = [
			'workbench.action.chat.copyResponse',
			'workbench.action.chat.copyLast',
			'workbench.action.chat.copy',
			'workbench.action.chat.copyAll',
		].filter(cmd => commands.includes(cmd));

		if (copyCommands.length === 0) {
			return { markdown: '', html: '' };
		}

		const openChatCmds = ['workbench.action.chat.openAgent', 'workbench.action.chat.open'];
		for (const openCmd of openChatCmds) {
			try {
				await vscode.commands.executeCommand(openCmd);
				break;
			} catch {
				// try next open command
			}
		}

		const originalClipboard = await vscode.env.clipboard.readText();
		for (const copyCmd of copyCommands) {
			try {
				await vscode.commands.executeCommand(copyCmd);
				await new Promise(resolve => setTimeout(resolve, 150));
				const copied = (await vscode.env.clipboard.readText()).trim();
				if (copied) {
					await vscode.env.clipboard.writeText(originalClipboard);
					const agentMd = this.extractAgentResponse(copied);
					return {
						markdown: agentMd,
						html: this.markdownToHtml(agentMd),
					};
				}
			} catch {
				// try next copy command
			}
		}

		await vscode.env.clipboard.writeText(originalClipboard);
		return { markdown: '', html: '' };
	}

	private buildChatSessionResource(sessionId: string): vscode.Uri {
		const encoded = Buffer
			.from(sessionId, 'utf-8')
			.toString('base64')
			.replace(/=+$/g, '');
		return vscode.Uri.parse(`vscode-chat-session://local/${encoded}`);
	}

	private async openBoundChatSession(sessionId: string): Promise<boolean> {
		const trimmed = (sessionId || '').trim();
		if (!trimmed) {
			return false;
		}

		const sessionResource = this.buildChatSessionResource(trimmed);

		// Chat editors reopen by resource URI and do not reliably update panel view mementos.
		try {
			await vscode.commands.executeCommand('vscode.open', sessionResource);
			return true;
		} catch {
			return false;
		}
	}

	/** Использует общий контракт цели при чтении, наследовании и запуске. */
	private normalizeChatTarget(value: unknown): PromptChatTarget {
		return normalizeChatTarget(value);
	}

	private isExtensionAvailable(extensionId: string): boolean {
		try {
			return Boolean(vscode.extensions.getExtension(extensionId));
		} catch {
			return true;
		}
	}

	private async focusKiloCode(): Promise<void> {
		try {
			await vscode.commands.executeCommand('kilo-code.SidebarProvider.focus');
			return;
		} catch {
			// fall back to opening the tab command below
		}

		try {
			await vscode.commands.executeCommand('kilo-code.new.openInTab');
		} catch {
			// best-effort only
		}
	}

	/**
	 * Включает режим Agent для новых сессий чата через `chat.newSession.defaultMode`, если пользователь
	 * не задал эту настройку сам. В новом чате Codex режим Agent появляется позже Ask, поэтому выбрать его
	 * командой при открытии нельзя, а эту настройку VS Code применяет повторно при изменении списка режимов.
	 * Ошибка записи не прерывает запуск чата.
	 */
	private async ensureNewChatSessionDefaultAgentMode(): Promise<void> {
		try {
			const config = vscode.workspace.getConfiguration(NEW_CHAT_SESSION_DEFAULT_MODE_SECTION);
			if (!shouldSetNewSessionDefaultAgentMode(config.inspect<string>(NEW_CHAT_SESSION_DEFAULT_MODE_KEY))) {
				return;
			}
			// true — запись в пользовательские настройки, чтобы не менять файлы рабочей области.
			await config.update(NEW_CHAT_SESSION_DEFAULT_MODE_KEY, NEW_CHAT_SESSION_AGENT_MODE, true);
			this.hooksOutput.appendLine(
				`[chat-start] set ${NEW_CHAT_SESSION_DEFAULT_MODE_SECTION}.${NEW_CHAT_SESSION_DEFAULT_MODE_KEY}=`
				+ `${NEW_CHAT_SESSION_AGENT_MODE} so new Codex chats open in Agent mode`,
			);
		} catch (error) {
			this.hooksOutput.appendLine(
				`[chat-start] failed to set default Agent mode for new chats: `
				+ `${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	/** Готовит адресный Codex с Full Access до текста задачи; тесты: editorPanelManager.test.ts. */
	private async prepareCopilotCodexChat(prompt: Prompt): Promise<void> {
		if (vscode.workspace.isTrusted === false) {
			throw new Error('Для запуска Codex с Full Access требуется доверенная рабочая область VS Code.');
		}
		const session = await this.copilotCodexSessionService.prepare(
			this.buildChatSessionRenameTitle(prompt),
			// Readonly-проекты остаются контекстом рабочей области, как при обычном новом чате VS Code.
			[...this.workspaceService.getWorkspaceFolderPaths(true).values()],
		);
		// Штатный opener разрешает backend identity и открывает ровно созданную сессию в интерфейсе Copilot.
		await vscode.commands.executeCommand('vscode.open', vscode.Uri.parse(session.openLink));
		this.hooksOutput.appendLine('[chat-start] Codex session prepared with confirmed Full Access.');
	}

	/** Открывает панель Codex и сообщает, принял ли VS Code команду фокуса. */
	private async focusCodex(): Promise<boolean> {
		try {
			await vscode.commands.executeCommand('chatgpt.openSidebar');
			return true;
		} catch (error) {
			this.hooksOutput.appendLine(
				`[chat-start] Codex sidebar focus failed: ${error instanceof Error ? error.message : String(error)}`,
			);
			return false;
		}
	}

	/** Открывает выбранный внешний чат без передачи сообщения. */
	private async openExternalChatTarget(target: PromptChatTarget): Promise<boolean> {
		switch (target) {
			case 'kilo':
				if (!this.isExtensionAvailable('kilocode.kilo-code')) {
					return false;
				}
				await this.focusKiloCode();
				return true;
			case 'codex':
				if (!this.isExtensionAvailable('openai.chatgpt')) {
					return false;
				}
				return this.focusCodex();
			case 'copilot':
			default:
				return false;
		}
	}

	/** Проверяет расширение до сохранения попытки; тесты: editorPanelManager.test.ts. */
	private async ensureClaudeChatAvailable(command = 'claude-vscode.editor.open'): Promise<void> {
		const extension = vscode.extensions.getExtension('anthropic.claude-code');
		if (!extension) {
			throw new Error('Claude Code: установите расширение Anthropic.claude-code.');
		}
		if (!extension.isActive) {
			await extension.activate();
		}
		if (!(await vscode.commands.getCommands(true)).includes(command)) {
			if (command === 'claude-vscode.focus') throw new Error('Команда фокусировки Claude Code недоступна.');
			throw new Error('Claude Code: эта версия расширения не поддерживает открытие чата в боковой панели.');
		}
	}

	/** Передаёт текст или сессию в native sidebar; проверки: tests/editorPanelManager.test.ts. */
	private async openClaudeChatInSidebar(sessionId?: string, initialPrompt?: string): Promise<void> {
		const configuration = vscode.workspace.getConfiguration('claudeCode');
		if (configuration.get<string>('preferredLocation', 'panel') !== 'sidebar') {
			// Сохраняем уровень уже заданной настройки; workspace override не должен снова открыть вкладку.
			const updateGlobally = configuration.inspect<string>('preferredLocation')?.workspaceValue === undefined;
			await configuration.update('preferredLocation', 'sidebar', updateGlobally);
		}
		// Без шестого аргумента editor.open принудительно выбирает panel, даже при предпочтении sidebar.
		await vscode.commands.executeCommand(
			'claude-vscode.editor.open', sessionId, initialPrompt, undefined, undefined, undefined,
			{ programmatic: 'honor-preferred-location' },
		);
	}

	/** Не подменяет общее окружение при работе с отдельным профилем Claude. */
	private getClaudeChatService(): ClaudeChatSessionService {
		if (vscode.workspace.isTrusted === false) {
			throw new Error('Claude Code: привязка доступна только в доверенной рабочей области.');
		}
		if (!this.claudeChatService) {
			const settings = vscode.workspace.getConfiguration('claudeCode');
			if (settings.get<string>('claudeProcessWrapper', '').trim()) {
				throw new Error('Claude Code: привязка сессий через claudeProcessWrapper пока не поддерживается.');
			}
			const variables = settings.get<Array<{ name: string; value: string }>>('environmentVariables', []);
			/** Учитывает окружение CLI, не меняя настройки или process.env. */
			const environmentValue = (name: string): string | undefined => {
				return variables.find(variable => variable.name === name)?.value ?? process.env[name];
			};
			const configDir = environmentValue('CLAUDE_CONFIG_DIR') || path.join(os.homedir(), '.claude');
			if (!path.isAbsolute(configDir)) {
				throw new Error('Claude Code: для привязки требуется абсолютный CLAUDE_CONFIG_DIR.');
			}
			this.claudeChatService = new ClaudeChatSessionService({
				configDir,
				projectDirName: environmentValue('CLAUDE_CODE_PROJECT_DIR_NAME'),
			});
		}
		return this.claudeChatService;
	}

	/** Сохранённый config не разрешает доступ к Claude-сессиям проектов вне текущей рабочей области. */
	private async getClaudeWorkspacePaths(): Promise<Set<string>> {
		const roots = Array.from(this.workspaceService.getWorkspaceFolderPaths().values());
		return new Set(await Promise.all(roots.map(async root => {
			try { return await realpath(root); }
			catch { return path.resolve(root); }
		})));
	}

	/** Запоминает область до ручной отправки запроса Claude. См. editorPanelManager.test.ts. */
	private async dispatchClaudeChatTarget(
		prompt: Prompt,
		query: string,
		fileUris: vscode.Uri[],
		workspaceName: string,
	): Promise<ExternalChatDispatchResult> {
		const key = prompt.promptUuid || prompt.id;
		if (this.claudeChatLaunches.has(key)) {
			throw new Error('Claude Code: этот промпт уже открывается.');
		}
		this.claudeChatLaunches.add(key);
		try {
			await this.ensureClaudeChatAvailable();
			const service = this.getClaudeChatService();
			const launchTitle = formatPromptHeaderTitle(prompt, workspaceName);
			const pendingLaunch = {
				marker: createClaudeChatLaunchMarker(randomUUID()),
				workspaceName,
				projectPaths: [...await this.getClaudeWorkspacePaths()],
				startedAt: Date.now(),
			};
			if (pendingLaunch.projectPaths.length === 0) {
				throw new Error('Claude Code: откройте локальную рабочую область для привязки сессии.');
			}
			await this.enqueuePromptSaveOperation(prompt, async () => {
				const latest = await this.storageService.getPrompt(prompt.id);
				if (!latest || latest.promptUuid !== prompt.promptUuid || latest.chatTarget !== 'claude') {
					throw new Error('Claude Code: промпт изменился до открытия чата.');
				}
				const copilotAccountedMs = latest.claudeChat?.copilotAccountedMs
					?? (latest.chatSessionIds.length > 0
						? await this.stateService.getChatSessionsTotalElapsed(latest.chatSessionIds) : 0);
				latest.claudeChat = { ...latest.claudeChat, sessions: latest.claudeChat?.sessions || [],
					copilotAccountedMs, pendingLaunch };
				Object.assign(prompt, await this.storageService.savePrompt(latest));
				this.syncClaudePromptToPanels(prompt);
			});
			// Хук получает имя до первой отправки. Отказ не должен отменять открытие или резервный путь SDK.
			await service.prepareTitle(pendingLaunch, launchTitle).catch(error => this.reportClaudeTrackingError(error));
			await this.trackClaudePrompt(prompt);
			// JSON-строки передают пути с пробелами без предположения о поддержке Copilot #file:.
			const context = fileUris.length > 0
				? '\n\nContext files (read these exact paths):\n' + fileUris.map(uri => JSON.stringify(uri.fsPath)).join('\n')
				: '';
			const text = `${pendingLaunch.marker}\n\n${query}${context}`;
			await this.openClaudeChatInSidebar(undefined, text);
			// Внешний webview не подтверждает фокус composer: Enter может выполнить команду в терминале.
			// До согласования безопасного механизма флаг сохраняется, но клавиатурная отправка запрещена.
			void this.refreshClaudePrompt(prompt).catch(error => this.reportClaudeTrackingError(error));
			const isRu = vscode.env.language.startsWith('ru');
			return {
				dispatched: false,
				message: prompt.autoStartChatWithXdotool === true
					? (isRu ? 'Claude Code: автоотправка не выполнена, фокус поля нельзя подтвердить. Отправьте текст вручную.'
						: 'Claude Code: auto-send was not attempted because input focus cannot be verified. Send the prompt manually.')
					: (isRu ? 'Claude Code: текст подготовлен. Отправьте его в чате; затем сессия привяжется автоматически.'
						: 'Claude Code: the prompt is ready. Send it in the opened chat to bind the session automatically.'),
			};
		} finally {
			this.claudeChatLaunches.delete(key);
		}
	}

	/** Диагностика не включает текст разговора и не вызывает повторную отправку. */
	private reportClaudeTrackingError(error: unknown): void {
		this.hooksOutput.appendLine(`[claude-chat] ${error instanceof Error ? error.message : 'Session tracking failed'}`);
	}

	/** Обновляет также persisted baseline, чтобы последующий status-only save не откатил привязку и время. */
	private syncClaudePromptToPanels(prompt: Prompt): void {
		for (const [panelKey, displayed] of this.panelPromptRefs) {
			if (displayed.id === prompt.id && displayed.promptUuid === prompt.promptUuid) {
				Object.assign(displayed, prompt);
				this.panelBasePrompts.set(panelKey, JSON.parse(JSON.stringify(prompt)));
				void this.resolveOpenEditorPanel(panelKey)?.webview.postMessage({ type: 'prompt', prompt, reason: 'sync' });
			}
		}
	}

	/** Восстанавливает событийное наблюдение после открытия или перезапуска редактора. */
	private async trackClaudePrompt(prompt: Prompt): Promise<void> {
		const key = prompt.promptUuid || prompt.id;
		if (this.isShuttingDown || prompt.chatTarget !== 'claude' || !prompt.claudeChat || prompt.archived) {
			this.claudeChatTracking.get(key)?.dispose();
			this.claudeChatTracking.delete(key);
			return;
		}
		if (this.claudeChatTracking.has(key)) {
			return;
		}
		const service = this.getClaudeChatService();
		const allowed = await this.getClaudeWorkspacePaths();
		const projectPaths = [...new Set([
			...(prompt.claudeChat.pendingLaunch?.projectPaths || []),
			...prompt.claudeChat.sessions.map(session => session.projectPath),
		])].filter(projectPath => allowed.has(path.resolve(projectPath)));
		if (projectPaths.length === 0 || this.claudeChatService !== service || this.isShuttingDown
			|| this.claudeChatTracking.has(key)) {
			return;
		}
		this.claudeChatTracking.set(key, service.watch(projectPaths, error => {
			if (error) {
				this.reportClaudeTrackingError(error);
				return;
			}
			void this.refreshClaudePrompt(prompt).catch(reason => this.reportClaudeTrackingError(reason));
		}));
	}

	/** Восстанавливает незавершённые привязки и событийное обновление времени после reload VS Code. */
	public async restoreClaudeChatTracking(): Promise<void> {
		for (const config of await this.storageService.listPrompts()) {
			if (this.isShuttingDown) {
				break;
			}
			if (config.chatTarget !== 'claude' || !config.claudeChat || config.archived || config.status === 'closed') {
				continue;
			}
			try {
				const prompt = await this.storageService.getPrompt(config.id);
				if (prompt) {
					await this.trackClaudePrompt(prompt);
					await this.refreshClaudePrompt(prompt);
				}
			} catch (error) {
				this.reportClaudeTrackingError(error);
			}
		}
	}

	/** Сверяет время и подпись каждой привязки с её исходной областью. См. editorPanelManager.test.ts. */
	private refreshClaudePrompt(
		identity: Pick<Prompt, 'id' | 'promptUuid'>,
		titleChanged = false,
	): Promise<{ totalMs: number; sessionsCount: number; completionOk: boolean }> {
		const { id, promptUuid } = identity;
		const key = promptUuid || id;
		const running = this.claudeChatRefreshes.get(key);
		if (running) {
			// Событие наблюдателя не отменяет одновременную правку той же папки.
			const pending = this.claudeChatRefreshAgain.get(key) ?? new Map<string, boolean>();
			pending.set(id, titleChanged || pending.get(id) === true);
			this.claudeChatRefreshAgain.set(key, pending);
			return running;
		}
		const operation = (async () => {
			const initial = await this.getStoredPromptByIdentity(identity.id, identity.promptUuid);
			const unchanged = { totalMs: initial?.timeSpentImplementing || 0, sessionsCount: 0, completionOk: false };
			if (!initial || initial.chatTarget !== 'claude' || this.isShuttingDown || initial.archived) {
				this.claudeChatTracking.get(key)?.dispose();
				this.claudeChatTracking.delete(key);
				return unchanged;
			}
			const observedState = normalizeClaudeChatState(initial.claudeChat);
			if (!observedState) {
				return unchanged;
			}
			const service = this.getClaudeChatService();
			const allowed = await this.getClaudeWorkspacePaths();
			const pending = observedState.pendingLaunch;
			const pendingIsAllowed = pending?.projectPaths.every(projectPath => allowed.has(path.resolve(projectPath)));
			// Сохраняем область и при отказе SDK. Следующая сверка повторит переименование без отправки задачи.
			const match = pending && pendingIsAllowed ? await service.findSession(pending) : undefined;
			const found = match && pending?.workspaceName !== undefined
				? { ...match, workspaceName: pending.workspaceName } : match;
			if (found) {
				observedState.sessions = [found, ...observedState.sessions.filter(session => session.sessionId !== found.sessionId)];
			}
			// Диск и SDK работают вне save queue: набор текста и обычное сохранение не ждут worker.
			const snapshots = new Map<string, ClaudeChatSessionSnapshot>();
			for (const session of observedState.sessions) {
				if (!allowed.has(path.resolve(session.projectPath))) { continue; }
				const snapshot = await service.readSession(session).catch(error => {
					this.reportClaudeTrackingError(error);
					return undefined;
				});
				// Ошибка форматирования или переименования не мешает учёту времени этого и остальных чатов.
				if (snapshot) { snapshots.set(session.sessionId, snapshot); }
				try {
					// У прежних привязок нет сведений об области. До явной правки сохраняем существующую подпись.
					const currentTitle = snapshot ? snapshot.customTitle : await service.readSessionTitle(session);
					if (session.workspaceName === undefined && currentTitle && !titleChanged) continue;
					const title = session.workspaceName === undefined
						? this.buildShortPromptTitle(initial)
						: formatPromptHeaderTitle(initial, session.workspaceName);
					const previous = this.claudeChatRenamedTitles.get(session.sessionId);
					if (currentTitle === title) {
						if (previous?.title !== title) this.claudeChatRenamedTitles.set(session.sessionId, { title, restored: false });
						continue;
					}
					// После удачного именования не затираем ручное название и не создаём цикл записей из наблюдателя.
					const restore = previous?.title === title && !previous.restored && !!session.workspaceName
						&& currentTitle === this.buildShortPromptTitle(initial);
					if (title && (previous?.title !== title || restore)) {
						await service.renameSession(session, title);
						this.claudeChatRenamedTitles.set(session.sessionId, { title, restored: restore });
					}
				} catch (error) { this.reportClaudeTrackingError(error); }
			}
			let completedPrompt: Prompt | undefined;
			let completedSessionId = '';
			const result = await this.enqueuePromptSaveOperation(identity, async () => {
				const prompt = await this.getStoredPromptByIdentity(identity.id, identity.promptUuid);
				if (!prompt || prompt.chatTarget !== 'claude' || prompt.archived || this.isShuttingDown
					|| this.claudeChatService !== service) { return unchanged; }
				const state = normalizeClaudeChatState(prompt.claudeChat);
				if (!state) { return unchanged; }
				const before = JSON.stringify(state);
				if (found && state.pendingLaunch?.marker === observedState.pendingLaunch?.marker) {
					state.sessions = [found, ...state.sessions.filter(session => session.sessionId !== found.sessionId)];
					delete state.pendingLaunch;
				}
				let changed = false;
				const newest = state.sessions.filter(session => snapshots.has(session.sessionId)).sort((left, right) =>
					(snapshots.get(right.sessionId)?.lastRequestStarted || 0) - (snapshots.get(left.sessionId)?.lastRequestStarted || 0))[0];
				const allFinished = !state.pendingLaunch && state.sessions.length > 0
					&& state.sessions.every(session => snapshots.get(session.sessionId)?.completed);
				for (const session of state.sessions) {
					const snapshot = snapshots.get(session.sessionId);
					if (!snapshot) { continue; }
					if (prompt.status !== 'closed') {
						const delta = Math.max(0, snapshot.totalElapsedMs - session.accountedMs);
						prompt.timeSpentImplementing += delta;
						session.accountedMs = Math.max(session.accountedMs, snapshot.totalElapsedMs);
						changed ||= delta > 0;
					}
					if (allFinished && newest === session && snapshot.lastRequestEnded
						&& snapshot.lastRequestEnded > (session.completionHandledAt || 0)
						&& prompt.status === 'in-progress'
						&& shouldAutoCompletePromptFromChatRequest(prompt, snapshot.lastRequestStarted)) {
						session.completionHandledAt = snapshot.lastRequestEnded;
						prompt.status = this.resolveTerminalStatusFromHooks(prompt.hooks || [], 'afterChatCompleted') || 'completed';
						completedPrompt = prompt;
						completedSessionId = session.sessionId;
						changed = true;
					}
				}
				prompt.claudeChat = state;
				if (changed || before !== JSON.stringify(state)) {
					await this.storageService.savePrompt(prompt);
					this.syncClaudePromptToPanels(prompt);
					this._onDidSave.fire(prompt.id);
				}
				return { totalMs: prompt.timeSpentImplementing || 0, sessionsCount: state.sessions.length,
					completionOk: Boolean(completedPrompt) };
			});
			if (completedPrompt) {
				await this.runConfiguredHooks(completedPrompt.hooks || [], {
					event: 'afterChatCompleted', promptId: completedPrompt.id, promptUuid: completedPrompt.promptUuid,
					chatSessionId: completedSessionId, status: completedPrompt.status, chatTarget: 'claude',
					timeSpentImplementing: completedPrompt.timeSpentImplementing,
				}, 'afterChatCompleted');
			}
			return result;
		})();
		this.claudeChatRefreshes.set(key, operation);
		void operation.finally(() => {
			this.claudeChatRefreshes.delete(key);
			// Снимаем одну папку за раз. Остальные дождутся её завершения без параллельных записей одного UUID.
			const pending = this.claudeChatRefreshAgain.get(key);
			const next = pending?.entries().next().value;
			if (!pending || !next || this.isShuttingDown || !this.claudeChatService) {
				this.claudeChatRefreshAgain.delete(key);
				return;
			}
			const [nextId, pendingTitleChange] = next;
			pending.delete(nextId);
			if (!pending.size) this.claudeChatRefreshAgain.delete(key);
			void this.refreshClaudePrompt({ id: nextId, promptUuid }, pendingTitleChange)
				.catch(error => this.reportClaudeTrackingError(error));
		}).catch(() => undefined);
		return operation;
	}

	/** Не позволяет неизвестному session ID незаметно открыть новый разговор вместо привязанного. */
	private async openBoundClaudeChat(
		prompt: Prompt,
		postMessage: (message: ExtensionToWebviewMessage) => void,
		currentPrompt: Prompt,
	): Promise<void> {
		await this.ensureClaudeChatAvailable();
		await this.refreshClaudePrompt(prompt);
		const latest = await this.storageService.getPrompt(prompt.id);
		const session = latest?.claudeChat?.sessions[0];
		const allowed = await this.getClaudeWorkspacePaths();
		if (latest?.chatTarget !== 'claude' || !session || !allowed.has(path.resolve(session.projectPath))
			|| !(await this.getClaudeChatService().hasSession(session))) {
			throw new Error('Claude Code: привязанная сессия ещё не создана или недоступна. Отправьте текст в Claude.');
		}
		await this.openClaudeChatInSidebar(session.sessionId);
		if (latest.status !== 'in-progress') {
			latest.status = 'in-progress';
			markPromptChatAutoCompleteAfter(latest);
			await this.storageService.savePrompt(latest, { historyReason: 'status-change' });
			this.syncClaudePromptToPanels(latest);
			if (currentPrompt.id === latest.id && currentPrompt.promptUuid === latest.promptUuid) {
				Object.assign(currentPrompt, latest);
				postMessage({ type: 'prompt', prompt: latest, reason: 'sync' });
			}
			this._onDidSave.fire(latest.id);
		}
		await this.trackClaudePrompt(latest);
		postMessage({ type: 'chatOpened', promptId: latest.id });
	}

	/** Команда Codex получает заголовок боковой панели, Kilo сохраняет имя промпта. См. editorPanelManager.test.ts. */
	private buildExternalChatPayload(
		prompt: Prompt,
		query: string,
		fileUris: vscode.Uri[],
		title = prompt.title,
	): Record<string, unknown> {
		return {
			text: query,
			query,
			files: fileUris.map(uri => uri.fsPath),
			fileUris: fileUris.map(uri => uri.toString()),
			mode: prompt.chatMode || 'agent',
			model: prompt.model || undefined,
			source: 'prompt-manager',
			promptId: prompt.id,
			promptUuid: prompt.promptUuid,
			title,
			taskNumber: prompt.taskNumber,
		};
	}

	private buildExternalClipboardMessage(
		target: PromptChatTarget,
		query: string,
		fileUris: vscode.Uri[],
	): string {
		const filePaths = fileUris
			.map(uri => (uri.fsPath || '').trim())
			.filter(Boolean);
		if (target !== 'kilo' || filePaths.length === 0) {
			return query;
		}

		return [
			query.trimEnd(),
			'',
			'---',
			'',
			'## Kilo Code file mentions',
			'',
			...filePaths.map(filePath => `@${filePath}`),
		].join('\n');
	}

	private createTemporaryKiloContextUri(): vscode.Uri {
		const fileName = `prompt-manager-kilo-context-${Date.now()}-${Math.random().toString(36).slice(2)}.md`;
		return vscode.Uri.file(path.join(os.tmpdir(), fileName));
	}

	private async insertKiloPromptWithAddToContext(text: string, commands: string[]): Promise<boolean> {
		if (!commands.includes('kilo-code.new.addToContext')) {
			return false;
		}

		let document: vscode.TextDocument | undefined;
		let temporaryUri: vscode.Uri | undefined;
		try {
			temporaryUri = this.createTemporaryKiloContextUri();
			await vscode.workspace.fs.writeFile(temporaryUri, Buffer.from(text, 'utf8'));
			document = await vscode.workspace.openTextDocument(temporaryUri);
			const editor = await vscode.window.showTextDocument(document, {
				preview: true,
				preserveFocus: false,
				viewColumn: vscode.ViewColumn.Beside,
			});

			const lastLine = Math.max(0, document.lineCount - 1);
			const lastCharacter = document.lineAt(lastLine).text.length;
			const selection = new vscode.Selection(
				new vscode.Position(0, 0),
				new vscode.Position(lastLine, lastCharacter),
			);
			editor.selection = selection;
			editor.selections = [selection];

			await vscode.commands.executeCommand('kilo-code.new.addToContext');
			return true;
		} catch (error) {
			this.hooksOutput.appendLine(`[chat-start] Kilo addToContext fallback failed: ${error instanceof Error ? error.message : String(error)}`);
			return false;
		} finally {
			if (document) {
				await this.closeTemporaryKiloContextDocument(document);
			}
			if (temporaryUri) {
				await this.deleteTemporaryKiloContextFile(temporaryUri);
			}
		}
	}

	private async deleteTemporaryKiloContextFile(uri: vscode.Uri): Promise<void> {
		try {
			await vscode.workspace.fs.delete(uri, { useTrash: false });
		} catch (error) {
			this.hooksOutput.appendLine(`[chat-start] Kilo temporary context file delete failed: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	private async closeTemporaryKiloContextDocument(document: vscode.TextDocument): Promise<void> {
		const documentUri = document.uri.toString();
		try {
			const tabsToClose: vscode.Tab[] = [];
			for (const group of vscode.window.tabGroups.all) {
				for (const tab of group.tabs) {
					const tabUri = (tab.input as { uri?: vscode.Uri } | undefined)?.uri;
					if (tabUri?.toString() === documentUri) {
						tabsToClose.push(tab);
					}
				}
			}

			if (tabsToClose.length > 0) {
				await vscode.window.tabGroups.close(tabsToClose, true);
				return;
			}
		} catch (error) {
			this.hooksOutput.appendLine(`[chat-start] Kilo temporary context tab close failed: ${error instanceof Error ? error.message : String(error)}`);
		}

		if (vscode.window.activeTextEditor?.document?.uri.toString() !== documentUri) {
			return;
		}

		try {
			await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
			return;
		} catch {
			// Fall back to the generic close command below.
		}

		try {
			await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
		} catch (error) {
			this.hooksOutput.appendLine(`[chat-start] Kilo temporary context editor close failed: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	private resolveXdotoolCommand(): string {
		const candidates = ['/usr/bin/xdotool', '/bin/xdotool', '/usr/local/bin/xdotool'];
		for (const candidate of candidates) {
			if (existsSync(candidate)) {
				return candidate;
			}
		}

		return 'xdotool';
	}

	/** Клавиши X11 доступны только локальному desktop; тесты: editorPanelManager.test.ts. */
	private isXdotoolPlatformSupported(): boolean {
		return process.platform === 'linux' && vscode.env.uiKind !== vscode.UIKind.Web && !vscode.env.remoteName;
	}

	/** Проверяет, принадлежит ли PID окна процессу VS Code или совместимой сборке. */
	private isVisualStudioCodeWindowProcess(pid: string): boolean {
		if (!/^\d+$/.test(pid)) {
			return false;
		}

		try {
			const processName = readFileSync(`/proc/${pid}/comm`, 'utf8').trim();
			return /^(?:code|code-insiders|code-oss|codium|vscodium)$/i.test(processName);
		} catch {
			return false;
		}
	}

	private async runXdotoolCommand(args: string[], targetLabel: string): Promise<XdotoolSubmitResult> {
		const isPlatformSupported = this.isXdotoolPlatformSupported();
		if (!isPlatformSupported || !process.env.DISPLAY) {
			const reason = !isPlatformSupported
				? 'requires a local Linux desktop window; browser and remote windows are not supported'
				: 'requires DISPLAY; xdotool does not work in a pure Wayland session';
			this.hooksOutput.appendLine(`[chat-start] ${targetLabel} xdotool skipped: ${reason}.`);
			return { ok: false, reason };
		}

		return new Promise<XdotoolSubmitResult>((resolve) => {
			let settled = false;
			let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
			let stderr = '';
			let stdout = '';
			const command = this.resolveXdotoolCommand();
			const child = spawn(command, args, {
				env: process.env,
				stdio: ['ignore', 'pipe', 'pipe'],
			});

			const finish = (result: XdotoolSubmitResult) => {
				if (settled) {
					return;
				}
				settled = true;
				if (timeoutHandle) {
					clearTimeout(timeoutHandle);
				}
				resolve(result);
			};

			child.stdout?.on('data', chunk => {
				stdout += String(chunk);
			});
			child.stderr?.on('data', chunk => {
				stderr += String(chunk);
			});

			timeoutHandle = setTimeout(() => {
				try {
					child.kill('SIGTERM');
				} catch {
					// best effort
				}
				const reason = 'xdotool timed out';
				this.hooksOutput.appendLine(`[chat-start] ${targetLabel} xdotool failed: ${reason}.`);
				finish({ ok: false, reason });
			}, 1500);

			child.once('error', (error) => {
				const reason = error.message || 'failed to start xdotool';
				this.hooksOutput.appendLine(`[chat-start] ${targetLabel} xdotool failed: ${reason}`);
				finish({ ok: false, reason });
			});
			child.once('exit', (code, signal) => {
				const ok = code === 0;
				if (!ok) {
					const output = [stderr.trim(), stdout.trim()].filter(Boolean).join(' | ');
					const reason = output || `xdotool exited with code=${code ?? '-'} signal=${signal ?? '-'}`;
					this.hooksOutput.appendLine(`[chat-start] ${targetLabel} xdotool failed: ${reason}`);
					finish({ ok: false, reason });
					return;
				}

				finish({ ok: true, stdout });
			});
		});
	}

	private async runXdotoolKeys(keys: string[], targetLabel: string): Promise<XdotoolSubmitResult> {
		return this.runXdotoolCommand(['key', '--clearmodifiers', ...keys], targetLabel);
	}

	private async runXdotoolEnter(): Promise<XdotoolSubmitResult> {
		return this.runXdotoolKeys(['Return'], 'Kilo');
	}

	private async focusKiloChatInput(commands: string[]): Promise<void> {
		await this.focusKiloCode();
		if (commands.includes('kilo-code.new.focusChatInput')) {
			try {
				await vscode.commands.executeCommand('kilo-code.new.focusChatInput');
			} catch {
				// best-effort only
			}
		}
	}

	private async maybeSubmitKiloPromptWithXdotool(
		prompt: Pick<Prompt, 'autoStartChatWithXdotool'>,
		commands: string[],
	): Promise<XdotoolSubmitResult> {
		if (!this.isPromptXdotoolAutoStartEnabled(prompt)) {
			return { ok: false, reason: 'xdotool auto-send is disabled' };
		}
		// На удалённом хосте ожидание локального фокуса и Enter заведомо не относятся к клиенту.
		if (!this.isXdotoolPlatformSupported()) {
			return { ok: false, reason: 'xdotool requires a local Linux desktop window' };
		}

		await this.focusKiloChatInput(commands);
		await new Promise(resolve => setTimeout(resolve, 600));
		return this.runXdotoolEnter();
	}

	/** Выбирает клавишу отправки с учетом настройки composer Codex. */
	private resolveCodexSubmitKey(text: string): string {
		const enterBehavior = vscode.workspace
			.getConfiguration('chatgpt')
			.get<string>('composerEnterBehavior', 'enter');
		return enterBehavior === 'cmdAlways'
			|| (enterBehavior === 'cmdIfMultiline' && /\r?\n/.test(text))
			? 'ctrl+Return'
			: 'Return';
	}

	private parseXdotoolWindowGeometry(output: string): XdotoolWindowGeometry | null {
		const values = new Map<string, number>();
		for (const line of output.split(/\r?\n/)) {
			const match = /^([A-Z]+)=(-?\d+)$/.exec(line.trim());
			if (match) {
				values.set(match[1], Number(match[2]));
			}
		}

		const x = values.get('X');
		const y = values.get('Y');
		const width = values.get('WIDTH');
		const height = values.get('HEIGHT');
		if (
			!Number.isFinite(x)
			|| !Number.isFinite(y)
			|| !Number.isFinite(width)
			|| !Number.isFinite(height)
			|| (width || 0) <= 0
			|| (height || 0) <= 0
		) {
			return null;
		}

		return { x: x as number, y: y as number, width: width as number, height: height as number };
	}

	private isCodexSecondarySidebarLikely(): boolean {
		const match = /^(\d+)\.(\d+)/.exec(vscode.version || '');
		if (!match) {
			return true;
		}

		const major = Number(match[1]);
		const minor = Number(match[2]);
		return major > 1 || (major === 1 && minor >= 106);
	}

	private getCodexComposerClickPoint(geometry: XdotoolWindowGeometry): { x: number; y: number } {
		const xOffset = this.isCodexSecondarySidebarLikely()
			? Math.max(120, geometry.width - 220)
			: Math.min(Math.max(120, Math.round(geometry.width * 0.18)), Math.max(120, geometry.width - 120));
		const yOffset = Math.max(120, geometry.height - 120);
		return {
			x: Math.round(geometry.x + xOffset),
			y: Math.round(geometry.y + yOffset),
		};
	}

	/** Проверяет окно перед отправкой клавиш через X11, включая случай служебного окна XWayland без PID. */
	private async getCodexXdotoolWindow(): Promise<XdotoolSubmitResult> {
		const activeWindowResult = await this.runXdotoolCommand(['getactivewindow'], 'Codex active window');
		const activeWindowId = (activeWindowResult.stdout || '').trim();
		if (!activeWindowResult.ok || !/^\d+$/.test(activeWindowId)) {
			return {
				ok: false,
				reason: activeWindowResult.reason || 'unable to identify the active VS Code window',
			};
		}

		const windowPidResult = await this.runXdotoolCommand(
			['getwindowpid', activeWindowId],
			'Codex window process',
		);
		const windowPid = (windowPidResult.stdout || '').trim();
		if (!windowPidResult.ok || !this.isVisualStudioCodeWindowProcess(windowPid)) {
			return {
				ok: false,
				reason: windowPidResult.reason || 'the active window is not VS Code',
			};
		}
		return { ok: true, stdout: activeWindowId };
	}

	/** Фокусирует composer Codex только после подтвержденного открытия его панели. */
	private async focusCodexComposerWithXdotool(signal?: AbortSignal): Promise<XdotoolSubmitResult> {
		signal?.throwIfAborted();
		if (!await this.focusCodex()) {
			return { ok: false, reason: 'Codex sidebar focus command failed' };
		}
		await new Promise(resolve => setTimeout(resolve, 600));
		signal?.throwIfAborted();

		const activeWindow = await this.getCodexXdotoolWindow();
		if (!activeWindow.ok) {
			return activeWindow;
		}
		const activeWindowId = activeWindow.stdout!;

		const geometryResult = await this.runXdotoolCommand(
			['getwindowgeometry', '--shell', activeWindowId],
			'Codex composer geometry',
		);
		if (!geometryResult.ok) {
			return geometryResult;
		}

		const geometry = this.parseXdotoolWindowGeometry(geometryResult.stdout || '');
		if (!geometry) {
			const reason = 'unable to read active VS Code window geometry';
			this.hooksOutput.appendLine(`[chat-start] Codex composer xdotool focus failed: ${reason}.`);
			return { ok: false, reason };
		}

		const point = this.getCodexComposerClickPoint(geometry);
		signal?.throwIfAborted();
		const clicked = await this.runXdotoolCommand(
			['mousemove', String(point.x), String(point.y), 'click', '1'],
			'Codex composer focus',
		);
		return clicked.ok
			? { ok: true, stdout: activeWindowId }
			: clicked;
	}

	/** Вставляет текст в composer Codex и отправляет его только при включенном автостарте. */
	private async prepareCodexPromptWithXdotool(
		prompt: Pick<Prompt, 'autoStartChatWithXdotool'>,
		text: string,
		signal?: AbortSignal,
	): Promise<XdotoolSubmitResult> {
		// Не трогаем локальную панель сервера при запуске из браузера или другого удалённого клиента.
		if (!this.isXdotoolPlatformSupported()) {
			return { ok: false, stage: 'focus', reason: 'xdotool requires a local Linux desktop window' };
		}
		const focused = await this.focusCodexComposerWithXdotool(signal);
		if (!focused.ok) {
			return { ...focused, stage: 'focus' };
		}

		await new Promise(resolve => setTimeout(resolve, 250));
		const pasted = await this.pasteCodexClipboardText(text,
			() => this.runXdotoolKeys(['ctrl+v'], 'Codex paste'),
			async () => {
				const activeWindow = await this.runXdotoolCommand(['getactivewindow'], 'Codex paste target');
				return activeWindow.ok && activeWindow.stdout?.trim() === focused.stdout
					? { ok: true }
					: { ok: false, reason: activeWindow.reason || 'the active window changed before paste' };
			},
			signal,
		);
		if (!pasted.ok) {
			return pasted;
		}
		if (!this.isPromptXdotoolAutoStartEnabled(prompt)) {
			return { ...pasted, stage: 'paste' };
		}

		await new Promise(resolve => setTimeout(resolve, 500));
		signal?.throwIfAborted();
		const submitted = await this.runXdotoolKeys([this.resolveCodexSubmitKey(text)], 'Codex');
		return { ...submitted, stage: 'submit' };
	}

	/** Пауза после каждой команды нужна: webview читает clipboard асинхронно, уже после возврата команды. */
	private async pasteCodexClipboardText(
		text: string,
		paste: () => Promise<XdotoolSubmitResult>,
		checkTarget: () => Promise<XdotoolSubmitResult>,
		signal?: AbortSignal,
	): Promise<XdotoolSubmitResult> {
		const chunks = splitCodexPasteText(text);
		let lastClipboardText: string | undefined;
		let pasteAttempted = false;
		try {
			for (const chunk of chunks) {
				signal?.throwIfAborted();
				if (lastClipboardText !== undefined && await vscode.env.clipboard.readText() !== lastClipboardText) {
					throw new Error('clipboard changed during Codex paste');
				}
				signal?.throwIfAborted();
				await vscode.env.clipboard.writeText(chunk);
				lastClipboardText = chunk;
				signal?.throwIfAborted();
				const target = await checkTarget();
				signal?.throwIfAborted();
				if (!target.ok) {
					return { ...target, stage: pasteAttempted ? 'paste' : 'focus', ...(pasteAttempted ? { partialPaste: true } : {}) };
				}
				pasteAttempted = true;
				let result: XdotoolSubmitResult;
				try {
					result = await paste();
				} finally {
					// Не заменяем буфер следующим фрагментом или полным текстом до обработки paste.
					await new Promise(resolve => setTimeout(resolve, 250));
				}
				if (!result.ok) {
					return { ...result, stage: 'paste', partialPaste: true };
				}
			}
			this.hooksOutput.appendLine(`[chat-start] Codex clipboard paste dispatched: ${text.length} characters in ${chunks.length} part(s).`);
			return { ok: true, stage: 'paste' };
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			this.hooksOutput.appendLine(`[chat-start] Codex clipboard paste failed: ${reason}`);
			return { ok: false, stage: 'paste', reason, ...(pasteAttempted ? { partialPaste: true } : {}) };
		} finally {
			// Возвращаем полный запрос для ручной вставки, но сохраняем новое содержимое буфера пользователя.
			try {
				if (!signal?.aborted && lastClipboardText !== undefined && lastClipboardText !== text
					&& await vscode.env.clipboard.readText() === lastClipboardText && !signal?.aborted) {
					await vscode.env.clipboard.writeText(text);
				}
			} catch (error) {
				this.hooksOutput.appendLine(`[chat-start] Codex clipboard restore failed: ${String(error)}`);
			}
		}
	}

	/**
	 * Записывает текст в буфер обмена и ждёт подтверждения не дольше заданного срока.
	 * Возвращает false при отказе или истечении срока; запоздавшая запись не отменяется.
	 * Тесты: editorPanelManager.test.ts.
	 */
	private writeClipboardTextWithTimeout(text: string, timeoutMs: number): Promise<boolean> {
		return new Promise<boolean>(resolve => {
			const timer = setTimeout(() => resolve(false), timeoutMs);
			timer.unref?.();
			Promise.resolve(vscode.env.clipboard.writeText(text)).then(
				() => {
					clearTimeout(timer);
					resolve(true);
				},
				error => {
					clearTimeout(timer);
					this.hooksOutput.appendLine(
						`[clipboard] Write failed: ${error instanceof Error ? error.message : String(error)}`,
					);
					resolve(false);
				},
			);
		});
	}

	/**
	 * Записывает полный текст запроса в файл папки промпта для прикрепления к чату Codex.
	 * Возвращает undefined, когда прикрепить файл нельзя или запись не удалась. Тесты: editorPanelManager.test.ts.
	 */
	private async writeCodexRequestFile(
		prompt: Pick<Prompt, 'id' | 'taskNumber'>,
		text: string,
		commands: string[],
		workspaceName: string,
	): Promise<vscode.Uri | undefined> {
		const promptId = (prompt.id || '').trim();
		// У несохранённого промпта нет собственной папки, а без команды Codex файл прикрепить нельзя.
		if (!promptId || promptId === '__new__' || !commands.includes('chatgpt.addFileToThread')) {
			return undefined;
		}

		try {
			const fileUri = vscode.Uri.file(
				path.join(this.storageService.getPromptDirectoryPath(promptId), CODEX_REQUEST_FILE_NAME),
			);
			await vscode.workspace.fs.writeFile(
				fileUri,
				Buffer.from(buildCodexRequestFileContent(text, vscode.env.language, {
					workspaceName, taskNumber: prompt.taskNumber,
				}), 'utf8'),
			);
			return fileUri;
		} catch (error) {
			this.hooksOutput.appendLine(
				`[chat-start] Codex request file failed: ${error instanceof Error ? error.message : String(error)}`,
			);
			return undefined;
		}
	}

	/**
	 * Прикрепляет файлы к чату Codex публичной командой в заданном порядке; повторный файл Codex не дублирует.
	 * Отказ файла запроса прекращает проход и возвращает false, файлы контекста прикрепляются по возможности.
	 * Выполнение команды не подтверждает показ файла в панели. Тесты: editorPanelManager.test.ts.
	 */
	private async attachCodexChatFiles(requestFileUri: vscode.Uri | undefined, contextFileUris: vscode.Uri[]): Promise<boolean> {
		if (requestFileUri) {
			try {
				await vscode.commands.executeCommand('chatgpt.addFileToThread', requestFileUri);
			} catch (error) {
				this.hooksOutput.appendLine(
					`[chat-start] Codex request file failed: ${error instanceof Error ? error.message : String(error)}`,
				);
				return false;
			}
		}
		for (const fileUri of contextFileUris) {
			try {
				await vscode.commands.executeCommand('chatgpt.addFileToThread', fileUri);
			} catch {
				// Файлы контекста необязательны: отказ одного не отменяет запуск.
			}
		}
		return Boolean(requestFileUri);
	}

	/** Вставляет текст в desktop webview; Web не поддерживает execCommand('paste'). Тесты: editorPanelManager.test.ts. */
	private async prepareCodexPrompt(
		prompt: Pick<Prompt, 'autoStartChatWithXdotool'>,
		text: string,
		commands: string[],
		allowXdotoolFallback = true,
		signal?: AbortSignal,
	): Promise<XdotoolSubmitResult> {
		// Команда VS Code возвращает успех до исполнения paste в iframe; в браузере это ложное подтверждение.
		if (vscode.env.uiKind === vscode.UIKind.Web) {
			return {
				ok: false,
				stage: 'paste',
				reason: 'браузер не поддерживает программную вставку в поле OpenAI Codex',
			};
		}
		const viewFocusCommand = this.isCodexSecondarySidebarLikely()
			? 'chatgpt.sidebarSecondaryView.focus'
			: 'chatgpt.sidebarView.focus';
		if (!commands.includes('editor.action.clipboardPasteAction') || !commands.includes(viewFocusCommand)) {
			return allowXdotoolFallback
				? this.prepareCodexPromptWithXdotool(prompt, text, signal)
				: { ok: false, stage: 'focus', reason: 'команда фокуса поля Codex недоступна' };
		}

		try {
			// Фокусируем конкретную webview: openSidebar в Codex перехватывает собственные ошибки фокуса.
			signal?.throwIfAborted();
			await vscode.commands.executeCommand(viewFocusCommand);
			await new Promise(resolve => setTimeout(resolve, 250));
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			this.hooksOutput.appendLine(`[chat-start] Codex native focus failed: ${reason}`);
			return { ok: false, stage: 'focus', reason };
		}
		const pasted = await this.pasteCodexClipboardText(text,
			async () => {
				await vscode.commands.executeCommand('editor.action.clipboardPasteAction');
				return { ok: true };
			},
			async () => vscode.window.state.focused
				? { ok: true }
				: { ok: false, reason: 'the VS Code window lost focus before paste' },
			signal,
		);
		// Не повторяем неудачную вставку через Xdotool: webview могла уже получить часть текста.
		if (!pasted.ok) {
			return pasted;
		}

		if (!this.isPromptXdotoolAutoStartEnabled(prompt)) {
			return { ok: true, stage: 'paste' };
		}

		// Xdotool нужен только для отправки. Его недоступность не мешает подготовить текст.
		const targetWindow = await this.getCodexXdotoolWindow();
		if (!targetWindow.ok) {
			return { ...targetWindow, stage: 'submit' };
		}
		await new Promise(resolve => setTimeout(resolve, 500));
		const activeWindow = await this.runXdotoolCommand(['getactivewindow'], 'Codex submit target');
		if (!vscode.window.state.focused || !activeWindow.ok || activeWindow.stdout?.trim() !== targetWindow.stdout) {
			return { ok: false, stage: 'submit', reason: activeWindow.reason || 'the active window changed before submit' };
		}
		const submitted = await this.runXdotoolKeys([this.resolveCodexSubmitKey(text)], 'Codex');
		return { ...submitted, stage: 'submit' };
	}

	/** Подтверждает вставку по изменению доступной модели. Скрытое от Extension Host поле допускает только подтверждение передачи. */
	private async insertDashboardNativeChatDraft(
		text: string, signal: AbortSignal,
	): Promise<'inserted' | 'dispatched' | 'unconfirmed'> {
		const versions = new Map(vscode.workspace.textDocuments.filter(isDashboardNativeChatInput)
			.map(document => [document.uri.toString(), document.version]));
		const query = text.replace(/\r\n?/g, '\n');
		let observedInput = versions.size > 0;
		/** Модель может впервые появиться уже после вызова команды, в том числе через Tunnel. */
		const matches = (document: vscode.TextDocument) => {
			if (!isDashboardNativeChatInput(document)) return false;
			observedInput = true;
			return document.version !== versions.get(document.uri.toString()) && document.getText().replace(/\r\n?/g, '\n') === query;
		};
		let settle!: (observed: boolean) => void;
		const changed = new Promise<boolean>(resolve => { settle = resolve; });
		const subscription = vscode.workspace.onDidChangeTextDocument(({ document }) => {
			if (matches(document)) settle(true);
		});
		/** Снимает наблюдение даже тогда, когда promise команды VS Code завис. */
		const cancel = () => {
			subscription.dispose();
			settle(false);
		};
		signal.addEventListener('abort', cancel, { once: true });
		try {
			signal.throwIfAborted();
			await vscode.commands.executeCommand('workbench.action.chat.open', { query: text, isPartialQuery: true });
			signal.throwIfAborted();
			if (vscode.workspace.textDocuments.some(matches)
				|| await this.withTimeout(changed, CHAT_INPUT_CONFIRMATION_TIMEOUT_MS, false)
				|| vscode.workspace.textDocuments.some(matches)) return 'inserted';
			signal.throwIfAborted();
			return observedInput ? 'unconfirmed' : 'dispatched';
		} finally {
			signal.removeEventListener('abort', cancel);
			if (!signal.aborted) cancel();
		}
	}

	/** Фокусирует поле существующего разговора Claude. Проверки маршрутов и отказов — editorPanelManager.test.ts. */
	private async insertDashboardClaudeDraft(text: string, signal: AbortSignal): Promise<'dispatched' | undefined> {
		if (vscode.env.uiKind === vscode.UIKind.Web) return undefined;
		const groups = vscode.window.tabGroups;
		const origin = groups.activeTabGroup.activeTab;
		await this.ensureClaudeChatAvailable('claude-vscode.focus');
		signal.throwIfAborted();
		const snapshot = await readVisibleDashboardChatViews();
		const claudeTabs = groups.all.flatMap(group => group.tabs.filter(tab => {
			const input = tab.input as { viewType?: string } | undefined;
			return input?.viewType === 'claudeVSCodePanel' || input?.viewType === 'mainThreadWebview-claudeVSCodePanel';
		}));
		const visibleTabs = claudeTabs.filter(tab => tab.group.activeTab === tab);
		const sidebar = snapshot?.claudeSidebar;
		if (sidebar && snapshot.part !== 'main') return undefined;
		// focus рассылается всем видимым чатам Claude и может открыть чат с нуля при отсутствии адресата.
		if (visibleTabs.length + Number(Boolean(sidebar)) > 1) return undefined;
		const tab = visibleTabs[0] ?? (!sidebar && claudeTabs.length === 1 ? claudeTabs[0] : undefined);
		if (!sidebar && !tab) return undefined;
		if (tab && groups.all.length > 1 && getDashboardLayoutGroupCount(await vscode.commands.executeCommand('vscode.getEditorLayout'))
			!== groups.all.length && (!visibleTabs.length || await this.resolveCurrentDashboardQuickCommandTarget() !== 'claude')) return undefined;
		signal.throwIfAborted();
		if (!vscode.window.state.focused || groups.activeTabGroup.activeTab !== origin) return undefined;
		if (sidebar) {
			await vscode.commands.executeCommand(`${sidebar}.focus`);
		} else if (tab && !visibleTabs.length) {
			// Эта команда умеет раскрыть существующую вкладку и не создаёт разговор, если вкладка уже закрыта.
			await vscode.commands.executeCommand('claude-vscode.focusLastMessage');
			// reveal() возвращает управление раньше обновления tabGroups, особенно через Remote.
			const deadline = performance.now() + CHAT_INPUT_CONFIRMATION_TIMEOUT_MS;
			while (groups.activeTabGroup.activeTab === origin && vscode.window.state.focused
				&& !signal.aborted && performance.now() < deadline) {
				await new Promise(resolve => setTimeout(resolve, 50));
			}
			if (groups.activeTabGroup.activeTab !== tab) return undefined;
		}
		signal.throwIfAborted();
		const selection = vscode.window.activeTextEditor?.selection;
		if (!vscode.window.state.focused || (selection && !selection.isEmpty) || (tab && tab.group.activeTab !== tab)) return undefined;
		await vscode.commands.executeCommand('claude-vscode.focus');
		// Claude обрабатывает фокус внутри webview на следующем кадре, уже после завершения команды.
		await new Promise(resolve => setTimeout(resolve, 250));
		signal.throwIfAborted();
		const expectedTab = tab ?? origin;
		if (!vscode.window.state.focused || groups.activeTabGroup.activeTab !== expectedTab) return undefined;
		await vscode.env.clipboard.writeText(text);
		signal.throwIfAborted();
		if (sidebar) {
			const current = await readVisibleDashboardChatViews();
			if (current?.part !== 'main' || current.claudeSidebar !== sidebar) return undefined;
		}
		signal.throwIfAborted();
		if (!vscode.window.state.focused || groups.activeTabGroup.activeTab !== expectedTab) return undefined;
		await vscode.commands.executeCommand('editor.action.clipboardPasteAction');
		// Дожидаемся обработки paste до разблокировки следующей команды, которая может заменить буфер.
		await new Promise(resolve => setTimeout(resolve, 250));
		return 'dispatched';
	}

	/** Вставляет черновик без отправки и проверяет актуальность после асинхронной подготовки провайдера. */
	private async insertDashboardQuickCommand(
		target: Exclude<DashboardQuickCommandTarget, 'current'>,
		promptUuid: string,
		text: string,
		signal: AbortSignal,
	): Promise<'inserted' | 'dispatched' | 'unconfirmed' | undefined> {
		signal.throwIfAborted();
		switch (target) {
			case 'copilot':
				return this.insertDashboardNativeChatDraft(text, signal);
			case 'claude':
				return this.insertDashboardClaudeDraft(text, signal);
			case 'codex': {
				const draftOnly = { autoStartChatWithXdotool: false };
				// На локальном X11 сначала фокусируем поле, так как команда панели может выбрать её заголовок.
				if (this.isXdotoolPlatformSupported() && process.env.DISPLAY && vscode.window.state.focused) {
					const result = await this.prepareCodexPromptWithXdotool(draftOnly, text, signal);
					if (result.ok || result.partialPaste) return result.ok ? 'dispatched' : undefined;
				}
				signal.throwIfAborted();
				const commands = await vscode.commands.getCommands(true);
				signal.throwIfAborted();
				return (await this.prepareCodexPrompt(draftOnly, text, commands, false, signal)).ok ? 'dispatched' : undefined;
			}
			case 'opencode-cli':
				return this.openCodeCliService?.insertIntoOpenChat(promptUuid, text) ? 'dispatched' : undefined;
		}
	}

	/** Объединяет видимые области чата. Переход фокуса в виджет сохраняет видимость соседней панели. */
	private async resolveCurrentDashboardQuickCommandTarget(): Promise<DashboardChatAgent | undefined> {
		const tabs = vscode.window.tabGroups;
		const groups = tabs.all;
		const activeGroup = tabs.activeTabGroup;
		const activeColumn = activeGroup.viewColumn;
		const activeTab = activeGroup.activeTab;
		const [snapshot, windowGroupCount] = await Promise.all([
			readVisibleDashboardChatViews(),
			groups.length <= 1 ? 1 : Promise.resolve(vscode.commands.executeCommand('vscode.getEditorLayout'))
				.then(getDashboardLayoutGroupCount, () => 0),
		]);
		const currentGroups = tabs.all;
		if (!vscode.window.state.focused || activeGroup !== tabs.activeTabGroup || activeTab !== activeGroup.activeTab
			|| activeGroup.viewColumn !== activeColumn || groups.length !== currentGroups.length
			|| groups.some((group, index) => group !== currentGroups[index])
			|| !windowGroupCount || windowGroupCount > groups.length) return undefined;
		const singleWindow = windowGroupCount === groups.length;
		const firstColumn = getDashboardWindowFirstColumn(groups, activeColumn, windowGroupCount, snapshot);
		if (firstColumn === undefined) return undefined;
		const targets = snapshot?.views ?? new Set<DashboardChatAgent>();
		if (singleWindow && isDashboardNativeChatInput(vscode.window.activeTextEditor?.document)) targets.add('copilot');
		// VS Code публикует конструктор вкладки встроенного чата не во всех версиях API.
		const chatTab = (vscode as typeof vscode & { TabInputChat?: new () => object }).TabInputChat;
		for (const group of groups) {
			if (!singleWindow && (group.viewColumn < firstColumn || group.viewColumn >= firstColumn + windowGroupCount)) continue;
			// activeTab выбран в своей группе, даже если фокус ушёл в виджет в соседней группе.
			const input = group.activeTab?.input as { viewType?: unknown } | undefined;
			if (chatTab && input instanceof chatTab) targets.add('copilot');
			if (vscode.env.uiKind !== vscode.UIKind.Desktop || typeof input?.viewType !== 'string') continue;
			switch (input.viewType.replace(/^mainThreadWebview-/, '')) {
				case 'chatgpt.panelView':
				case 'chatgpt.conversationEditor':
					targets.add('codex');
					break;
				case 'claudeVSCodePanel':
					targets.add('claude');
					break;
			}
		}
		if (snapshot || targets.size > 0) return targets.size === 1 ? [...targets][0] : undefined;

		// Последний терминал может быть скрыт. При таком конфликте предлагаем ручную вставку.
		return !getOpenCodeTerminalPromptUuid(vscode.window.activeTerminal)
			&& vscode.workspace.textDocuments.some(isDashboardNativeChatInput) ? 'copilot' : undefined;
	}

	/** Возвращает текст или ошибку для исходного промпта. Предпросмотр показывает результат внутри редактора. */
	private resolveDashboardQuickCommandText(
		message: { promptId: string; promptUuid: string; text: string },
		prompt: Prompt,
	): QuickCommandTemplateResult {
		if (message.promptUuid !== prompt.promptUuid || message.promptId !== prompt.id) {
			return { error: 'Открыт другой промпт. Повторите действие в нужном промпте.' };
		}
		const root = this.getWorkspaceRootPath();
		return expandQuickCommandText(message.text, key => {
			switch (key) {
				case 'workspacePath': return root;
				case 'workspaceRelativePath': {
					if (!root) return undefined;
					const relative = path.relative(os.homedir(), root);
					// У разных дисков Windows нет общего основания для относительного пути.
					return path.isAbsolute(relative) ? undefined : relative || '.';
				}
				case 'workspaceName': return vscode.workspace.name || vscode.workspace.workspaceFolders?.[0]?.name || path.basename(root);
				case 'taskNumber': return prompt.taskNumber;
				case 'promptTitle': return prompt.title;
				case 'promptDirectory': return this.storageService.getSavedPromptDirectoryPath(prompt.id, prompt.promptUuid, prompt.archived);
			}
		});
	}

	/** При вставке и копировании ошибка показывается уведомлением VS Code. */
	private getDashboardQuickCommandText(
		message: Extract<WebviewToExtensionMessage, { type: 'promptDashboardQuickCommandCopy' | 'promptDashboardQuickCommandInsert' }>,
		prompt: Prompt,
	): string | undefined {
		const result = this.resolveDashboardQuickCommandText(message, prompt);
		if ('text' in result) return result.text;
		void vscode.window.showWarningMessage(result.error);
		return undefined;
	}

	/** Определяет доступный адресат. При сомнении сохраняет текст и возвращает причину отказа. */
	private async prepareDashboardQuickCommand(
		target: DashboardQuickCommandTarget,
		promptUuid: string,
		text: string,
		signal: AbortSignal,
		sourcePanel?: vscode.WebviewPanel,
	): Promise<string | undefined> {
		let destination: Exclude<DashboardQuickCommandTarget, 'current'> | undefined;
		if (target === 'current') {
			const sourceIsActive = () => vscode.window.state.focused && sourcePanel?.active !== false;
			if (sourceIsActive()) destination = await this.resolveCurrentDashboardQuickCommandTarget();
			if (!sourceIsActive()) {
				return 'Редактор с быстрой командой потерял фокус. Повторите вставку из нужного окна.';
			}
		} else {
			destination = target;
		}
		signal.throwIfAborted();
		const result = destination
			? await this.insertDashboardQuickCommand(destination, promptUuid, text, signal).catch(() => undefined)
			: undefined;
		signal.throwIfAborted();
		if (result === 'inserted' || result === 'dispatched') return;

		// Запрос буфера отправляем до смены фокуса, чтобы сохранить возможность ручной вставки в Web.
		const copying = this.writeClipboardTextWithTimeout(text, CHAT_CLIPBOARD_TIMEOUT_MS);
		if (destination === 'codex') {
			await this.focusCodex();
			signal.throwIfAborted();
		}
		let reason = 'Не удалось вставить команду.';
		let instruction = 'Вставьте её в поле чата через Ctrl+V.';
		if (!destination) {
			reason = 'Не удалось определить текущий чат.';
			instruction = 'Выберите агента или вставьте команду вручную.';
		} else if (result === 'unconfirmed') {
			reason = 'VS Code не подтвердил вставку.';
			instruction = 'Проверьте поле чата и при необходимости вставьте команду через Ctrl+V.';
		} else if (destination === 'claude') {
			instruction = 'Вставьте её в поле нужного разговора Claude Code через Ctrl+V (на macOS — ⌘V).';
		} else if (destination === 'opencode-cli') {
			instruction = this.openCodeCliService?.open(promptUuid)
				? 'Вставьте её в терминал через Ctrl+Shift+V.'
				: 'Откройте терминал OpenCode CLI и вставьте её через Ctrl+Shift+V.';
		}
		return await copying ? `${reason} Команда скопирована. ${instruction}`
			: `${reason} Не удалось скопировать команду в буфер обмена.`;
	}

	/** Ограничивает вставку и сообщает один исход. Поздняя подготовка после таймаута больше не вставляет черновик. */
	private async runDashboardQuickCommand(
		target: DashboardQuickCommandTarget, promptUuid: string, text: string, timeoutMs = DASHBOARD_QUICK_COMMAND_TIMEOUT_MS,
		sourcePanel?: vscode.WebviewPanel,
	): Promise<void> {
		const controller = new AbortController();
		try {
			const error = await this.withTimeout(
				this.prepareDashboardQuickCommand(target, promptUuid, text, controller.signal, sourcePanel),
				timeoutMs, 'Истекло время ожидания вставки. Проверьте поле чата. Команду можно скопировать в виджете.',
			);
			if (error) void vscode.window.showErrorMessage(error);
		} finally {
			controller.abort();
		}
	}

	private async dispatchKiloChatTarget(
		prompt: Prompt,
		query: string,
		fileUris: vscode.Uri[],
		commands: string[],
	): Promise<ExternalChatDispatchResult> {
		if (!this.isExtensionAvailable('kilocode.kilo-code')) {
			throw new Error('Kilo Code не установлен или недоступен в текущем окне VS Code.');
		}

		const bridgeCommand = 'kilo-code.new.startTask';
		if (!commands.includes(bridgeCommand)) {
			const fallbackText = this.buildExternalClipboardMessage('kilo', query, fileUris);
			const insertedWithAddToContext = await this.insertKiloPromptWithAddToContext(fallbackText, commands);
			if (!insertedWithAddToContext) {
				await this.focusKiloCode();
			}
			if (insertedWithAddToContext) {
				await this.focusKiloChatInput(commands);
			}
			if (insertedWithAddToContext) {
				// Текст уже передан командой Kilo: clipboard RPC через туннель не нужен для запуска.
				const submittedWithXdotool = await this.maybeSubmitKiloPromptWithXdotool(prompt, commands);
				if (submittedWithXdotool.ok) {
					return {
						dispatched: true,
						message: 'Kilo Code открыт. Текст задачи вставлен через Add to Context и отправлен через xdotool.',
					};
				}

				return {
					dispatched: false,
					message: this.isPromptXdotoolAutoStartEnabled(prompt)
						? `Kilo Code открыт. Текст задачи вставлен через Add to Context, но xdotool не смог отправить Enter (${submittedWithXdotool.reason || 'unknown error'}). Нажмите Enter в поле чата Kilo Code вручную.`
						: 'Kilo Code открыт. Текст задачи вставлен через Add to Context. Нажмите Enter в поле чата Kilo Code для отправки.',
				};
			}

			await vscode.env.clipboard.writeText(fallbackText);
			return {
				dispatched: false,
				message: 'Kilo Code открыт. Автоматическая отправка недоступна в текущей версии Kilo Code, поэтому текст задачи скопирован в буфер обмена. Вставьте его в поле чата Kilo Code и отправьте вручную.',
			};
		}

		await vscode.commands.executeCommand(
			bridgeCommand,
			this.buildExternalChatPayload(prompt, query, fileUris),
		);
		return { dispatched: true };
	}

	/** Запускает переименование только через установленный CLI на том же хосте. См. editorPanelManager.test.ts. */
	private getCodexChatTitles(): CodexChatTitleService | undefined {
		if (this.codexChatTitles) return this.codexChatTitles;
		if (vscode.workspace.isTrusted !== true) return undefined;
		const executable = findCodexExecutable();
		if (!path.isAbsolute(executable)) return undefined;
		return this.codexChatTitles = new CodexChatTitleService(resolveCodexHome(), executable,
			message => this.hooksOutput.appendLine(`[codex-title] ${message}`));
	}

	/** Передаёт в Codex текст и заголовок из одного снимка запуска. См. editorPanelManager.test.ts. */
	private async dispatchCodexChatTarget(
		prompt: Prompt,
		query: string,
		fileUris: vscode.Uri[],
		commands: string[],
		workspaceName: string,
	): Promise<ExternalChatDispatchResult> {
		if (!this.isExtensionAvailable('openai.chatgpt')) {
			throw new Error('OpenAI Codex extension не установлен или недоступен в текущем окне VS Code.');
		}

		const bridgeCommand = commands.includes('chatgpt.startThread')
			? 'chatgpt.startThread'
			: commands.includes('chatgpt.sendMessage')
				? 'chatgpt.sendMessage'
				: '';
		if (!bridgeCommand) {
			const fallbackText = this.buildExternalClipboardMessage('codex', query, fileUris);
			const isWebClient = vscode.env.uiKind === vscode.UIKind.Web;
			// Браузер без фокуса окна не завершает запись в буфер: Web начинает её до смены фокуса и ждёт ограниченное время,
			// а результат учитывает только в итоговом сообщении. Desktop ждёт запись, потому что вставляет текст из буфера.
			const clipboardWrite: Thenable<boolean> = isWebClient
				? this.writeClipboardTextWithTimeout(fallbackText, CHAT_CLIPBOARD_TIMEOUT_MS)
				: vscode.env.clipboard.writeText(fallbackText).then(() => true);
			if (!isWebClient) {
				await clipboardWrite;
			}
			/** Сообщает о копировании только после подтверждённой записи в буфер обмена. */
			const describeClipboard = async (copiedText: string): Promise<string> => await clipboardWrite
				? copiedText
				: 'Браузер не подтвердил запись текста задачи в буфер обмена: скопируйте его из Prompt Manager вручную.';
			if (!await this.focusCodex()) {
				return {
					dispatched: false,
					message: `Не удалось открыть OpenAI Codex. ${await describeClipboard('Текст задачи скопирован в буфер обмена для ручной вставки.')}`,
				};
			}
			if (!commands.includes('chatgpt.newChat')) {
				return {
					dispatched: false,
					message: `Текущая версия OpenAI Codex не поддерживает открытие нового чата. ${await describeClipboard('Текст задачи скопирован в буфер обмена.')}`,
				};
			}
			try {
				await vscode.commands.executeCommand('chatgpt.newChat');
			} catch (error) {
				this.hooksOutput.appendLine(
					`[chat-start] Codex new chat failed: ${error instanceof Error ? error.message : String(error)}`,
				);
				return {
					dispatched: false,
					message: `Не удалось создать новый чат OpenAI Codex. ${await describeClipboard('Текст задачи скопирован в буфер обмена.')}`,
				};
			}

			// Codex применяет «Новый чат» асинхронно и сбрасывает поле вместе с файлами, добавленными раньше.
			// Web ждёт только перед прикреплением файлов: вставка в webview там не выполняется.
			if (!isWebClient || commands.includes('chatgpt.addFileToThread')) {
				await new Promise(resolve => setTimeout(resolve, 600));
			}

			// В браузерном клиенте вставка в поле Codex недоступна: полный текст передаётся файлом запроса.
			// Файл запроса прикрепляется первым, чтобы стоять перед файлами контекста.
			const requestFileUri = isWebClient
				? await this.writeCodexRequestFile(prompt, fallbackText, commands, workspaceName)
				: undefined;
			let requestFileAttached = false;
			if (commands.includes('chatgpt.addFileToThread')) {
				requestFileAttached = await this.attachCodexChatFiles(requestFileUri, fileUris);
				// Пока панель Codex загружается, Codex применяет отложенный «Новый чат» после файлов и сбрасывает их.
				// Признака готовности панели нет, поэтому первый запуск в сеансе повторяет прикрепление в течение срока загрузки.
				if (requestFileAttached && !this.codexWebPanelLoaded) {
					const loadDeadline = Date.now() + this.codexWebPanelLoadWindowMs;
					while (Date.now() < loadDeadline) {
						await new Promise(resolve => setTimeout(resolve, this.codexWebAttachRetryIntervalMs));
						await this.attachCodexChatFiles(requestFileUri, fileUris);
					}
					this.codexWebPanelLoaded = true;
				}
			}
			if (requestFileAttached) {
				// Команда Codex не подтверждает показ файла и не отправляет сообщение: план сохраняется.
				return {
					dispatched: false,
					requestFile: requestFileUri?.fsPath,
					message: `OpenAI Codex открыт. К новому чату прикреплён файл ${CODEX_REQUEST_FILE_NAME} с полным текстом задачи. `
						+ 'Проверьте, что файл показан над полем сообщения, и нажмите «Отправить».'
						+ (await clipboardWrite ? ' Текст задачи также скопирован в буфер обмена.' : ''),
				};
			}
			const prepared = await this.prepareCodexPrompt(prompt, fallbackText, commands);
			if (prepared.ok && this.isPromptXdotoolAutoStartEnabled(prompt)) {
				return {
					dispatched: false,
					message: 'OpenAI Codex открыт. Команды вставки и отправки выполнены, но расширение Codex не подтверждает прием запроса. План сохранен.',
				};
			}
			if (prepared.ok) {
				return {
					dispatched: false,
					message: 'OpenAI Codex открыт. Текст задачи вставлен в поле сообщения. Отправьте его вручную.',
				};
			}

			return {
				dispatched: false,
				message: prepared.partialPaste
					? `OpenAI Codex открыт. Вставка прервана (${prepared.reason || 'unknown error'}); в поле могла остаться часть текста. Полный запрос можно заново скопировать из Prompt Manager и заменить им содержимое поля.`
					: prepared.stage === 'submit'
					? `OpenAI Codex открыт. Текст задачи вставлен, но xdotool не смог отправить его (${prepared.reason || 'unknown error'}). Отправьте задачу вручную.`
					: await clipboardWrite
					? `OpenAI Codex открыт. Текст задачи скопирован в буфер обмена, но не удалось вставить его автоматически (${prepared.reason || 'unknown error'}). Вставьте его вручную.`
					: `OpenAI Codex открыт, но не удалось вставить текст задачи автоматически (${prepared.reason || 'unknown error'}). ${await describeClipboard('')}`,
			};
		}

		await vscode.commands.executeCommand(
			bridgeCommand,
			this.buildExternalChatPayload(prompt, query, fileUris, formatPromptHeaderTitle(prompt, workspaceName)),
		);
		return { dispatched: true };
	}

	/** Передаёт интеграции текст и имя области из одного снимка запуска. См. editorPanelManager.test.ts. */
	private async dispatchExternalChatTarget(
		chatTarget: PromptChatTarget,
		prompt: Prompt,
		query: string,
		fileUris: vscode.Uri[],
		commands: string[],
		workspaceName: string,
	): Promise<ExternalChatDispatchResult> {
		if (chatTarget === 'opencode-cli') {
			return this.dispatchOpenCodeCliChatTarget(prompt, query, fileUris);
		}
		if (chatTarget === 'kilo') {
			return this.dispatchKiloChatTarget(prompt, query, fileUris, commands);
		}

		if (chatTarget === 'codex') {
			return this.dispatchCodexChatTarget(prompt, query, fileUris, commands, workspaceName);
		}
		if (chatTarget === 'claude') {
			return this.dispatchClaudeChatTarget(prompt, query, fileUris, workspaceName);
		}

		return { dispatched: false };
	}

	/** Создаёт сервис только при выборе CLI, не открывая сокеты во время активации редактора. */
	private getOpenCodeCliService(): OpenCodeCliService {
		return this.openCodeCliService ??= new OpenCodeCliService(vscode.window, undefined, undefined, undefined,
			message => this.hooksOutput.appendLine(`[opencode-cli] ${message}`));
	}

	/** Передаёт готовый общий контекст в адресный терминал; tests/editorPanelManager.test.ts. */
	private async dispatchOpenCodeCliChatTarget(
		prompt: Prompt, query: string, fileUris: vscode.Uri[],
	): Promise<ExternalChatDispatchResult> {
		if (vscode.workspace.isTrusted === false) throw new Error('OpenCode CLI требует доверенной рабочей области VS Code.');
		const paths = this.workspaceService.getWorkspaceFolderPaths();
		const selected = [...new Set(prompt.projects.map(name => paths.get(name)).filter((value): value is string => Boolean(value)))];
		const cwd = selected.length === 1 ? selected[0] : vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
		if (!cwd) throw new Error('OpenCode CLI: откройте рабочую область VS Code.');
		const generation = this.openCodeCliLaunchGenerations.get(prompt.promptUuid);
		return this.getOpenCodeCliService().start({ promptUuid: prompt.promptUuid,
			title: this.buildChatSessionRenameTitle(prompt), terminalTitle: this.buildShortPromptTitle(prompt), cwd, query,
			files: fileUris.map(uri => uri.fsPath), autoStart: prompt.autoStartOpenCodeChat === true,
			onWarning: message => {
				if (!this.isShuttingDown && this.openCodeCliLaunchGenerations.get(prompt.promptUuid) === generation) {
					void vscode.window.showWarningMessage(message);
				}
			},
			onManualSubmission: async isCurrentLaunch => {
				// Поздний ответ не очищает план другого промпта или закрытой/архивной задачи.
				const isCurrent = () => isCurrentLaunch()
					&& this.openCodeCliLaunchGenerations.get(prompt.promptUuid) === generation;
				if (!isCurrent()) return;
				const latest = await this.storageService.getPromptByUuid(prompt.promptUuid);
				if (!isCurrent() || !latest || latest.chatTarget !== 'opencode-cli'
					|| latest.archived || latest.status === 'closed' || this.isShuttingDown) return;
				await this.clearPromptPlanFileIfExists(SINGLE_EDITOR_PANEL_KEY, latest.id, isCurrent);
				if (!isCurrent()) return;
				await this.storageService.createAgentFile(latest.id);
				if (!isCurrent()) return;
				const panel = openPanels.get(SINGLE_EDITOR_PANEL_KEY);
				if (panel && this.panelPromptRefs.get(SINGLE_EDITOR_PANEL_KEY)?.promptUuid === latest.promptUuid) {
					void panel.webview.postMessage({ type: 'chatRequestStarted', promptId: latest.id });
				}
			},
		});
	}

	/** Переход не создаёт новый запрос и не меняет историю/статус чужого провайдера. */
	private openOpenCodeCliChat(prompt: Prompt, postMessage: (message: ExtensionToWebviewMessage) => void): void {
		if (this.getOpenCodeCliService().open(prompt.promptUuid)) postMessage({ type: 'chatOpened', promptId: prompt.id });
		else postMessage({ type: 'error', message: 'Терминал этого промпта OpenCode CLI закрыт или недоступен. Начните новый чат.' });
	}

	/** Resolve the cancel commands currently exposed by the running VS Code build. */
	private async getAvailableStopChatCommands(): Promise<string[]> {
		const commands = await vscode.commands.getCommands(true);
		return [
			'workbench.action.chat.cancel',
			'workbench.action.chat.stop',
		].filter(commandId => commands.includes(commandId));
	}

	/** Try every supported stop command until one executes successfully. */
	private async executeStopChatCommands(stopChatCommands: string[]): Promise<boolean> {
		for (const commandId of stopChatCommands) {
			try {
				await vscode.commands.executeCommand(commandId);
				return true;
			} catch {
				// Try the next available stop command.
			}
		}

		return false;
	}

	/** Focus a bound chat session first so VS Code cancels the correct agent request. */
	private async stopBoundChatSession(sessionId: string, stopChatCommands?: string[]): Promise<boolean> {
		const trimmed = (sessionId || '').trim();
		if (!trimmed) {
			return false;
		}

		const commandsToRun = stopChatCommands || await this.getAvailableStopChatCommands();
		if (commandsToRun.length === 0) {
			return false;
		}

		const sessionResource = this.buildChatSessionResource(trimmed);
		try {
			await vscode.commands.executeCommand('vscode.open', sessionResource);
		} catch {
			return false;
		}

		// Let the reopened chat editor restore its widget before dispatching cancel.
		await new Promise(resolve => setTimeout(resolve, 150));
		return this.executeStopChatCommands(commandsToRun);
	}

	private resolveChatSessionPromptProviderType(sessionResource: vscode.Uri): string {
		const rawResource = String(sessionResource?.toString?.() || '');
		const match = rawResource.match(/^vscode-chat-session:\/\/([^/]+)\//i);
		return String(match?.[1] || 'local').trim() || 'local';
	}

	/** Обновляет подпись через /rename, сохраняя пробелы внутри названия. Тесты в editorPanelManager.test.ts. */
	private async tryRefreshChatSessionTitleInUi(
		sessionId: string,
		renameTitle: string,
		logSuffix: string = '',
	): Promise<boolean> {
		const normalizedSessionId = String(sessionId || '').trim();
		const normalizedTitle = normalizeChatTitle(renameTitle);
		if (!normalizedSessionId || !normalizedTitle) {
			return false;
		}

		const sessionResource = this.buildChatSessionResource(normalizedSessionId);
		const providerType = this.resolveChatSessionPromptProviderType(sessionResource);
		const providerCandidates = Array.from(new Set([
			providerType,
			providerType === 'local' ? '' : 'local',
		].filter(Boolean)));

		let availableCommands: string[] = [];
		try {
			availableCommands = await vscode.commands.getCommands(true);
		} catch (error) {
			this.hooksOutput.appendLine(
				`[chat-rename]${logSuffix} live-refresh command lookup failed: ${error instanceof Error ? error.message : String(error)}`,
			);
			return false;
		}

		// Сразу пробуем дёшево пинговать стандартные команды обновления списка чатов,
		// чтобы VS Code перечитал customTitle из jsonl/хранилища без ожидания финала чата.
		const refreshCandidates = [
			'workbench.action.chat.refreshHistory',
			'workbench.action.chat.refreshSessions',
			'workbench.action.chat.refresh',
		];
		for (const refreshCommand of refreshCandidates) {
			if (!availableCommands.includes(refreshCommand)) {
				continue;
			}
			try {
				await vscode.commands.executeCommand(refreshCommand);
				this.hooksOutput.appendLine(
					`[chat-rename]${logSuffix} live-refresh broadcast via ${refreshCommand}`,
				);
			} catch (error) {
				this.hooksOutput.appendLine(
					`[chat-rename]${logSuffix} live-refresh broadcast failed (${refreshCommand}): ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}

		const promptCommandIds = providerCandidates
			.map(provider => `workbench.action.chat.openSessionWithPrompt.${provider}`)
			.filter(commandId => availableCommands.includes(commandId));
		if (promptCommandIds.length === 0) {
			this.hooksOutput.appendLine(
				`[chat-rename]${logSuffix} live-refresh skipped: no panel prompt command for provider=${providerType}`,
			);
			return false;
		}

		const prompt = `/rename ${normalizedTitle}`;
		for (const commandId of promptCommandIds) {
			try {
				await vscode.commands.executeCommand(commandId, {
					resource: sessionResource,
					prompt,
					attachedContext: [],
				});
				this.hooksOutput.appendLine(
					`[chat-rename]${logSuffix} live-refresh dispatched via ${commandId}`,
				);
				return true;
			} catch (error) {
				this.hooksOutput.appendLine(
					`[chat-rename]${logSuffix} live-refresh command failed (${commandId}): ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}

		return false;
	}

	/** Штатное переименование чата сохраняет полный заголовок из сообщения. Тесты в editorPanelManager.test.ts. */
	private buildChatSessionRenameTitle(prompt: Pick<Prompt, 'id' | 'title' | 'taskNumber'> | null): string {
		return prompt ? formatPromptHeaderTitle(prompt, this.getPromptHeaderWorkspaceName()) : '';
	}

	/** Короткая подпись терминала OpenCode и прежних чатов Claude. Тесты в editorPanelManager.test.ts. */
	private buildShortPromptTitle(prompt: Pick<Prompt, 'id' | 'title' | 'taskNumber'>): string {
		const title = String(prompt.title || prompt.id || '').trim();
		if (!title) {
			return '';
		}

		const taskNumber = normalizePromptTaskNumber(prompt.taskNumber).trim();
		return taskNumber ? `${taskNumber} | ${title}` : title;
	}

	/** Восстанавливает актуальную цель и заголовок, даже если промпт был переименован. */
	private async resolvePromptForChatSessionRename(
		prompt: Pick<Prompt, 'id' | 'promptUuid' | 'title' | 'taskNumber'> | null,
	): Promise<Pick<Prompt, 'id' | 'title' | 'taskNumber' | 'chatTarget'> | null> {
		const normalizedPromptId = String(prompt?.id || '').trim();
		if (normalizedPromptId) {
			const storedById = await this.storageService.getPrompt(normalizedPromptId);
			if (storedById) {
				return storedById;
			}
		}

		const normalizedPromptUuid = String(prompt?.promptUuid || '').trim();
		if (normalizedPromptUuid) {
			const storedByUuid = await this.storageService.getPromptByUuid(normalizedPromptUuid);
			if (storedByUuid) {
				return storedByUuid;
			}
		}

		const fallbackTitle = String(prompt?.title || '').trim();
		const fallbackTaskNumber = String(prompt?.taskNumber || '').trim();
		if (!normalizedPromptId && !normalizedPromptUuid && !fallbackTitle && !fallbackTaskNumber) {
			return null;
		}

		return prompt;
	}

	/** Sync all still-valid bound chat sessions when a saved prompt changes its chat-visible title. */
	private async scheduleBoundChatSessionRenames(
		prompt: Pick<Prompt, 'id' | 'promptUuid' | 'title' | 'taskNumber' | 'chatSessionIds' | 'chatTarget'> | null,
		previousPrompt: Pick<Prompt, 'id' | 'title' | 'taskNumber'> | null,
		logSuffix: string = ' (save)',
	): Promise<void> {
		if (prompt?.chatTarget === 'opencode-cli') return;
		if (prompt?.chatTarget === 'claude') {
			// Сохранение заметки или статуса не даёт оснований менять старую подпись.
			const titleChanged = Boolean(previousPrompt
				&& this.buildShortPromptTitle(prompt) !== this.buildShortPromptTitle(previousPrompt));
			await this.refreshClaudePrompt(prompt, titleChanged);
			return;
		}
		const normalizedPromptId = String(prompt?.id || '').trim();
		const nextTitle = this.buildChatSessionRenameTitle(prompt);
		const previousTitle = this.buildChatSessionRenameTitle(previousPrompt);
		if (!normalizedPromptId || !nextTitle || nextTitle === previousTitle) {
			return;
		}

		const candidateSessionIds = Array.from(new Set(
			(prompt?.chatSessionIds || [])
				.map(sessionId => String(sessionId || '').trim())
				.filter(Boolean),
		));
		if (candidateSessionIds.length === 0) {
			return;
		}

		const existingSessionIds: string[] = [];
		for (const sessionId of candidateSessionIds) {
			if (await this.stateService.hasChatSession(sessionId)) {
				existingSessionIds.push(sessionId);
			}
		}

		if (existingSessionIds.length === 0) {
			this.hooksOutput.appendLine(
				`[chat-rename]${logSuffix} skipped: no valid bound sessions for prompt=${normalizedPromptId}`,
			);
			return;
		}

		this.hooksOutput.appendLine(
			`[chat-rename]${logSuffix} scheduling ${existingSessionIds.length} bound session rename(s) for prompt=${normalizedPromptId} title="${nextTitle}"`,
		);
		await Promise.all(existingSessionIds.map((sessionId, index) =>
			this.scheduleChatSessionRename(
				sessionId,
				prompt,
				`${logSuffix} session=${index + 1}`,
				{ notifyOnSuccess: index === 0 },
			),
		));
	}

	private truncatePromptPanelTitle(title: string): string {
		const normalized = String(title || '').replace(/\s+/g, ' ').trim();
		if (normalized.length <= PROMPT_PANEL_TITLE_MAX_LENGTH) {
			return normalized;
		}

		return `${normalized.slice(0, PROMPT_PANEL_TITLE_MAX_LENGTH - 3).trimEnd()}...`;
	}

	private formatPromptPanelTitleLabel(
		prompt: Pick<Prompt, 'id' | 'title' | 'taskNumber'> | null,
		isRu: boolean,
	): string {
		const fallbackTitle = isRu ? 'Новый промпт' : 'New prompt';
		const rawTitle = String(prompt?.title || prompt?.id || fallbackTitle).trim() || fallbackTitle;
		const taskNumber = String(prompt?.taskNumber || '').trim();
		const truncatedTitle = this.truncatePromptPanelTitle(rawTitle);
		return taskNumber ? `${taskNumber} | ${truncatedTitle}` : truncatedTitle;
	}

	private updatePromptPanelTitle(
		panel: vscode.WebviewPanel,
		prompt: Pick<Prompt, 'id' | 'title' | 'taskNumber'> | null,
		options?: { dirty?: boolean; isRu?: boolean },
	): void {
		if (!this.promptEditorPanels.has(panel)) { return; }
		const isRu = options?.isRu ?? vscode.env.language.startsWith('ru');
		const dirty = options?.dirty === true;
		const label = this.formatPromptPanelTitleLabel(prompt, isRu);
		panel.title = dirty ? `⚡● ${label}` : `⚡ ${label}`;
	}

	private async scheduleChatSessionRename(
		sessionId: string,
		prompt: string | Pick<Prompt, 'id' | 'promptUuid' | 'title' | 'taskNumber'> | null,
		logSuffix: string = '',
		options?: {
			notifyOnSuccess?: boolean;
			attemptDelaysMs?: number[];
			onInitialAttemptStateChange?: (state: 'started' | 'completed') => void;
			keepRetryingLiveRefreshAfterPersist?: boolean;
		},
	): Promise<void> {
		const normalizedSessionId = (sessionId || '').trim();
		const promptSnapshot = typeof prompt === 'string'
			? {
				id: prompt,
				promptUuid: '',
				title: '',
				taskNumber: '',
			}
			: prompt;
		const normalizedPromptId = String(promptSnapshot?.id || '').trim();
		const normalizedPromptUuid = String(promptSnapshot?.promptUuid || '').trim();
		if (!normalizedSessionId || (!normalizedPromptId && !normalizedPromptUuid)) {
			this.hooksOutput.appendLine(`[chat-rename]${logSuffix} skipped: missing sessionId or prompt identity`);
			return;
		}

		const latestPrompt = await this.resolvePromptForChatSessionRename(promptSnapshot);
		if (latestPrompt?.chatTarget === 'claude' || latestPrompt?.chatTarget === 'opencode-cli') {
			return;
		}
		const renameTitle = this.buildChatSessionRenameTitle(latestPrompt);
		if (!renameTitle) {
			this.hooksOutput.appendLine(
				`[chat-rename]${logSuffix} skipped: empty title for prompt=${normalizedPromptId || '-'} uuid=${normalizedPromptUuid || '-'}`,
			);
			return;
		}

		this.hooksOutput.appendLine(
			`[chat-rename]${logSuffix} scheduling rename session=${normalizedSessionId} title="${renameTitle}"`,
		);
		const attemptDelaysMs = options?.attemptDelaysMs?.length
			? [...options.attemptDelaysMs]
			: [500, 5000, 15000];
		const keepRetryingLiveRefreshAfterPersist = options?.keepRetryingLiveRefreshAfterPersist === true;
		let initialAttemptCompleted = false;
		let renamePersisted = false;
		const notifyInitialAttemptStateChange = options?.onInitialAttemptStateChange;
		const completeInitialAttempt = (): void => {
			if (initialAttemptCompleted) {
				return;
			}
			initialAttemptCompleted = true;
			notifyInitialAttemptStateChange?.('completed');
		};
		for (let attemptIndex = 0; attemptIndex < attemptDelaysMs.length; attemptIndex += 1) {
			if (attemptIndex === 0) {
				notifyInitialAttemptStateChange?.('started');
			}
			const delayMs = attemptDelaysMs[attemptIndex];
			this.hooksOutput.appendLine(
				`[chat-rename]${logSuffix} attempt=${attemptIndex + 1}/${attemptDelaysMs.length} waiting ${delayMs}ms`,
			);
			await new Promise(resolve => setTimeout(resolve, delayMs));

			try {
				if (!renamePersisted) {
					const result = await this.stateService.renameChatSession(normalizedSessionId, renameTitle);
					this.hooksOutput.appendLine(
						`[chat-rename]${logSuffix} attempt=${attemptIndex + 1} result: ok=${result.ok} reason=${result.reason || '-'}`,
					);
					renamePersisted = result.ok;
				} else {
					this.hooksOutput.appendLine(
						`[chat-rename]${logSuffix} attempt=${attemptIndex + 1} reuse persisted storage rename`,
					);
				}
				if (renamePersisted) {
					const liveRefreshTriggered = await this.tryRefreshChatSessionTitleInUi(
						normalizedSessionId,
						renameTitle,
						logSuffix,
					);
					this.hooksOutput.appendLine(
						`[chat-rename]${logSuffix} live-refresh attempt=${attemptIndex + 1}/${attemptDelaysMs.length} dispatched=${String(liveRefreshTriggered)}`,
					);
					if (attemptIndex === 0) {
						completeInitialAttempt();
					}
					if (attemptIndex === 0 && options?.notifyOnSuccess !== false && !keepRetryingLiveRefreshAfterPersist) {
						void vscode.window.showInformationMessage(
							liveRefreshTriggered
								? `Chat session renamed to "${renameTitle}".`
								: `Chat session renamed to "${renameTitle}". Title may appear after chat list refresh or window reload.`,
						);
					}
					if (!keepRetryingLiveRefreshAfterPersist || attemptIndex === attemptDelaysMs.length - 1) {
						if (options?.notifyOnSuccess !== false && keepRetryingLiveRefreshAfterPersist) {
							void vscode.window.showInformationMessage(
								liveRefreshTriggered
									? `Chat session renamed to "${renameTitle}".`
									: `Chat session renamed to "${renameTitle}". Title may appear after chat list refresh or window reload.`,
							);
						}
						return;
					}
					continue;
				}
			} catch (error) {
				this.hooksOutput.appendLine(
					`[chat-rename]${logSuffix} attempt=${attemptIndex + 1} error: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
			if (attemptIndex === 0) {
				completeInitialAttempt();
			}
		}
	}

	private async readFilePreview(uri: vscode.Uri, maxChars: number): Promise<string> {
		try {
			const raw = await vscode.workspace.fs.readFile(uri);
			return Buffer.from(raw).toString('utf-8').slice(0, maxChars).trim();
		} catch {
			return '';
		}
	}

	/** Resolve visible projects through the workspace service or the legacy test stub surface. */
	private resolveVisibleWorkspaceProjects(
		requestedProjects: string[],
		fallbackToWorkspaceWhenSelectionInvalid = true,
		includeExcluded = false,
	): string[] {
		if (typeof this.workspaceService.resolveEffectiveProjectNames === 'function') {
			return this.workspaceService.resolveEffectiveProjectNames(requestedProjects, {
				fallbackToWorkspaceWhenSelectionInvalid,
				includeExcluded,
			});
		}

		return resolveEffectiveProjectNames(
			requestedProjects,
			this.workspaceService.getWorkspaceFolders(includeExcluded),
			{ fallbackToWorkspaceWhenSelectionInvalid },
		);
	}

	private async buildProjectsContextSnapshot(projects: string[] = []): Promise<string> {
		const workspacePaths = this.workspaceService.getWorkspaceFolderPaths();
		if (workspacePaths.size === 0) {
			return '';
		}

		const effectiveProjectNames = this.resolveVisibleWorkspaceProjects(projects || [], false);
		const effectiveTargets = effectiveProjectNames
			.map(projectName => {
				const projectPath = workspacePaths.get(projectName);
				return projectPath
					? { name: projectName, uri: vscode.Uri.file(projectPath) }
					: null;
			})
			.filter((target): target is { name: string; uri: vscode.Uri } => Boolean(target));
		if (effectiveTargets.length === 0) {
			return '';
		}
		const chunks: string[] = [];

		for (const folder of effectiveTargets.slice(0, 8)) {
			let topEntries: string[] = [];
			try {
				const entries = await vscode.workspace.fs.readDirectory(folder.uri);
				topEntries = entries
					.map(([name]) => name)
					.filter(Boolean)
					.sort((a, b) => a.localeCompare(b, 'ru', { sensitivity: 'base' }))
					.slice(0, 30);
			} catch {
				// ignore read errors for a specific folder
			}

			const readme = await this.readFilePreview(vscode.Uri.joinPath(folder.uri, 'README.md'), 1400);
			const packageJsonRaw = await this.readFilePreview(vscode.Uri.joinPath(folder.uri, 'package.json'), 1600);
			let packageSummary = '';
			if (packageJsonRaw) {
				try {
					const parsed = JSON.parse(packageJsonRaw) as Record<string, unknown>;
					const scripts = parsed.scripts && typeof parsed.scripts === 'object'
						? Object.keys(parsed.scripts as Record<string, unknown>).slice(0, 12)
						: [];
					const dependencies = parsed.dependencies && typeof parsed.dependencies === 'object'
						? Object.keys(parsed.dependencies as Record<string, unknown>).slice(0, 12)
						: [];
					packageSummary = [
						typeof parsed.name === 'string' ? `name: ${parsed.name}` : '',
						typeof parsed.description === 'string' ? `description: ${parsed.description}` : '',
						scripts.length ? `scripts: ${scripts.join(', ')}` : '',
						dependencies.length ? `deps: ${dependencies.join(', ')}` : '',
					].filter(Boolean).join('\n');
				} catch {
					packageSummary = packageJsonRaw.slice(0, 400);
				}
			}

			chunks.push([
				`Project: ${folder.name}`,
				topEntries.length ? `Top-level entries: ${topEntries.join(', ')}` : '',
				packageSummary ? `package.json summary:\n${packageSummary}` : '',
				readme ? `README excerpt:\n${readme}` : '',
			].filter(Boolean).join('\n'));
		}

		return chunks.join('\n\n---\n\n').slice(0, 6000);
	}

	private buildPreparedCommitContext(projects: Awaited<ReturnType<GitService['getPreparedCommitProjectData']>>): string {
		const MAX_DIFF_CHARS_PER_PROJECT = 12000;
		const MAX_TOTAL_CHARS = 28000;
		const sanitizeDiffForReportContext = (diff: string): string => diff
			.split('\n')
			.filter(line => !/^diff --git\s/.test(line))
			.filter(line => !/^index\s/.test(line))
			.filter(line => !/^---\s/.test(line))
			.filter(line => !/^\+\+\+\s/.test(line))
			.filter(line => !/^rename from\s/.test(line))
			.filter(line => !/^rename to\s/.test(line))
			.filter(line => !/^similarity index\s/.test(line))
			.filter(line => !/^new file mode\s/.test(line))
			.filter(line => !/^deleted file mode\s/.test(line))
			.join('\n')
			.trim();
		const sections = projects.map((project) => {
			const statusCounts = project.stagedFiles.reduce<Record<string, number>>((acc, file) => {
				acc[file.status] = (acc[file.status] || 0) + 1;
				return acc;
			}, {});
			const changeSummary = Object.entries(statusCounts)
				.map(([status, count]) => `${status}: ${count}`)
				.join(', ');
			const sanitizedDiff = sanitizeDiffForReportContext(project.diff);
			const trimmedDiff = sanitizedDiff.length > MAX_DIFF_CHARS_PER_PROJECT
				? `${sanitizedDiff.slice(0, MAX_DIFF_CHARS_PER_PROJECT)}\n...[diff truncated]`
				: sanitizedDiff;

			return [
				`Project: ${project.project}`,
				`Branch: ${project.branch || 'unknown'}`,
				`Change source: ${project.changeSource === 'staged' ? 'staged changes' : 'working tree changes'}`,
				`Changed items: ${project.stagedFiles.length}`,
				changeSummary ? `Change types: ${changeSummary}` : '',
				trimmedDiff ? `Code changes:\n${trimmedDiff}` : '',
			].filter(Boolean).join('\n');
		});

		return sections.join('\n\n---\n\n').slice(0, MAX_TOTAL_CHARS);
	}

	private async postInternalAiDisabledError(
		postMessage: (message: ExtensionToWebviewMessage) => Promise<void>,
	): Promise<void> {
		const message = EditorPanelManager.INTERNAL_AI_DISABLED_MESSAGE;
		void vscode.window.showWarningMessage(message);
		await postMessage({ type: 'error', message });
	}

	private async generateReportHtmlFromPrompt(promptSnapshot: Prompt): Promise<string> {
		if (!areInternalAiFeaturesEnabled()) {
			throw new Error(EditorPanelManager.INTERNAL_AI_DISABLED_MESSAGE);
		}

		const projectPaths = this.workspaceService.getWorkspaceFolderPaths();
		const selectedProjects = this.resolveVisibleWorkspaceProjects(
			promptSnapshot.projects || [],
			false,
		);
		const stagedProjects = await this.gitService.getPreparedCommitProjectData(projectPaths, selectedProjects);

		if (stagedProjects.length === 0) {
			throw new Error('Не найдено подготовленных к коммиту файлов или изменений рабочего дерева в выбранных проектах.');
		}

		const stagedChangesSummary = this.buildPreparedCommitContext(stagedProjects);
		const generatedReportMarkdown = await this.aiService.generateImplementationReport({
			promptTitle: promptSnapshot.title,
			taskNumber: promptSnapshot.taskNumber,
			projects: selectedProjects,
			languages: promptSnapshot.languages,
			frameworks: promptSnapshot.frameworks,
			promptContent: promptSnapshot.content,
			stagedChangesSummary,
		});

		return this.markdownToHtml(generatedReportMarkdown);
	}

	private async broadcastAvailableLanguagesAndFrameworks(
		extraSources: Array<Pick<Prompt, 'languages' | 'frameworks'>> = []
	): Promise<void> {
		const { languagesMessage, frameworksMessage } = await this.buildAvailableLanguagesAndFrameworksMessages(extraSources);

		// Пока строились списки, редактор мог закрыться. В openPanels он остаётся до окончания записи.
		for (const panel of this.promptEditorPanels) {
			const postMessage = this.resolvePanelPostMessageCallback(panel);
			void postMessage(languagesMessage);
			void postMessage(frameworksMessage);
		}
	}

	private async buildAvailableLanguagesAndFrameworksMessages(
		extraSources: Array<Pick<Prompt, 'languages' | 'frameworks'>> = []
	): Promise<{
		languagesMessage: ExtensionToWebviewMessage;
		frameworksMessage: ExtensionToWebviewMessage;
	}> {
		const allPrompts = await this.storageService.listPrompts();
		const langSet = new Set<string>();
		const fwSet = new Set<string>();

		for (const p of allPrompts) {
			p.languages?.forEach(l => langSet.add(l));
			p.frameworks?.forEach(f => fwSet.add(f));
		}

		for (const source of extraSources) {
			source.languages?.forEach(l => langSet.add(l));
			source.frameworks?.forEach(f => fwSet.add(f));
		}

		const languagesMessage: ExtensionToWebviewMessage = {
			type: 'availableLanguages',
			options: [...langSet].sort().map(l => ({ id: l, name: l })),
		};
		const frameworksMessage: ExtensionToWebviewMessage = {
			type: 'availableFrameworks',
			options: [...fwSet].sort().map(f => ({ id: f, name: f })),
		};

		return {
			languagesMessage,
			frameworksMessage,
		};
	}

	private resolveTerminalStatusFromHooks(
		hooks: string[],
		phase: 'afterChatCompleted' | 'chatError',
	): 'completed' | 'stopped' | null {
		const values = hooks.map(h => h.toLowerCase());
		const completed = values.some(h =>
			h.includes('status-completed')
			|| h.includes('status_completed')
			|| h.includes('status:completed')
			|| h.includes('chat-completed')
			|| h.includes('chat-success')
		);
		const stopped = values.some(h =>
			h.includes('status-stopped')
			|| h.includes('status_stopped')
			|| h.includes('status:stopped')
			|| h.includes('chat-stopped')
			|| h.includes('chat-error')
			|| h.includes('chat-failed')
		);

		if (phase === 'afterChatCompleted') {
			if (completed && !stopped) {
				return 'completed';
			}
			return null;
		}

		if (stopped && !completed) {
			return 'stopped';
		}
		return null;
	}

	private statusRank(status: Prompt['status']): number {
		switch (status) {
			case 'draft':
				return 10;
			case 'in-progress':
				return 20;
			case 'stopped':
				return 30;
			case 'cancelled':
				return 40;
			case 'completed':
				return 50;
			case 'report':
				return 60;
			case 'review':
				return 70;
			case 'closed':
				return 80;
			default:
				return 0;
		}
	}

	/** Keep the started prompt state once launch persistence or dispatch already succeeded. */
	private static resolveStartChatFailureRecovery(input: {
		startStatePersisted: boolean;
		chatMessageDispatched: boolean;
	}): 'restore' | 'keep-started' {
		return input.startStatePersisted || input.chatMessageDispatched ? 'keep-started' : 'restore';
	}

	/** Auto-complete chat only when the launch flow has already confirmed a bound session. */
	private static shouldFinalizeTrackedChatCompletion(input: {
		sessionBindingSucceeded: boolean;
		trackedSessionId?: string;
		completionSessionId?: string;
	}): boolean {
		if (!input.sessionBindingSucceeded) {
			return false;
		}

		return Boolean(
			String(input.trackedSessionId || '').trim()
			|| String(input.completionSessionId || '').trim(),
		);
	}

	/** Freeze derived timing once the prompt reaches the final closed state. */
	private static shouldFreezeDerivedTime(status?: Prompt['status'] | null): boolean {
		return status === 'closed';
	}

	private async refreshPromptFromTrackedChatSessions(
		promptId: string,
		currentPrompt?: Prompt | null,
		postMessage?: (message: ExtensionToWebviewMessage) => void,
		source: string = 'refresh',
	): Promise<{ totalMs: number; sessionsCount: number; completionOk: boolean }> {
		const freshPrompt = await this.storageService.getPrompt(promptId);
		if (!freshPrompt) {
			return { totalMs: 0, sessionsCount: 0, completionOk: false };
		}
		if (freshPrompt.chatTarget === 'claude') {
			return this.refreshClaudePrompt(freshPrompt);
		}
		if (freshPrompt.chatTarget === 'opencode-cli') {
			return { totalMs: freshPrompt.timeSpentImplementing || 0, sessionsCount: 0, completionOk: false };
		}

		const sessionIds = Array.from(new Set(
			(freshPrompt.chatSessionIds || [])
				.map(value => String(value || '').trim())
				.filter(Boolean),
		));
		if (sessionIds.length === 0) {
			return {
				totalMs: freshPrompt.timeSpentImplementing || 0,
				sessionsCount: 0,
				completionOk: false,
			};
		}

		let totalMs = 0;
		if (typeof this.stateService.getChatSessionsTotalElapsed === 'function') {
			totalMs = await this.stateService.getChatSessionsTotalElapsed(sessionIds);
		}

		const completion = typeof this.stateService.getLatestTrackedChatRequestCompletion === 'function'
			? await this.stateService.getLatestTrackedChatRequestCompletion(sessionIds)
			: { ok: false, reason: 'completion-snapshot-unavailable' as const };

		this.hooksOutput.appendLine(
			`[chat-track] refresh prompt=${freshPrompt.id} source=${source} completionOk=${completion.ok} reason=${completion.reason || '-'} sessionId=${completion.sessionId || '-'} started=${completion.lastRequestStarted || 0} ended=${completion.lastRequestEnded || 0} responseState=${completion.lastResponseState ?? -1} requestModelState=${completion.requestModelState ?? -1} hasResult=${String(completion.hasRequestResult)} pendingEdits=${String(completion.hasPendingEdits)} totalMs=${totalMs}`,
		);

		let changed = false;
		const shouldFreezeDerivedTime = EditorPanelManager.shouldFreezeDerivedTime(freshPrompt.status);
		if (freshPrompt.claudeChat?.copilotAccountedMs !== undefined) {
			// После смены провайдера не заменяем общее время одной только историей Copilot.
			const rawCopilotMs = totalMs;
			const delta = Math.max(0, rawCopilotMs - freshPrompt.claudeChat.copilotAccountedMs);
			totalMs = (freshPrompt.timeSpentImplementing || 0) + delta;
			if (!shouldFreezeDerivedTime && delta > 0) {
				freshPrompt.claudeChat.copilotAccountedMs = rawCopilotMs;
				changed = true;
			}
		}
		if (!shouldFreezeDerivedTime && totalMs > 0 && freshPrompt.timeSpentImplementing !== totalMs) {
			freshPrompt.timeSpentImplementing = totalMs;
			changed = true;
		} else if (shouldFreezeDerivedTime && totalMs > 0 && freshPrompt.timeSpentImplementing !== totalMs) {
			this.hooksOutput.appendLine(
				`[chat-track] refresh skipped implementing sync for closed prompt=${freshPrompt.id} source=${source} current=${freshPrompt.timeSpentImplementing || 0} total=${totalMs}`,
			);
		}

		const completionSessionId = String(completion.sessionId || '').trim();
		const completionAllowedByRequestGate = shouldAutoCompletePromptFromChatRequest(
			freshPrompt,
			completion.lastRequestStarted,
		);
		if (completion.ok && freshPrompt.status === 'in-progress' && completionAllowedByRequestGate) {
			const completionStatus = this.resolveTerminalStatusFromHooks(
				freshPrompt.hooks || [],
				'afterChatCompleted',
			) || 'completed';
			freshPrompt.status = completionStatus;
			changed = true;
		} else if (completion.ok && freshPrompt.status === 'in-progress' && !completionAllowedByRequestGate) {
			this.hooksOutput.appendLine(
				`[chat-track] refresh skipped completed status for prompt=${freshPrompt.id} source=${source}: no newer request after gate=${freshPrompt.chatRequestAutoCompleteAfter || 0}`,
			);
		}

		if (completionSessionId) {
			const reorderedSessionIds = [
				completionSessionId,
				...sessionIds.filter(id => id !== completionSessionId),
			];
			if (JSON.stringify(reorderedSessionIds) !== JSON.stringify(freshPrompt.chatSessionIds || [])) {
				freshPrompt.chatSessionIds = reorderedSessionIds;
				changed = true;
			}
		}

		if (changed) {
			await this.storageService.savePrompt(freshPrompt);
			if (currentPrompt?.id === freshPrompt.id) {
				Object.assign(currentPrompt, freshPrompt);
				postMessage?.({ type: 'prompt', prompt: freshPrompt, reason: 'sync' });
			}
			this._onDidSave.fire(freshPrompt.id);
		}

		return {
			totalMs: totalMs > 0 ? totalMs : (freshPrompt.timeSpentImplementing || 0),
			sessionsCount: sessionIds.length,
			completionOk: completion.ok,
		};
	}

	private scheduleTrackedChatStateRefresh(
		promptId: string,
		currentPrompt?: Prompt | null,
		postMessage?: (message: ExtensionToWebviewMessage) => void,
		source: string = 'refresh',
		attemptDelaysMs: number[] = [3000, 15000, 45000, 120000],
	): void {
		attemptDelaysMs.forEach((delayMs, index) => {
			const refreshTimer = setTimeout(async () => {
				try {
					await this.refreshPromptFromTrackedChatSessions(
						promptId,
						currentPrompt,
						postMessage,
						`${source}#${index + 1}`,
					);
				} catch (error) {
					this.hooksOutput.appendLine(
						`[chat-track] refresh error for prompt=${promptId} source=${source} attempt=${index + 1}: ${error instanceof Error ? error.message : String(error)}`,
					);
				}
			}, delayMs);
			this.unrefBackgroundTimer(refreshTimer);
		});
	}

	/** Preserve newer persisted prompt state when an older editor snapshot is being saved. */
	private mergePersistedPromptStateBeforeSave(
		promptToSave: Prompt,
		existingPrompt: Prompt | null,
		basePrompt: Prompt | null,
		options: { allowStatusOverwrite?: boolean } = {},
	): void {
		if (existingPrompt) {
			// Сведения сессии принадлежат host: старый webview-снимок не отменяет новые привязки и начисления.
			if (existingPrompt.claudeChat) { promptToSave.claudeChat = existingPrompt.claudeChat; }
			else { delete promptToSave.claudeChat; }
			const hasConcurrentUpdate = Boolean(
				promptToSave.updatedAt
				&& existingPrompt.updatedAt
				&& existingPrompt.updatedAt !== promptToSave.updatedAt,
			);
			if (hasConcurrentUpdate && !options.allowStatusOverwrite) {
				if (this.statusRank(existingPrompt.status) >= this.statusRank(promptToSave.status)) {
					promptToSave.status = existingPrompt.status;
				}
			}

			const baseReport = basePrompt?.report || '';
			if (basePrompt && promptToSave.report === baseReport && existingPrompt.report !== baseReport) {
				promptToSave.report = existingPrompt.report;
			}

			promptToSave.timeSpentWriting = Math.max(promptToSave.timeSpentWriting || 0, existingPrompt.timeSpentWriting || 0);
			promptToSave.timeSpentImplementing = Math.max(
				promptToSave.timeSpentImplementing || 0,
				existingPrompt.timeSpentImplementing || 0,
			);
			promptToSave.timeSpentOnTask = Math.max(promptToSave.timeSpentOnTask || 0, existingPrompt.timeSpentOnTask || 0);
			promptToSave.timeSpentUntracked = Number.isFinite(promptToSave.timeSpentUntracked)
				? Math.max(0, promptToSave.timeSpentUntracked || 0)
				: (existingPrompt.timeSpentUntracked || 0);
			promptToSave.chatSessionIds = (promptToSave.chatSessionIds && promptToSave.chatSessionIds.length > 0)
				? promptToSave.chatSessionIds
				: (existingPrompt.chatSessionIds || []);
			return;
		}

		promptToSave.timeSpentOnTask = Math.max(0, promptToSave.timeSpentOnTask || 0);
		promptToSave.timeSpentUntracked = Math.max(0, promptToSave.timeSpentUntracked || 0);
	}

	private normalizePromptForCompare(
		p: Prompt,
		options: { pendingAiEnrichment?: { title: boolean; description: boolean } | null } = {},
	): string {
		const normalized = {
			...p,
			updatedAt: '',
		};
		const pendingAiEnrichment = options.pendingAiEnrichment || null;
		if (pendingAiEnrichment?.title) {
			const content = normalized.content || '';
			if (!normalized.title || (content && EditorPanelManager.isTitleFallback(normalized.title, content))) {
				normalized.title = '';
			}
		}
		if (pendingAiEnrichment?.description) {
			const content = normalized.content || '';
			if (!normalized.description || (content && EditorPanelManager.isDescriptionFallback(normalized.description, content))) {
				normalized.description = '';
			}
		}
		return JSON.stringify(normalized);
	}

	private hasMeaningfulPromptDiff(snapshot: Prompt, persistedPrompt: Prompt | null): boolean {
		if (!persistedPrompt) {
			return true;
		}

		if (this.normalizePromptForCompare(snapshot) === this.normalizePromptForCompare(persistedPrompt)) {
			return false;
		}

		const pendingAiEnrichment = this.getPendingPromptAiEnrichmentState(snapshot);
		if (!pendingAiEnrichment) {
			return true;
		}

		const snapshotForCompare: Prompt = JSON.parse(JSON.stringify(snapshot));
		const persistedForCompare: Prompt = JSON.parse(JSON.stringify(persistedPrompt));
		const content = snapshotForCompare.content || '';

		if (pendingAiEnrichment.title) {
			const snapshotUsesFallbackTitle = !snapshotForCompare.title
				|| (content && EditorPanelManager.isTitleFallback(snapshotForCompare.title, content));
			if (snapshotUsesFallbackTitle) {
				snapshotForCompare.title = '';
				persistedForCompare.title = '';
			}
		}

		if (pendingAiEnrichment.description) {
			const snapshotUsesFallbackDescription = !snapshotForCompare.description
				|| (content && EditorPanelManager.isDescriptionFallback(snapshotForCompare.description, content));
			if (snapshotUsesFallbackDescription) {
				snapshotForCompare.description = '';
				persistedForCompare.description = '';
			}
		}

		return this.normalizePromptForCompare(snapshotForCompare)
			!== this.normalizePromptForCompare(persistedForCompare);
	}

	private isStalePromptMessage(
		currentPrompt: Pick<Prompt, 'id' | 'promptUuid'>,
		incomingPrompt?: Partial<Pick<Prompt, 'id' | 'promptUuid'>> | null,
		incomingPromptId?: string,
	): boolean {
		const currentPromptUuid = (currentPrompt.promptUuid || '').trim();
		const incomingPromptUuid = (incomingPrompt?.promptUuid || '').trim();
		if (currentPromptUuid && incomingPromptUuid && currentPromptUuid !== incomingPromptUuid) {
			return true;
		}

		const currentPromptId = (currentPrompt.id || '').trim();
		const normalizedIncomingPromptId = (incomingPromptId || incomingPrompt?.id || '').trim();
		if (currentPromptId && normalizedIncomingPromptId && currentPromptId !== normalizedIncomingPromptId) {
			return true;
		}

		return false;
	}

	/** Только уже принятые снимки той же формы могут следовать за успешным локальным переносом. */
	private async saveEditorPrompt(
		prompt: Prompt, sourceId: string | undefined, options: Parameters<StorageService['savePrompt']>[1] = {},
		form?: EditorFormSave,
	): Promise<Prompt> {
		const saved = await this.storageService.savePrompt(prompt, { ...options, previousId: sourceId });
		if (form && this.panelPromptRefs.get(form.panelKey) === form.owner) {
			this.confirmReportEdit(form.owner, form.reportBase, form.snapshot.report, saved.report);
			const recoveryKey = this.getRecoveryKey(form.owner);
			if (recoveryKey) { this.recoveryDrafts.delete(recoveryKey); }
			const revision = form.observed?.revision || 0;
			this.rememberEditorFolder(form.owner, sourceId || '', form.snapshot, saved, false, form.folderIdOnly, revision);
			this.retainFormBaseline(form.owner, form.snapshot, saved, revision);
		}
		for (const queued of this.queuedEditorSaves) {
			const from = queued.movedTo || queued.snapshot;
			if (from.id !== (sourceId || '') || from.promptUuid !== saved.promptUuid) { continue; }
			if (form?.owner === queued.owner && form.reportBase !== saved.report && form.snapshot.report === saved.report
				&& queued.reportBase === form.reportBase && (!queued.statusEdits || queued.snapshot.report !== queued.reportBase)) {
				queued.reportBase = saved.report;
			}
			if (form?.panelKey === queued.panelKey && !queued.statusEdits) {
				// Возврат к исходному тексту виден при сравнении с предыдущим успешно принятым снимком.
				queued.base = form.statusEdits ? { ...queued.base, ...form.statusEdits } : form.snapshot;
				if (!form.statusEdits) { queued.baseRevision = form.observed?.revision || 0; }
			}
			if (queued.movedTo || saved.id !== from.id) {
				queued.movedTo = structuredClone(saved);
			}
		}
		return saved;
	}

	/** Смена папки сохраняет основание незаписанного отчёта. Успешная запись позволяет продолжить ввод от новой версии. */
	private confirmReportEdit(owner: Prompt, base: string, submitted: string, saved: string): void {
		const edit = this.localReportEdits.get(owner);
		if (!edit || edit.base !== base || submitted !== saved) { return; }
		if (edit.value === saved) { this.localReportEdits.delete(owner); }
		else { this.localReportEdits.set(owner, { base: saved, value: edit.value }); }
	}

	/** Фиксирует версию отчёта, с которой начался редактируемый пользователем текст. */
	private recordReportEdit(owner: Prompt, base: string, value: string): string {
		const previous = this.localReportEdits.get(owner);
		const start = previous?.base ?? base;
		if (previous || value !== start) { this.localReportEdits.set(owner, { base: start, value }); }
		return start;
	}

	/** До подтверждения доставки база формы сохраняет значения, которые были доступны пользователю. */
	private retainFormBaseline(owner: Prompt, visible: Prompt, saved: Prompt, submittedRevision?: number): void {
		const observed = this.observedEditorFields.get(owner);
		const changed = diffPromptFormSyncFields(visible, saved);
		if (!changed.length && (!observed || submittedRevision === undefined)) { return; }
		const revision = observed?.revision || 0;
		const fields = new Map(observed?.fields);
		for (const field of changed) {
			if (!fields.has(field)) { fields.set(field, { revision, value: visible[field], formValue: visible[field] }); }
		}
		if (submittedRevision !== undefined) {
			for (const [key, entry] of fields) {
				if (entry.revision <= submittedRevision) { fields.set(key, { ...entry, formValue: visible[key] }); }
			}
		}
		this.observedEditorFields.set(owner, { revision, fields });
	}

	/** Находит правки формы, включая очистку необязательных полей. Проверка в editorPanelManager.test.ts. */
	private getEditorFormEdits(base: Prompt, next: Prompt): Partial<Prompt> {
		const keys = Object.keys({ ...base, ...next }) as Array<keyof Prompt>;
		const changed = keys.filter(key => !isDeepStrictEqual(base[key], next[key]));
		return Object.fromEntries(changed.map(key => [key, next[key]]));
	}

	/** Объединяет правки формы с последней успешной записью после переноса папки. */
	private rebaseEditorForm(base: Prompt, snapshot: Prompt, saved: Prompt, statusEdits?: Partial<Prompt>): Prompt {
		const edits = statusEdits ?? this.getEditorFormEdits(base, snapshot);
		return { ...saved, ...edits, id: saved.id, promptUuid: saved.promptUuid, updatedAt: saved.updatedAt };
	}

	/** Запоминает фактически завершённый перенос. Пустое имя обозначает исходный черновик. */
	private rememberEditorFolder(owner: Prompt, sourceId: string, base: Prompt, saved: Prompt, generatedTitle = false, folderIdOnly = false, revision = 0): void {
		if (owner.promptUuid !== saved.promptUuid || base.promptUuid !== saved.promptUuid
			|| (owner.id !== sourceId && owner.id !== saved.id)) { return; }
		let pending = this.pendingEditorFolders.get(owner);
		if (!pending) {
			if (sourceId === saved.id) { return; }
			pending = { saved, sources: new Map() };
			this.pendingEditorFolders.set(owner, pending);
		} else if (pending.saved.id !== sourceId) { return; }
		if (sourceId !== saved.id) {
			pending.sources.set(sourceId, { base, revision, previousAutoTitle: generatedTitle ? base.title : undefined });
		}
		const source = pending.sources.get(folderIdOnly ? '' : base.id);
		if (source && !generatedTitle) {
			source.base = base;
			source.revision = revision;
			if (base.title && base.title !== source.previousAutoTitle) { delete source.previousAutoTitle; }
		}
		pending.sources.delete(saved.id);
		pending.saved = saved;
	}

	/** Перенаправляет сообщения только своей формы и только по записанной цепочке локальных переименований. */
	private matchPendingEditorFolder(owner: Prompt, incoming: Prompt | undefined, panelKey: string, bootId?: string, folderIdOnly = false) {
		const pending = this.pendingEditorFolders.get(owner);
		if (!pending || !incoming || incoming.promptUuid !== pending.saved.promptUuid) { return undefined; }
		const samePage = Boolean(bootId && bootId === this.panelBootIds.get(panelKey));
		if (bootId && !samePage) { return undefined; }
		if (incoming.id === pending.saved.id && !folderIdOnly) {
			this.pendingEditorFolders.delete(owner);
			return undefined;
		}
		if ((incoming.id && !samePage) || (owner.id !== pending.saved.id && !pending.sources.has(owner.id))) { return undefined; }
		return this.resolvePendingFolderFields(pending, incoming, folderIdOnly, this.observedEditorFields.get(owner));
	}

	/** Включает в основу только внешние значения, доставленные до данного сообщения формы. */
	private withObservedFields(base: Prompt, revision: number | undefined, observed?: ObservedEditorFields): Prompt {
		if (!observed || (revision !== undefined && observed.revision <= revision)) { return base; }
		const changes = [...observed.fields].filter(([, entry]) => revision === undefined || entry.revision > revision);
		return { ...base, ...Object.fromEntries(changes.map(([field, entry]) => [field, revision === undefined ? entry.formValue : entry.value])) };
	}

	/** Сопоставляет основу полей с уже записанным переносом, не подтверждая получение данных страницей. */
	private resolvePendingFolderFields(pending: PendingEditorFolders, incoming: Prompt, folderIdOnly = false, observed?: ObservedEditorFields) {
		const origin = pending.sources.get(incoming.id);
		if (incoming.promptUuid !== pending.saved.promptUuid || (!origin && incoming.id !== pending.saved.id)) { return undefined; }
		const source = folderIdOnly ? pending.sources.get('') || origin : origin;
		if (!source) { return undefined; }
		// Раннее подтверждение передаёт только ID. Заголовок автоматически заполнит последующий ответ.
		const autoTitle = origin?.previousAutoTitle ?? source.previousAutoTitle;
		const keepAutoTitle = autoTitle !== undefined && (!incoming.title || incoming.title === autoTitle);
		const visible = this.withObservedFields(source.base, source.revision, observed);
		const base = keepAutoTitle ? { ...visible, title: incoming.title } : visible;
		return { base, saved: pending.saved, keepAutoTitle };
	}

	/** Для записи исходным остаётся id приславшей снимок формы, даже после смены открытого промпта. */
	private async resolvePromptSaveBase(currentPrompt: Prompt, incoming: Prompt, detached: boolean): Promise<Prompt> {
		if (!incoming.id) {
			if (currentPrompt.id && currentPrompt.promptUuid === incoming.promptUuid) {
				throw new Error('Промпт уже сохранён. Откройте актуальную версию перед сохранением.');
			}
			return detached ? incoming : currentPrompt;
		}
		if (!detached) { return currentPrompt; }
		const source = await this.storageService.getPrompt(incoming.id);
		if (!source || (incoming.promptUuid && source.promptUuid !== incoming.promptUuid)) {
			throw new Error('Каталог промпта изменился. Откройте актуальную версию перед сохранением.');
		}
		return source;
	}

	private async refreshReportBindingFromDisk(panelKey: string): Promise<ReportBindingSnapshot | null> {
		const binding = this.reportEditorByPanelKey.get(panelKey);
		if (!binding) {
			return null;
		}

		let currentMtime: number | null = null;
		try {
			const stat = await vscode.workspace.fs.stat(binding.uri);
			currentMtime = typeof stat.mtime === 'number' ? stat.mtime : null;
		} catch {
			currentMtime = null;
		}

		if (binding.lastModifiedMs !== currentMtime) {
			await this.syncPromptReportFromFileUri(binding.uri);
		}

		const updatedBinding = this.reportEditorByPanelKey.get(panelKey);
		if (!updatedBinding) {
			return { content: '', lastModifiedMs: currentMtime };
		}

		return {
			content: updatedBinding.lastSyncedContent,
			lastModifiedMs: updatedBinding.lastModifiedMs,
		};
	}

	private getReportBindingSnapshot(panelKey: string | undefined): ReportBindingSnapshot | null {
		if (!panelKey) {
			return null;
		}

		const binding = this.reportEditorByPanelKey.get(panelKey);
		if (!binding) {
			return null;
		}

		return {
			content: binding.lastSyncedContent,
			lastModifiedMs: binding.lastModifiedMs,
		};
	}

	private async guardReportOverwriteBeforeSave(
		panelKey: string | undefined,
		promptToSave: Prompt,
		baseSnapshot: Prompt | null,
		preloadedBindingState?: ReportBindingSnapshot | null,
		edit?: { base: string; value: string },
	): Promise<void> {
		if (!panelKey || !baseSnapshot || !promptToSave.id) {
			return;
		}

		const bindingState = preloadedBindingState !== undefined
			? preloadedBindingState
			: await this.refreshReportBindingFromDisk(panelKey);
		if (!bindingState) {
			return;
		}

		const baseReport = edit?.base ?? (baseSnapshot.report || '');
		const localReport = edit?.value ?? (promptToSave.report || '');
		const externalReport = bindingState.content || '';
		const localChanged = localReport !== baseReport;
		const externalChanged = externalReport !== baseReport;

		if (!externalChanged) {
			return;
		}

		if (!localChanged) {
			promptToSave.report = externalReport;
			return;
		}

		if (localReport !== externalReport) {
			throw new Error('REPORT_CONFLICT');
		}
	}

	private async reconcileReportWithExtensionState(
		panelKey: string | undefined,
		promptToSave: Prompt,
		currentPrompt: Prompt,
		preloadedBindingState?: ReportBindingSnapshot | null,
	): Promise<void> {
		if (!panelKey) {
			return;
		}

		const bindingState = preloadedBindingState !== undefined
			? preloadedBindingState
			: await this.refreshReportBindingFromDisk(panelKey);
		const diskReport = bindingState?.content;
		const extensionReport = this.panelPromptRefs.get(panelKey)?.report ?? currentPrompt.report;
		const nextReport = promptToSave.report || '';
		const hasLocalReportChange = nextReport !== (extensionReport || '');

		if (!diskReport) {
			return;
		}

		if (!hasLocalReportChange && extensionReport === diskReport && nextReport !== diskReport) {
			promptToSave.report = diskReport;
		}
	}

	private enqueueReportPersist(targetPromptId: string, task: () => Promise<Prompt | null>): Promise<Prompt | null> {
		const previousTask = this.pendingReportPersistByPromptId.get(targetPromptId) || Promise.resolve(null);
		const nextTask = previousTask
			.catch(() => null)
			.then(task)
			.finally(() => {
				if (this.pendingReportPersistByPromptId.get(targetPromptId) === nextTask) {
					this.pendingReportPersistByPromptId.delete(targetPromptId);
				}
			});

		this.pendingReportPersistByPromptId.set(targetPromptId, nextTask);
		return nextTask;
	}

	private async awaitPendingReportPersist(promptId?: string): Promise<void> {
		const normalizedPromptId = (promptId || '').trim();
		if (!normalizedPromptId) {
			return;
		}

		const pendingTask = this.pendingReportPersistByPromptId.get(normalizedPromptId);
		if (!pendingTask) {
			return;
		}

		await pendingTask.catch(() => null);
	}

	private async persistEditorSnapshot(
		snapshot: Prompt, baseSnapshot?: Prompt | null, panelKey?: string, reason: 'switch' | 'close' = 'switch',
	): Promise<Prompt | null> {
		let promptToSave: Prompt = structuredClone(snapshot);
		const saveStateId = (promptToSave.id || '__new__').trim() || '__new__';
		const owner = panelKey ? this.panelPromptRefs.get(panelKey) : undefined;
		const reportEdit = owner && this.localReportEdits.get(owner)
			|| (baseSnapshot ? { base: baseSnapshot.report || '', value: snapshot.report || '' } : undefined);
		await this.awaitPendingReportPersist(promptToSave.id);

		/** Регистрируем снимок в очереди сохранений для доступа из openPromptInternal */
		const operationId = crypto.randomUUID();
		let switchSaveQueueResolve: (value: Prompt | null) => void;
		const switchSaveQueuePromise = new Promise<Prompt | null>(resolve => { switchSaveQueueResolve = resolve; });
		const switchSaveQueueKey = buildSaveQueueKey(promptToSave.promptUuid, promptToSave.id);
		let finalSwitchSaveQueueKey = switchSaveQueueKey;
		const switchQueueEntry: PendingSaveEntry = {
			snapshot: promptToSave,
			promise: switchSaveQueuePromise,
			operationId,
		};
		this.setPendingSaveEntry(switchSaveQueueKey, switchQueueEntry);


		const switchSaveTask = this.enqueuePromptSaveOperation(promptToSave, async () => {
			this._onDidSaveStateChange.fire({ id: saveStateId, promptUuid: promptToSave.promptUuid, saving: true });
			try {
				// Разницу формы накладываем на актуальное содержимое именно её исходной папки.
				const pending = owner && this.pendingEditorFolders.get(owner);
				const moved = pending && pending.saved.id !== snapshot.id ? this.resolvePendingFolderFields(pending, snapshot) : undefined;
				if (moved) {
					promptToSave = this.rebaseEditorForm(moved.base, snapshot, moved.saved);
				}
				const base = moved?.saved || baseSnapshot;
				const previousPromptId = promptToSave.id || undefined;
				const existingPrompt = previousPromptId ? await this.storageService.getPrompt(previousPromptId) : null;
				const canRebase = existingPrompt && base && base.id === previousPromptId && base.promptUuid === snapshot.promptUuid;
				if (canRebase) {
					if (existingPrompt.promptUuid !== snapshot.promptUuid || Boolean(existingPrompt.archived) !== Boolean(snapshot.archived)) {
						throw new Error('Каталог промпта изменился. Откройте актуальную версию перед сохранением.');
					}
					promptToSave = this.rebaseEditorForm(base, promptToSave, existingPrompt);
				}
				const aiEnrichmentPlan = this.resolvePromptAiEnrichmentPlan(promptToSave, base || snapshot);
				this.applyPromptFallbacksForPendingAiEnrichment(promptToSave, aiEnrichmentPlan);
				await this.ensurePromptIdMatchesTitle(promptToSave, previousPromptId);
				await this.guardReportOverwriteBeforeSave(panelKey, promptToSave, base || null, undefined, reportEdit);
				this.mergePersistedPromptStateBeforeSave(promptToSave, existingPrompt, base || null);

				const savedPrompt = await this.saveEditorPrompt(promptToSave, previousPromptId, {
					historyReason: reason === 'close' ? 'system' : 'switch', forceHistory: reason === 'switch',
					formEdits: canRebase ? this.getEditorFormEdits(existingPrompt, promptToSave) : undefined,
					reportEdit: previousPromptId ? reportEdit : undefined,
				});
				if (owner && reportEdit) { this.confirmReportEdit(owner, reportEdit.base, reportEdit.value, savedPrompt.report); }

				/** Обновляем ключ очереди если id изменился (переименование) и резолвим промис */
				const updatedSwitchKey = buildSaveQueueKey(savedPrompt.promptUuid, savedPrompt.id);
				finalSwitchSaveQueueKey = updatedSwitchKey;
				this.movePendingSaveEntry(switchSaveQueueKey, updatedSwitchKey, {
					snapshot: savedPrompt,
					promise: switchSaveQueuePromise,
					operationId,
				});
				switchSaveQueueResolve!(savedPrompt);

				if (aiEnrichmentPlan.needsAiEnrichment) {
					void this.scheduleBackgroundAiEnrichment(
						savedPrompt.id,
						savedPrompt.promptUuid,
						savedPrompt.content,
						aiEnrichmentPlan.needsTitle,
						aiEnrichmentPlan.needsDescription,
						panelKey || SINGLE_EDITOR_PANEL_KEY,
					);
				}
				this._onDidSaveStateChange.fire({ id: saveStateId, promptUuid: promptToSave.promptUuid, saving: false });
				if (savedPrompt.id && savedPrompt.id !== saveStateId) {
					this._onDidSaveStateChange.fire({ id: savedPrompt.id, promptUuid: savedPrompt.promptUuid, saving: false });
				}
				return savedPrompt;
			} catch (error) {
				switchSaveQueueResolve!(null);
				this._onDidSaveStateChange.fire({ id: saveStateId, promptUuid: promptToSave.promptUuid, saving: false });
				throw error;
			} finally {
				/** Очистка очереди: удаляем только свою запись, не задевая более новые операции */
				this.clearPendingSaveEntry(switchSaveQueueKey, operationId);
				if (finalSwitchSaveQueueKey !== switchSaveQueueKey) {
					this.clearPendingSaveEntry(finalSwitchSaveQueueKey, operationId);
				}
			}
		});

		return await switchSaveTask;
	}

	constructor(
		private readonly extensionUri: vscode.Uri,
		private readonly storageService: StorageService,
		private readonly aiService: AiService,
		private readonly workspaceService: WorkspaceService,
		private readonly gitService: GitService,
		private readonly stateService: StateService,
		private readonly promptVoiceService: PromptVoiceService,
		private readonly promptDashboardService: PromptDashboardService,
		private readonly dockerContainersService: DockerContainersService,
		private readonly getChatMemoryInstructionService?: () => ChatMemoryInstructionService | undefined | Promise<ChatMemoryInstructionService | undefined>,
		private readonly getCodeMapChatInstructionService?: () => CodeMapChatInstructionService | undefined | Promise<CodeMapChatInstructionService | undefined>,
		private readonly customGroupsService?: CustomGroupsService,
		private readonly copilotCodexSessionService: Pick<CopilotCodexSessionService, 'prepare'> = new CopilotCodexSessionService(),
		private readonly whenProvidersReady?: () => Promise<boolean>,
		private readonly whenGitReady?: () => Promise<boolean>,
	) {
		this.promptDashboardLayoutsState = this.stateService.getPromptDashboardLayouts();
		this.promptDashboardHiddenSections = this.stateService.getPromptDashboardPreferences()?.hiddenSections ?? [];

		this.contentSyncDisposables.push(
			this.storageService.onDidPromptDailyTimeChange(() => {
				this.schedulePromptDashboardActivityAfterDailyTimeChange();
			}),
			vscode.window.onDidChangeActiveTextEditor(() => {
				if (this.pendingGlobalAgentContextSync !== null) {
					this.scheduleGlobalAgentContextSync(this.pendingGlobalAgentContextSync);
				}
			}),
			vscode.window.tabGroups.onDidChangeTabs((event) => {
				const hasPromptEditorTabChange = [...event.opened, ...event.changed]
					.some(tab => this.isPromptEditorTab(tab));
				if (hasPromptEditorTabChange || this.getPromptEditorTabs().length > 1) {
					this.schedulePromptEditorTabCleanup();
				}
			}),
			vscode.workspace.onDidChangeConfiguration((event) => {
				if (event.affectsConfiguration('promptManager.dashboardPreferences.quickCommands.items')) {
					this.stateService.observeQuickCommandListChange();
				}
				if (PROMPT_UI_SETTING_KEYS.some(key => event.affectsConfiguration(`promptManager.${key}`))) {
					void this.broadcastPromptUiSettings();
				}
				if (
					!event.affectsConfiguration('promptManager.editor.globalContextUrl')
					&& !event.affectsConfiguration('promptManager.editor.autoLoadContext')
				) {
					return;
				}

				this.broadcastGlobalContextState();
			}),
			vscode.workspace.onDidChangeTextDocument((event) => {
				void this.syncPromptContentFromEditorDocument(event.document);
				if (this.panelKeyByReportEditorUri.has(event.document.uri.toString())) {
					void this.syncPromptReportFromDocument(event.document);
				}
			}),
			vscode.workspace.onDidSaveTextDocument((document) => {
				void this.syncPromptContentFromEditorDocument(document);
				if (this.panelKeyByReportEditorUri.has(document.uri.toString())) {
					void this.syncPromptReportFromDocument(document);
				}
				if (this.isProjectInstructionsUri(document.uri)) {
					void this.normalizeSavedProjectInstructions(document);
				}
				void this.handleContentEditorSaved(document);
			}),
			vscode.workspace.onDidCloseTextDocument((document) => {
				void this.handleContentEditorClosed(document);
			})
		);

		this.schedulePromptEditorTabCleanup();

		const reportWatcher = vscode.workspace.createFileSystemWatcher(
			new vscode.RelativePattern(this.storageService.getStorageDirectoryPath(), '**/report.txt')
		);
		this.contentSyncDisposables.push(
			reportWatcher,
			reportWatcher.onDidCreate((uri) => {
				void this.syncPromptReportFromFileUri(uri);
			}),
			reportWatcher.onDidChange((uri) => {
				void this.syncPromptReportFromFileUri(uri);
			}),
			reportWatcher.onDidDelete((uri) => {
				void this.syncPromptReportFromFileUri(uri, '');
			})
		);

		const projectInstructionsWatcher = vscode.workspace.createFileSystemWatcher(
			new vscode.RelativePattern(this.storageService.getStorageDirectoryPath(), 'chat-memory/project.instructions.md')
		);
		this.contentSyncDisposables.push(
			projectInstructionsWatcher,
			projectInstructionsWatcher.onDidCreate(() => {
				void this.broadcastProjectInstructionsState();
			}),
			projectInstructionsWatcher.onDidChange(() => {
				void this.broadcastProjectInstructionsState();
			}),
			projectInstructionsWatcher.onDidDelete(() => {
				void this.broadcastProjectInstructionsState();
			})
		);

		const agentJsonWatcher = vscode.workspace.createFileSystemWatcher(
			new vscode.RelativePattern(this.storageService.getStorageDirectoryPath(), '**/agent.json')
		);
		const scheduleAgentProgressSync = () => {
			this.scheduleAgentProgressSyncForOpenPanels();
		};
		this.contentSyncDisposables.push(
			agentJsonWatcher,
			agentJsonWatcher.onDidCreate(scheduleAgentProgressSync),
			agentJsonWatcher.onDidChange(scheduleAgentProgressSync),
			agentJsonWatcher.onDidDelete(scheduleAgentProgressSync),
		);
	}

	/** Подключает контроллер быстрых заметок; он создаётся после менеджера, так как использует его методы. */
	setQuickNotesController(controller: QuickNotesHostController): void {
		this.quickNotesController = controller;
	}

	setBashScriptsController(controller: BashScriptsHostController): void {
		this.bashScriptsController = controller;
	}

	/** Каналы открытых редакторов для обновлений самостоятельных виджетов. */
	getEditorChannels(): QuickNotesChannel[] {
		return [...new Set(openPanels.values())].map(panel => ({
			webview: panel.webview,
			post: this.resolvePanelPostMessageCallback(panel),
		}));
	}

	/** Debounce agent.json progress refreshes so rapid agent writes do not spam the webview. */
	private scheduleAgentProgressSyncForOpenPanels(): void {
		if (this.agentProgressSyncTimer) {
			clearTimeout(this.agentProgressSyncTimer);
		}

		this.agentProgressSyncTimer = setTimeout(() => {
			this.agentProgressSyncTimer = null;
			void this.syncAgentProgressForOpenPanels();
		}, PROMPT_AGENT_JSON_SYNC_DEBOUNCE_MS);
		this.agentProgressSyncTimer.unref?.();
	}

	/** Refresh runtime agent progress for every open prompt editor panel. */
	private async syncAgentProgressForOpenPanels(): Promise<void> {
		for (const panelKey of this.panelPromptRefs.keys()) {
			const panel = this.resolveOpenEditorPanel(panelKey);
			if (!panel?.visible) {
				continue;
			}
			await this.syncAgentProgressForPanel(panelKey);
		}
	}

	/** Push only the runtime agent progress patch without replacing the full prompt payload. */
	private async syncAgentProgressForPanel(panelKey: string): Promise<void> {
		const currentPrompt = this.panelPromptRefs.get(panelKey);
		const panel = this.resolveOpenEditorPanel(panelKey);
		const promptId = (currentPrompt?.id || '').trim();
		if (!currentPrompt || !panel || !promptId || promptId === '__new__') {
			return;
		}

		const nextProgress = await this.storageService.readAgentProgress(promptId);
		// Чтение со скрытой вкладки не должно восстанавливать старый промпт после быстрого переключения.
		if (this.resolveOpenEditorPanel(panelKey) !== panel || this.panelPromptRefs.get(panelKey) !== currentPrompt) {
			return;
		}
		const currentProgress = typeof currentPrompt.progress === 'number' && Number.isFinite(currentPrompt.progress)
			? Math.max(0, Math.min(100, Math.round(currentPrompt.progress)))
			: undefined;
		if (currentProgress === nextProgress) {
			return;
		}

		currentPrompt.progress = nextProgress;
		this.setPanelPromptRef(panelKey, currentPrompt);
		const latestSnapshot = this.panelLatestPromptSnapshots.get(panelKey);
		if (latestSnapshot) {
			latestSnapshot.progress = nextProgress;
			this.panelLatestPromptSnapshots.set(panelKey, latestSnapshot);
		}

		await panel.webview.postMessage({
			type: 'promptAgentProgress',
			promptId,
			promptUuid: (currentPrompt.promptUuid || '').trim() || undefined,
			progress: nextProgress,
		} satisfies ExtensionToWebviewMessage);
	}

	private shouldCaptureAgentFinalResponse(): boolean {
		return vscode.workspace
			.getConfiguration('promptManager')
			.get<boolean>('captureAgentFinalResponse', false) === true;
	}

	private ensureContentEditorBinding(panelKey: string, prompt: Prompt): void {
		if (!prompt.id) {
			this.clearContentEditorBinding(panelKey);
			return;
		}

		const fileUri = this.storageService.getPromptMarkdownUri(prompt.id);
		const fileUriKey = fileUri.toString();
		const openDocument = vscode.workspace.textDocuments.find(d => d.uri.toString() === fileUriKey);
		const actualContent = openDocument ? openDocument.getText() : prompt.content;

		const existingBinding = this.contentEditorByPanelKey.get(panelKey);
		if (existingBinding && existingBinding.uri.toString() !== fileUriKey) {
			this.panelKeyByContentEditorUri.delete(existingBinding.uri.toString());
		}

		this.contentEditorByPanelKey.set(panelKey, {
			uri: fileUri,
			lastSyncedContent: actualContent,
		});
		this.panelKeyByContentEditorUri.set(fileUriKey, panelKey);
		this.contentEditorLastActivityByPanelKey.set(panelKey, Date.now());

		if (prompt.content !== actualContent) {
			prompt.content = actualContent;
		}
	}

	private ensureReportEditorBinding(panelKey: string, prompt: Prompt): void {
		if (!prompt.id) {
			this.clearReportEditorBinding(panelKey);
			return;
		}

		const fileUri = this.storageService.getPromptReportUri(prompt.id);
		const fileUriKey = fileUri.toString();
		const openDocument = vscode.workspace.textDocuments.find(d => d.uri.toString() === fileUriKey);
		const actualContent = openDocument ? openDocument.getText() : prompt.report;

		const existingBinding = this.reportEditorByPanelKey.get(panelKey);
		if (existingBinding && existingBinding.uri.toString() !== fileUriKey) {
			this.panelKeyByReportEditorUri.delete(existingBinding.uri.toString());
		}

		this.reportEditorByPanelKey.set(panelKey, {
			uri: fileUri,
			lastSyncedContent: actualContent,
			lastModifiedMs: null,
		});
		this.panelKeyByReportEditorUri.set(fileUriKey, panelKey);

		if (prompt.report !== actualContent) {
			prompt.report = actualContent;
		}
	}

	private rebindContentEditorPanelKey(oldKey: string, newKey: string): void {
		const binding = this.contentEditorByPanelKey.get(oldKey);
		if (!binding) {
			return;
		}
		this.contentEditorByPanelKey.delete(oldKey);
		this.contentEditorByPanelKey.set(newKey, binding);
		this.panelKeyByContentEditorUri.set(binding.uri.toString(), newKey);
	}

	private rebindReportEditorPanelKey(oldKey: string, newKey: string): void {
		const binding = this.reportEditorByPanelKey.get(oldKey);
		if (!binding) {
			return;
		}
		this.reportEditorByPanelKey.delete(oldKey);
		this.reportEditorByPanelKey.set(newKey, binding);
		this.panelKeyByReportEditorUri.set(binding.uri.toString(), newKey);
	}

	private getAllowedBranchesSetting(): string[] {
		return GitService.getConfiguredAllowedBranches();
	}

	private getTrackedBranchesSetting(): string[] {
		const trackedBranches = getCodeMapSettings().trackedBranches
			.map(branch => branch.trim())
			.filter(Boolean);

		if (trackedBranches.length > 0) {
			return Array.from(new Set(trackedBranches));
		}

		return this.getAllowedBranchesSetting();
	}

	private getGitOverlayExcludedPathsSetting(): string[] {
		return getCodeMapSettings().excludedPaths
			.map(item => item.trim())
			.filter(Boolean);
	}

	private getGitOverlayOtherProjectsExcludedPathsSetting(): string[] {
		try {
			return normalizeGitOverlayOtherProjectsExcludedPaths(
				vscode.workspace
					.getConfiguration('promptManager.gitOverlay')
					.get<string[]>('otherProjectsExcludedPaths', []) ?? [],
			);
		} catch {
			return [];
		}
	}

	private resolveGitOverlaySessionProjectNames(projects: string[]): string[] {
		const normalizedProjects = (projects || []).map(project => project.trim()).filter(Boolean);
		return normalizedProjects.length > 0
			? this.resolveVisibleWorkspaceProjects(normalizedProjects, false)
			: this.workspaceService.getWorkspaceFolders();
	}

	private resolveGitOverlayProjectRelativePath(targetPath: string, projectRootPath: string): string | null {
		const normalizedTargetPath = path.resolve(targetPath);
		const normalizedProjectRootPath = path.resolve(projectRootPath);
		const relativePath = path.relative(normalizedProjectRootPath, normalizedTargetPath);
		if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
			return null;
		}

		return relativePath.replace(/\\/g, '/');
	}

	/** Определяет, к какому проекту overlay относится изменённый путь и входит ли он в selected scope. */
	private resolveGitOverlaySessionPathMatch(
		session: GitOverlaySession,
		targetPath: string,
	): { projectName: string; relativePath: string; selected: boolean } | null {
		const projectPaths = this.workspaceService.getWorkspaceFolderPaths();
		const selectedProjectNameSet = new Set(this.resolveGitOverlaySessionProjectNames(session.selectedProjects));
		for (const projectName of this.resolveGitOverlaySessionProjectNames(session.snapshotProjects)) {
			const projectRootPath = projectPaths.get(projectName);
			if (!projectRootPath) {
				continue;
			}

			const relativePath = this.resolveGitOverlayProjectRelativePath(targetPath, projectRootPath);
			if (relativePath === null) {
				continue;
			}

			return {
				projectName,
				relativePath,
				selected: selectedProjectNameSet.has(projectName),
			};
		}

		return null;
	}

	private doesGitOverlayPathMatchSessionProjects(session: GitOverlaySession, targetPath: string): boolean {
		return this.resolveGitOverlaySessionPathMatch(session, targetPath) !== null;
	}

	private shouldIgnoreGitOverlaySessionFileChange(session: GitOverlaySession, changedPath: string): boolean {
		const pathMatch = this.resolveGitOverlaySessionPathMatch(session, changedPath);
		if (!pathMatch) {
			return true;
		}

		return shouldIgnoreRealtimeRefreshPath(pathMatch.relativePath, this.getGitOverlayExcludedPathsSetting());
	}

	private getGitOverlayTrackedBranchPreference(): string {
		return this.stateService.getGitOverlayTrackedBranchPreference();
	}

	private getGitOverlayTrackedBranchesByProjectPreference(): Record<string, string> {
		return this.stateService.getGitOverlayTrackedBranchesByProjectPreference();
	}

	private normalizeGitOverlayTrackedBranchesByProject(value?: Record<string, string>): Record<string, string> {
		const result: Record<string, string> = {};
		for (const [project, branch] of Object.entries(value || {})) {
			const normalizedProject = project.trim();
			const normalizedBranch = typeof branch === 'string' ? branch.trim() : '';
			if (!normalizedProject || !normalizedBranch) {
				continue;
			}
			result[normalizedProject] = normalizedBranch;
		}
		return result;
	}

	private resolveGitOverlayTrackedBranchSelections(
		projects: string[],
		trackedBranchesByProject?: Record<string, string>,
		fallbackTrackedBranch: string = '',
	): Record<string, string> {
		const normalizedSelections = this.normalizeGitOverlayTrackedBranchesByProject(trackedBranchesByProject);
		const normalizedFallbackTrackedBranch = (fallbackTrackedBranch || '').trim();
		const result: Record<string, string> = {};

		for (const project of projects) {
			const normalizedProject = project.trim();
			if (!normalizedProject) {
				continue;
			}

			const resolvedBranch = (normalizedSelections[normalizedProject] || '').trim() || normalizedFallbackTrackedBranch;
			if (!resolvedBranch) {
				continue;
			}

			result[normalizedProject] = resolvedBranch;
		}

		return result;
	}

	private resolveGitOverlaySingleTrackedBranch(trackedBranchSelections: Record<string, string>): string {
		const uniqueBranches = Array.from(new Set(
			Object.values(trackedBranchSelections)
				.map(branch => branch.trim())
				.filter(Boolean),
		));

		return uniqueBranches.length === 1 ? uniqueBranches[0] : '';
	}

	private describeGitOverlayTrackedBranchSelections(trackedBranchSelections: Record<string, string>): string {
		return Object.entries(trackedBranchSelections)
			.map(([project, branch]) => `${project}: ${branch}`)
			.join('\n');
	}

	private async getStartChatTrackedBranchMismatches(prompt: Prompt): Promise<Array<{ project: string; currentBranch: string }>> {
		const promptBranch = (prompt.branch || '').trim();
		const projectNames = this.resolveVisibleWorkspaceProjects(prompt.projects || [], false);
		if (!promptBranch || projectNames.length === 0) {
			return [];
		}

		const paths = this.workspaceService.getWorkspaceFolderPaths();
		return this.gitService.getBranchMismatches(
			paths,
			projectNames,
			promptBranch,
			this.getTrackedBranchesSetting(),
		);
	}

	private resolveGitOverlayProjects(requestedProjects: string[], currentPrompt: Prompt): string[] {
		const normalizedRequested = (requestedProjects || []).map(project => project.trim()).filter(Boolean);
		if (normalizedRequested.length > 0) {
			return this.resolveVisibleWorkspaceProjects(normalizedRequested, false);
		}

		const promptProjects = (currentPrompt.projects || []).map(project => project.trim()).filter(Boolean);
		if (promptProjects.length > 0) {
			return this.resolveVisibleWorkspaceProjects(promptProjects, false);
		}

		return this.workspaceService.getWorkspaceFolders();
	}

	/** Для snapshot-а Git Flow всегда добавляем workspace-проекты сверх выбранных. */
	private resolveGitOverlaySnapshotProjects(requestedProjects: string[], currentPrompt: Prompt): string[] {
		return resolveGitOverlaySnapshotProjectScope(
			this.resolveGitOverlayProjects(requestedProjects, currentPrompt),
			this.workspaceService.getWorkspaceFolders(),
		);
	}

	private resolveGitOverlayPromptBranch(requestedBranch: string | undefined, currentPrompt: Prompt): string {
		return (requestedBranch || currentPrompt.branch || '').trim();
	}

	/** Находит активную overlay-сессию по postMessage callback текущей панели. */
	private resolveGitOverlaySessionByPostMessage(
		postMessage: (message: ExtensionToWebviewMessage) => void,
	): GitOverlaySession | null {
		for (const session of this.gitOverlaySessions.values()) {
			if (this.isGitOverlaySessionPostMessageMatch(session, postMessage)) {
				return session;
			}
		}

		return null;
	}

	/** Сопоставляет callback c текущей панельной overlay-сессией даже после промежуточных visibility sync. */
	private isGitOverlaySessionPostMessageMatch(
		session: GitOverlaySession,
		postMessage: (message: ExtensionToWebviewMessage) => void,
	): boolean {
		if (session.postMessage === postMessage) {
			return true;
		}

		return (session.postMessageHistory || []).includes(postMessage);
	}

	/** Запоминает несколько последних postMessage callbacks одной панели для async snapshot lifecycle. */
	private rememberGitOverlaySessionPostMessage(
		session: GitOverlaySession,
		postMessage: (message: ExtensionToWebviewMessage) => void,
	): void {
		const nextHistory: Array<(message: ExtensionToWebviewMessage) => void> = [];
		for (const candidate of [postMessage, session.postMessage, ...(session.postMessageHistory || [])]) {
			if (nextHistory.includes(candidate)) {
				continue;
			}
			nextHistory.push(candidate);
			if (nextHistory.length >= GIT_OVERLAY_POST_MESSAGE_HISTORY_LIMIT) {
				break;
			}
		}

		session.postMessage = postMessage;
		session.postMessageHistory = nextHistory;
	}

	/** Проверяет, что фоновый snapshot всё ещё относится к актуальной overlay-сессии. */
	private canPostGitOverlaySessionSnapshotUpdate(
		postMessage: (message: ExtensionToWebviewMessage) => void,
		snapshotVersion: number,
	): boolean {
		const session = this.resolveGitOverlaySessionByPostMessage(postMessage);
		return Boolean(session && session.active && session.snapshotVersion === snapshotVersion);
	}

	/** Дозагружает соседние проекты после основного selected-project snapshot. */
	private async postGitOverlayOtherProjectsSnapshot(
		postMessage: (message: ExtensionToWebviewMessage) => void,
		selectedProjects: string[],
		snapshotProjects: string[],
		promptBranch: string,
		snapshotVersion: number,
		metricSource: GitOverlayOtherProjectsMetricSource = 'action',
	): Promise<void> {
		const startedAtMs = Date.now();
		if (snapshotProjects.length <= selectedProjects.length) {
			postMessage({ type: 'gitOverlayOtherProjectsSnapshot', otherProjects: [] });
			this.logGitOverlayTiming('gitOverlay.otherProjectsSnapshot.computed', startedAtMs, {
				source: metricSource,
				selectedProjectCount: selectedProjects.length,
				snapshotProjectCount: snapshotProjects.length,
				otherProjectCount: 0,
			});
			return;
		}

		if (!this.canPostGitOverlaySessionSnapshotUpdate(postMessage, snapshotVersion)) {
			return;
		}

		const paths = this.workspaceService.getWorkspaceFolderPaths();
		const otherProjects = await this.gitService.getGitOverlayOtherProjectsSnapshot(
			paths,
			snapshotProjects,
			selectedProjects,
			promptBranch,
		);

		if (!this.canPostGitOverlaySessionSnapshotUpdate(postMessage, snapshotVersion)) {
			return;
		}

		const filteredSnapshot = applyGitOverlayOtherProjectsExcludedPaths(
			{
				generatedAt: '',
				promptBranch,
				trackedBranches: [],
				projects: [],
				otherProjects,
			},
			selectedProjects,
			this.getGitOverlayOtherProjectsExcludedPathsSetting(),
		);

		postMessage({
			type: 'gitOverlayOtherProjectsSnapshot',
			otherProjects: filteredSnapshot.otherProjects || [],
		});
		const session = this.resolveGitOverlaySessionByPostMessage(postMessage);
		if (session?.lastSnapshot) {
			session.lastSnapshot = {
				...session.lastSnapshot,
				otherProjects: filteredSnapshot.otherProjects || [],
			};
		}
		this.logGitOverlayTiming('gitOverlay.otherProjectsSnapshot.computed', startedAtMs, {
			source: metricSource,
			selectedProjectCount: selectedProjects.length,
			snapshotProjectCount: snapshotProjects.length,
			otherProjectCount: filteredSnapshot.otherProjects?.length || 0,
		});
	}

	/** Запускает lazy snapshot для соседних проектов на следующем tick, чтобы не задерживать первый payload. */
	private scheduleGitOverlayOtherProjectsSnapshot(
		postMessage: (message: ExtensionToWebviewMessage) => void,
		selectedProjects: string[],
		snapshotProjects: string[],
		promptBranch: string,
		snapshotVersion: number,
		metricSource: GitOverlayOtherProjectsMetricSource,
	): void {
		const timer = setTimeout(() => {
			void this.postGitOverlayOtherProjectsSnapshot(
				postMessage,
				selectedProjects,
				snapshotProjects,
				promptBranch,
				snapshotVersion,
				metricSource,
			);
		}, GIT_OVERLAY_OTHER_PROJECTS_DELAY_MS);
		this.unrefBackgroundTimer(timer);
	}

	/** Повторно догружает полный selected snapshot после быстрого initial open summary. */
	private scheduleGitOverlayOpenHydration(
		postMessage: (message: ExtensionToWebviewMessage) => void,
		currentPrompt: Prompt,
		promptBranch: string,
		projects: string[],
	): void {
		const timer = setTimeout(() => {
			const session = this.resolveGitOverlaySessionByPostMessage(postMessage);
			if (!session?.active) {
				return;
			}

			void this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects, {
				metricSource: 'open',
				detailLevel: 'full',
				includeChangeDetails: false,
				includeBranchDetails: false,
				includeReviewState: false,
			}).then((snapshot) => {
				if (!snapshot) {
					return;
				}

				this.postDeferredGitOverlayProjectHydration(
					postMessage,
					currentPrompt,
					promptBranch,
					projects,
					snapshot,
				);
			});
		}, GIT_OVERLAY_OPEN_HYDRATION_DELAY_MS);
		this.unrefBackgroundTimer(timer);
	}

	/** Догружает branch metadata и review state после первого full payload, чтобы open latency не ждала эти git шаги. */
	private postDeferredGitOverlayProjectHydration(
		postMessage: (message: ExtensionToWebviewMessage) => void,
		currentPrompt: Prompt,
		promptBranch: string,
		selectedProjects: string[],
		snapshot: GitOverlaySnapshot,
	): void {
		for (const project of snapshot.projects) {
			void (async () => {
				const normalizedPromptBranch = promptBranch.trim();
				const branchHydrationPromise = project.branchDetailsHydrated === false
					? this.postGitOverlayProjectBranchSnapshot(
						postMessage,
						currentPrompt,
						promptBranch,
						selectedProjects,
						project,
						snapshot.generatedAt,
					)
					: Promise.resolve(project);
				const reviewHydrationPromise = normalizedPromptBranch
					&& project.available
					&& project.currentBranch === normalizedPromptBranch
					&& project.reviewHydrated === false
					? this.postGitOverlayProjectReviewSnapshot(
						postMessage,
						currentPrompt,
						promptBranch,
						selectedProjects,
						project,
						snapshot.generatedAt,
					)
					: Promise.resolve();

				await Promise.all([branchHydrationPromise, reviewHydrationPromise]);
			})();
		}
	}

	/** Догружает только branch metadata поверх уже известного project snapshot без повторного change/review hydrate. */
	private async postGitOverlayProjectBranchSnapshot(
		postMessage: (message: ExtensionToWebviewMessage) => void,
		currentPrompt: Prompt,
		promptBranch: string,
		selectedProjects: string[],
		projectSnapshot: GitOverlayProjectSnapshot,
		snapshotGeneratedAt: string,
	): Promise<GitOverlayProjectSnapshot | null> {
		const normalizedProjectName = projectSnapshot.project.trim();
		const normalizedSnapshotGeneratedAt = snapshotGeneratedAt.trim();
		if (!normalizedProjectName || !normalizedSnapshotGeneratedAt) {
			return null;
		}

		const session = this.resolveGitOverlaySessionByPostMessage(postMessage);
		if (!session?.active) {
			return null;
		}

		const normalizedSelectedProjects = this.resolveGitOverlayProjects(selectedProjects, currentPrompt);
		const snapshotProjects = this.resolveGitOverlaySnapshotProjects(selectedProjects, currentPrompt);
		if (!snapshotProjects.includes(normalizedProjectName)) {
			return null;
		}

		const startedAtMs = Date.now();
		const branchDetails = await this.gitService.getGitOverlayProjectBranchDetails(
			this.workspaceService.getWorkspaceFolderPaths(),
			normalizedProjectName,
			promptBranch,
			this.getTrackedBranchesSetting(),
			projectSnapshot.currentBranch,
		);
		if (!branchDetails) {
			return null;
		}

		if (!this.resolveGitOverlaySessionByPostMessage(postMessage)?.active) {
			return null;
		}

		const branchSnapshot: GitOverlayProjectSnapshot = {
			...projectSnapshot,
			...branchDetails,
			branchDetailsHydrated: true,
		};
		const isSelectedProject = normalizedSelectedProjects.includes(normalizedProjectName);
		const projectSnapshotToPost = isSelectedProject
			? branchSnapshot
			: (applyGitOverlayOtherProjectsExcludedPaths(
				{
					generatedAt: normalizedSnapshotGeneratedAt,
					promptBranch,
					trackedBranches: [],
					projects: [],
					otherProjects: [branchSnapshot],
				},
				normalizedSelectedProjects,
				this.getGitOverlayOtherProjectsExcludedPathsSetting(),
			).otherProjects?.[0] || branchSnapshot);

		postMessage({
			type: 'gitOverlayProjectSnapshot',
			projectSnapshot: projectSnapshotToPost,
			snapshotGeneratedAt: normalizedSnapshotGeneratedAt,
		});
		this.logGitOverlayTiming('gitOverlay.projectSnapshot.computed', startedAtMs, {
			source: 'open-branches',
			promptId: currentPrompt.id,
			project: normalizedProjectName,
			selected: isSelectedProject,
		});

		return branchSnapshot;
	}

	/** Догружает только review state поверх уже известного project snapshot без повторного branch/change hydrate. */
	private async postGitOverlayProjectReviewSnapshot(
		postMessage: (message: ExtensionToWebviewMessage) => void,
		currentPrompt: Prompt,
		promptBranch: string,
		selectedProjects: string[],
		projectSnapshot: GitOverlayProjectSnapshot,
		snapshotGeneratedAt: string,
	): Promise<void> {
		const normalizedProjectName = projectSnapshot.project.trim();
		const normalizedSnapshotGeneratedAt = snapshotGeneratedAt.trim();
		if (!normalizedProjectName || !normalizedSnapshotGeneratedAt) {
			return;
		}

		const session = this.resolveGitOverlaySessionByPostMessage(postMessage);
		if (!session?.active) {
			return;
		}

		const normalizedSelectedProjects = this.resolveGitOverlayProjects(selectedProjects, currentPrompt);
		const snapshotProjects = this.resolveGitOverlaySnapshotProjects(selectedProjects, currentPrompt);
		if (!snapshotProjects.includes(normalizedProjectName)) {
			return;
		}

		const startedAtMs = Date.now();
		const reviewState = await this.gitService.getGitOverlayProjectReviewState(
			this.workspaceService.getWorkspaceFolderPaths(),
			normalizedProjectName,
			promptBranch,
		);
		if (!reviewState) {
			return;
		}

		if (!this.resolveGitOverlaySessionByPostMessage(postMessage)?.active) {
			return;
		}

		const reviewSnapshot: GitOverlayProjectSnapshot = {
			...projectSnapshot,
			reviewHydrated: true,
			review: reviewState,
		};
		const isSelectedProject = normalizedSelectedProjects.includes(normalizedProjectName);
		const projectSnapshotToPost = isSelectedProject
			? reviewSnapshot
			: (applyGitOverlayOtherProjectsExcludedPaths(
				{
					generatedAt: normalizedSnapshotGeneratedAt,
					promptBranch,
					trackedBranches: [],
					projects: [],
					otherProjects: [reviewSnapshot],
				},
				normalizedSelectedProjects,
				this.getGitOverlayOtherProjectsExcludedPathsSetting(),
			).otherProjects?.[0] || reviewSnapshot);

		postMessage({
			type: 'gitOverlayProjectSnapshot',
			projectSnapshot: projectSnapshotToPost,
			snapshotGeneratedAt: normalizedSnapshotGeneratedAt,
		});
		this.logGitOverlayTiming('gitOverlay.projectSnapshot.computed', startedAtMs, {
			source: 'open-review',
			promptId: currentPrompt.id,
			project: normalizedProjectName,
			selected: isSelectedProject,
		});
	}

	private async postGitOverlaySnapshot(
		postMessage: (message: ExtensionToWebviewMessage) => void,
		currentPrompt: Prompt,
		promptBranch: string,
		projects: string[],
		options?: {
			commitErrorsByProject?: Record<string, string>;
			requestId?: string;
			metricSource?: GitOverlaySnapshotMetricSource;
			detailLevel?: GitOverlaySnapshotDetailLevel;
			includeChangeDetails?: boolean;
			includeBranchDetails?: boolean;
			includeReviewState?: boolean;
			skipOtherProjects?: boolean;
			prefetchedReviewStatesByProject?: Record<string, GitOverlaySnapshot['projects'][number]['review']>;
			optimisticReviewRequestsByProject?: Record<string, NonNullable<GitOverlayProjectSnapshot['review']['request']>>;
		},
	): Promise<GitOverlaySnapshot | null> {
		const startedAtMs = Date.now();
		const paths = this.workspaceService.getWorkspaceFolderPaths();
		const selectedProjects = this.resolveGitOverlayProjects(projects, currentPrompt);
		const snapshotProjects = this.resolveGitOverlaySnapshotProjects(projects, currentPrompt);
		const session = this.resolveGitOverlaySessionByPostMessage(postMessage);
		const snapshotVersion = session ? session.snapshotVersion + 1 : 0;
		if (session) {
			session.snapshotVersion = snapshotVersion;
		}

		const snapshot = await this.gitService.getGitOverlaySnapshot(
			paths,
			selectedProjects,
			promptBranch,
			this.getTrackedBranchesSetting(),
			{
				detailLevel: options?.detailLevel || 'full',
				includeChangeDetails: options?.includeChangeDetails,
				includeBranchDetails: options?.includeBranchDetails,
				includeReviewState: options?.includeReviewState,
				prefetchedReviewStatesByProject: options?.prefetchedReviewStatesByProject,
			},
		);
		this.logGitOverlayTiming('gitOverlay.snapshot.ready', startedAtMs, {
			source: options?.metricSource || 'action',
			detailLevel: options?.detailLevel || 'full',
			changeDetails: options?.includeChangeDetails === false ? 'light' : 'full',
			promptId: currentPrompt.id,
			selectedProjectCount: selectedProjects.length,
			snapshotProjectCount: snapshotProjects.length,
			projectCount: snapshot.projects.length,
		});

		if (!this.canPostGitOverlaySessionSnapshotUpdate(postMessage, snapshotVersion)) {
			this.logGitOverlayTiming('gitOverlay.snapshot.skippedStale', startedAtMs, {
				source: options?.metricSource || 'action',
				detailLevel: options?.detailLevel || 'full',
				changeDetails: options?.includeChangeDetails === false ? 'light' : 'full',
				promptId: currentPrompt.id,
				selectedProjectCount: selectedProjects.length,
				snapshotProjectCount: snapshotProjects.length,
				projectCount: snapshot.projects.length,
			});
			return null;
		}

		const filteredSnapshot = applyGitOverlayOtherProjectsExcludedPaths(
			snapshot,
			selectedProjects,
			this.getGitOverlayOtherProjectsExcludedPathsSetting(),
		);
		const snapshotWithErrors = this.applyGitOverlaySnapshotProjectErrors(filteredSnapshot, options?.commitErrorsByProject);
		const snapshotWithReviewRequests = this.applyGitOverlaySnapshotReviewRequests(snapshotWithErrors, options?.optimisticReviewRequestsByProject);
		if (session) {
			session.lastSnapshot = snapshotWithReviewRequests;
		}
		this.logGitOverlayTiming('gitOverlay.snapshot.computed', startedAtMs, {
			source: options?.metricSource || 'action',
			detailLevel: options?.detailLevel || 'full',
			changeDetails: options?.includeChangeDetails === false ? 'light' : 'full',
			promptId: currentPrompt.id,
			promptBranch: snapshotWithReviewRequests.promptBranch || null,
			selectedProjectCount: selectedProjects.length,
			snapshotProjectCount: snapshotProjects.length,
			projectCount: snapshotWithReviewRequests.projects.length,
			otherProjectCount: snapshotWithReviewRequests.otherProjects?.length || 0,
			reviewProjects: this.buildGitOverlayReviewDebugSummary(snapshotWithReviewRequests),
		});
		postMessage({ type: 'gitOverlaySnapshot', snapshot: snapshotWithReviewRequests, requestId: options?.requestId });

		if (options?.skipOtherProjects) {
			return snapshotWithReviewRequests;
		}

		if (snapshotProjects.length <= selectedProjects.length) {
			return snapshotWithReviewRequests;
		}

		this.scheduleGitOverlayOtherProjectsSnapshot(
			postMessage,
			selectedProjects,
			snapshotProjects,
			promptBranch,
			snapshotVersion,
			options?.metricSource || 'action',
		);

		return snapshotWithReviewRequests;
	}

	private applyGitOverlaySnapshotReviewRequests(
		snapshot: GitOverlaySnapshot,
		reviewRequestsByProject?: Record<string, NonNullable<GitOverlayProjectSnapshot['review']['request']>>,
	): GitOverlaySnapshot {
		if (!reviewRequestsByProject || Object.keys(reviewRequestsByProject).length === 0) {
			return snapshot;
		}

		let changed = false;
		const projects = snapshot.projects.map((project) => {
			const reviewRequest = reviewRequestsByProject[project.project];
			if (!reviewRequest || project.review.request) {
				return project;
			}

			changed = true;
			return {
				...project,
				review: {
					...project.review,
					request: reviewRequest,
					error: '',
				},
			};
		});

		return changed ? { ...snapshot, projects } : snapshot;
	}

	/** Reuse the latest overlay snapshot when the post-create reread fails. */
	private postGitOverlayReviewRequestFallbackSnapshot(
		postMessage: (message: ExtensionToWebviewMessage) => void,
		requestId?: string,
		reviewRequestsByProject?: Record<string, NonNullable<GitOverlayProjectSnapshot['review']['request']>>,
	): boolean {
		const session = this.resolveGitOverlaySessionByPostMessage(postMessage);
		if (!session?.active || !session.lastSnapshot) {
			return false;
		}

		const fallbackSnapshot = this.applyGitOverlaySnapshotReviewRequests(
			session.lastSnapshot,
			reviewRequestsByProject,
		);
		session.lastSnapshot = fallbackSnapshot;
		postMessage({
			type: 'gitOverlaySnapshot',
			snapshot: fallbackSnapshot,
			requestId,
		});
		return true;
	}

	/** Догружает полный snapshot одного раскрытого проекта без перерендера всего overlay. */
	private async postGitOverlayProjectSnapshot(
		postMessage: (message: ExtensionToWebviewMessage) => void,
		currentPrompt: Prompt,
		promptBranch: string,
		selectedProjects: string[],
		projectName: string,
		snapshotGeneratedAt: string,
		options?: {
			includeChangeDetails?: boolean;
			includeReviewState?: boolean;
			source?: 'expand' | 'open-review';
		},
	): Promise<void> {
		const normalizedProjectName = projectName.trim();
		const normalizedSnapshotGeneratedAt = snapshotGeneratedAt.trim();
		if (!normalizedProjectName || !normalizedSnapshotGeneratedAt) {
			return;
		}

		const session = this.resolveGitOverlaySessionByPostMessage(postMessage);
		if (!session?.active) {
			return;
		}

		const normalizedSelectedProjects = this.resolveGitOverlayProjects(selectedProjects, currentPrompt);
		const snapshotProjects = this.resolveGitOverlaySnapshotProjects(selectedProjects, currentPrompt);
		if (!snapshotProjects.includes(normalizedProjectName)) {
			return;
		}

		const startedAtMs = Date.now();
		const projectSnapshot = await this.gitService.getGitOverlayProjectSnapshot(
			this.workspaceService.getWorkspaceFolderPaths(),
			normalizedProjectName,
			promptBranch,
			this.getTrackedBranchesSetting(),
			{
				includeChangeDetails: options?.includeChangeDetails,
				includeReviewState: options?.includeReviewState,
			},
		);
		if (!projectSnapshot) {
			return;
		}

		if (!this.resolveGitOverlaySessionByPostMessage(postMessage)?.active) {
			return;
		}

		const isSelectedProject = normalizedSelectedProjects.includes(normalizedProjectName);
		const projectSnapshotToPost = isSelectedProject
			? projectSnapshot
			: (applyGitOverlayOtherProjectsExcludedPaths(
				{
					generatedAt: normalizedSnapshotGeneratedAt,
					promptBranch,
					trackedBranches: [],
					projects: [],
					otherProjects: [projectSnapshot],
				},
				normalizedSelectedProjects,
				this.getGitOverlayOtherProjectsExcludedPathsSetting(),
			).otherProjects?.[0] || projectSnapshot);

		postMessage({
			type: 'gitOverlayProjectSnapshot',
			projectSnapshot: projectSnapshotToPost,
			snapshotGeneratedAt: normalizedSnapshotGeneratedAt,
		});
		this.logGitOverlayTiming('gitOverlay.projectSnapshot.computed', startedAtMs, {
			source: options?.source || 'expand',
			promptId: currentPrompt.id,
			project: normalizedProjectName,
			selected: isSelectedProject,
		});
	}

	/** Накладывает project-level ошибки операций на snapshot для адресного показа в UI. */
	private applyGitOverlaySnapshotProjectErrors(
		snapshot: GitOverlaySnapshot,
		commitErrorsByProject?: Record<string, string>,
	): GitOverlaySnapshot {
		if (!commitErrorsByProject || Object.keys(commitErrorsByProject).length === 0) {
			return snapshot;
		}

		return {
			...snapshot,
			projects: snapshot.projects.map(project => ({
				...project,
				commitError: commitErrorsByProject[project.project] || '',
			})),
		};
	}

	private clearGitOverlaySessionRefreshTimer(session: GitOverlaySession): void {
		if (!session.refreshTimer) {
			return;
		}

		clearTimeout(session.refreshTimer);
		session.refreshTimer = null;
	}

	/** Очищает таймер и при необходимости накопленные project targets одной панели. */
	private clearPromptDashboardReactiveRefreshTimer(panelKey: string, clearProjects = false): void {
		const timer = this.promptDashboardReactiveRefreshTimers.get(panelKey);
		if (timer) {
			clearTimeout(timer);
			this.promptDashboardReactiveRefreshTimers.delete(panelKey);
		}
		if (clearProjects) {
			this.promptDashboardReactiveProjectsByPanel.delete(panelKey);
			this.promptDashboardReactiveFileRefreshByPanel.delete(panelKey);
			this.promptDashboardReactiveGitRefreshByPanel.delete(panelKey);
			this.promptDashboardReactiveRefreshInFlight.delete(panelKey);
			this.promptDashboardReactiveRefreshStartedAt.delete(panelKey);
		}
	}

	private hasActiveGitOverlaySessions(): boolean {
		for (const session of this.gitOverlaySessions.values()) {
			if (session.active) {
				return true;
			}
		}

		return false;
	}

	/** Detects whether any prompt editor panel is currently visible on screen. */
	private hasVisiblePromptEditorPanels(): boolean {
		for (const panel of this.promptEditorPanels) {
			if (panel.visible) {
				return true;
			}
		}

		return false;
	}

	/** Reuses the same git watchers for overlay and dashboard consumers. */
	private hasActiveGitReactiveConsumers(): boolean {
		return this.hasActiveGitOverlaySessions() || this.hasVisiblePromptEditorPanels();
	}

	private disposeGitOverlayBuiltInRepositoryWatcher(repositoryRootPath: string): void {
		const key = path.resolve(repositoryRootPath);
		this.gitOverlayBuiltInRepositoryDisposables.get(key)?.dispose();
		this.gitOverlayBuiltInRepositoryDisposables.delete(key);
	}

	private disposeGitOverlayReactiveSources(): void {
		for (const disposable of this.gitOverlayReactiveDisposables) {
			disposable.dispose();
		}
		this.gitOverlayReactiveDisposables = [];

		for (const disposable of this.gitOverlayBuiltInRepositoryDisposables.values()) {
			disposable.dispose();
		}
		this.gitOverlayBuiltInRepositoryDisposables.clear();
		this.gitOverlayReactiveSourcesReady = null;
	}

	/** Возвращает workspace-проекты, которым принадлежит измененный путь. */
	private resolvePromptDashboardProjectsForChangedPath(changedPath: string, excludeFileNoise = false): string[] {
		const workspacePaths = this.workspaceService.getWorkspaceFolderPaths();
		const normalizedChangedPath = path.resolve(changedPath);
		const projects: string[] = [];
		// Переиспользуем исключения Git Flow, не создавая отдельного сканирования workspace.
		const excludedPaths = excludeFileNoise ? this.getGitOverlayExcludedPathsSetting() : [];

		for (const [project, projectRootPath] of workspacePaths.entries()) {
			const normalizedProjectRootPath = path.resolve(projectRootPath);
			if (
				normalizedChangedPath === normalizedProjectRootPath
				|| normalizedChangedPath.startsWith(`${normalizedProjectRootPath}${path.sep}`)
			) {
				if (excludeFileNoise && shouldIgnoreRealtimeRefreshPath(
					path.relative(normalizedProjectRootPath, normalizedChangedPath),
					excludedPaths,
				)) {
					continue;
				}
				projects.push(project);
			}
		}

		return projects;
	}

	/** Ignore boot-time placeholder dashboard payloads once the host already knows the real prompt. */
	private resolveDashboardPromptRequest(currentPrompt: Prompt, requestPrompt?: Prompt): Prompt {
		if (!requestPrompt) {
			return currentPrompt;
		}

		const currentPromptId = (currentPrompt.id || '').trim();
		const requestPromptId = (requestPrompt.id || '').trim();
		if (currentPromptId && !requestPromptId) {
			return currentPrompt;
		}

		return requestPrompt;
	}

	/** Compare prompt identities before publishing a delayed dashboard widget snapshot. */
	private isSamePromptIdentity(expectedPrompt: Prompt, currentPrompt: Prompt | undefined): boolean {
		if (!currentPrompt) {
			return false;
		}

		const expectedPromptUuid = (expectedPrompt.promptUuid || '').trim();
		if (expectedPromptUuid) {
			return expectedPromptUuid === (currentPrompt.promptUuid || '').trim();
		}

		return (expectedPrompt.id || '').trim() === (currentPrompt.id || '').trim();
	}

	/** Coalesce consecutive daily time writes before the activity widget reads every prompt file. */
	private schedulePromptDashboardActivityAfterDailyTimeChange(): void {
		if (this.isShuttingDown || this.isPromptDashboardWidgetCollapsed('activity')) {
			return;
		}
		const hasVisiblePanel = [...this.panelPromptRefs.keys()]
			.some(panelKey => this.resolveOpenEditorPanel(panelKey)?.visible === true);
		if (!hasVisiblePanel) {
			return;
		}

		if (this.promptDashboardActivityRefreshTimer) {
			clearTimeout(this.promptDashboardActivityRefreshTimer);
		}

		this.promptDashboardActivityRefreshTimer = setTimeout(() => {
			this.promptDashboardActivityRefreshTimer = null;
			void this.refreshPromptDashboardActivityAfterDailyTimeChange();
		}, PROMPT_DASHBOARD_ACTIVITY_REFRESH_DEBOUNCE_MS);
		this.promptDashboardActivityRefreshTimer.unref?.();
	}

	/** Refresh only visible activity widgets after their persisted daily time becomes available. */
	private async refreshPromptDashboardActivityAfterDailyTimeChange(): Promise<void> {
		if (this.isShuttingDown || this.isPromptDashboardWidgetCollapsed('activity')) {
			return;
		}

		for (const [panelKey, prompt] of this.panelPromptRefs.entries()) {
			const panel = this.resolveOpenEditorPanel(panelKey);
			if (!panel?.visible) {
				continue;
			}

			try {
				await this.promptDashboardService.refreshWidgetSnapshot(
					prompt,
					'activity',
					(message) => {
						const currentPanel = this.resolveOpenEditorPanel(panelKey);
						const currentPrompt = this.panelPromptRefs.get(panelKey);
						if (
							currentPanel !== panel
							|| !panel.visible
							|| this.isPromptDashboardWidgetCollapsed('activity')
							|| !this.isSamePromptIdentity(prompt, currentPrompt)
						) {
							return;
						}
						void panel.webview.postMessage(message as ExtensionToWebviewMessage);
					},
					undefined,
					undefined,
					{ showLoadingState: false },
				);
			} catch (error) {
				this.hooksOutput.appendLine(
					`[dashboard-refresh] panel=${panelKey} activity failed: `
					+ `${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}
	}

	/** Отправляет точечное обновление проектов в одну видимую панель prompt editor. */
	private async refreshPromptDashboardProjectsForPanel(
		panelKey: string,
		panel: vscode.WebviewPanel,
		prompt: Prompt,
		mode: 'display' | 'details' | 'reactive-branches' = 'display',
		projectNames?: string[],
	): Promise<void> {
		if (!panel.visible) {
			return;
		}
		if (this.isPromptDashboardWidgetCollapsed('projects')) {
			return;
		}

		try {
			await this.promptDashboardService.refreshProjectsWidget(
				prompt,
				(message) => {
					void panel.webview.postMessage(message as ExtensionToWebviewMessage);
				},
				undefined,
				mode,
				projectNames,
			);
		} catch (error) {
			this.hooksOutput.appendLine(`[dashboard-refresh] panel=${panelKey} failed: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	/** Pushes a fresh dashboard ToDo widget into one visible prompt editor panel. */
	private async refreshPromptDashboardTodosForPanel(
		panelKey: string,
		panel: vscode.WebviewPanel,
		prompt: Prompt,
	): Promise<void> {
		if (!panel.visible || this.isPromptDashboardWidgetCollapsed('todos')) {
			return;
		}

		try {
			await this.promptDashboardService.refreshWidgetSnapshot(
				prompt,
				'todos',
				(message) => {
					void panel.webview.postMessage(message as ExtensionToWebviewMessage);
				},
				undefined,
				'todos',
			);
		} catch (error) {
			this.hooksOutput.appendLine(`[dashboard-refresh] panel=${panelKey} todos failed: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	/** Обновляет только те dashboard-виджеты, которые действительно затронуты событием. */
	private async refreshPromptDashboardReactiveWidgetsForPanel(
		panelKey: string,
		panel: vscode.WebviewPanel,
		prompt: Prompt,
		options: { refreshProjects: boolean; refreshTodos: boolean },
		projectNames?: string[],
	): Promise<void> {
		const tasks: Promise<void>[] = [];
		if (options.refreshProjects) {
			tasks.push(this.refreshPromptDashboardProjectsForPanel(
				panelKey,
				panel,
				prompt,
				'reactive-branches',
				projectNames,
			));
		}
		if (options.refreshTodos) {
			tasks.push(this.refreshPromptDashboardTodosForPanel(panelKey, panel, prompt));
		}
		await Promise.all(tasks);
	}

	/** Накапливает нужные виджеты и проекты, отбрасывая служебные файловые события. */
	private schedulePromptDashboardAutoRefreshForVisiblePanels(reason: 'file' | 'git', changedPath?: string): void {
		const changedProjects = changedPath
			? this.resolvePromptDashboardProjectsForChangedPath(changedPath, reason === 'file')
			: [];
		if (changedPath && changedProjects.length === 0) {
			return;
		}
		for (const [panelKey] of this.panelPromptRefs.entries()) {
			const projectsCollapsed = this.isPromptDashboardWidgetCollapsed('projects');
			const todosCollapsed = this.isPromptDashboardWidgetCollapsed('todos');
			const shouldRefreshProjects = !projectsCollapsed;
			const shouldRefreshTodos = reason === 'file' && !todosCollapsed;
			if (!shouldRefreshProjects && !shouldRefreshTodos) {
				// Неподходящее событие не отменяет ранее накопленное обновление другого виджета.
				continue;
			}

			const panel = this.resolveOpenEditorPanel(panelKey);
			if (!panel) {
				continue;
			}

			if (shouldRefreshTodos) {
				this.promptDashboardReactiveFileRefreshByPanel.add(panelKey);
			}
			if (shouldRefreshProjects) {
				this.promptDashboardReactiveGitRefreshByPanel.add(panelKey);
				if (changedProjects.length > 0) {
					const pendingProjects = this.promptDashboardReactiveProjectsByPanel.get(panelKey) || new Set<string>();
					for (const project of changedProjects) {
						pendingProjects.add(project);
					}
					this.promptDashboardReactiveProjectsByPanel.set(panelKey, pendingProjects);
				}
			}

			if (!panel.visible) {
				this.promptDashboardPendingRefreshOnReveal.add(panelKey);
				continue;
			}

			this.schedulePromptDashboardReactiveRefreshForPanel(panelKey, reason);
		}
	}

	/** Сохраняет фиксированный срок обновления, чтобы непрерывные события не откладывали его бесконечно. */
	private schedulePromptDashboardReactiveRefreshForPanel(panelKey: string, reason: 'file' | 'git'): void {
		if (this.promptDashboardReactiveRefreshTimers.has(panelKey)
			|| this.promptDashboardReactiveRefreshInFlight.has(panelKey)) {
			return;
		}

		// Ограничение частоты действует и при чередовании файловых событий и Git metadata.
		const lastStartedAt = this.promptDashboardReactiveRefreshStartedAt.get(panelKey);
		const refreshDelayMs = Math.max(
			reason === 'file' ? PROMPT_DASHBOARD_FILE_AUTO_REFRESH_DELAY_MS : GIT_OVERLAY_AUTO_REFRESH_DEBOUNCE_MS + 50,
			lastStartedAt === undefined ? 0 : lastStartedAt + PROMPT_DASHBOARD_REACTIVE_REFRESH_MIN_INTERVAL_MS - Date.now(),
		);
		const timer = setTimeout(() => {
			this.promptDashboardReactiveRefreshTimers.delete(panelKey);
			void this.runPromptDashboardReactiveRefreshForPanel(panelKey);
		}, refreshDelayMs);
		this.promptDashboardReactiveRefreshTimers.set(panelKey, timer);
		this.unrefBackgroundTimer(timer);
	}

	/** Выполняет один накопленный расчёт; события во время него объединяются в следующий. */
	private async runPromptDashboardReactiveRefreshForPanel(panelKey: string): Promise<void> {
		if (this.promptDashboardReactiveRefreshInFlight.has(panelKey)) {
			return;
		}
		const prompt = this.panelPromptRefs.get(panelKey);
		const panel = this.resolveOpenEditorPanel(panelKey);
		if (!prompt || !panel) {
			return;
		}
		if (!panel.visible) {
			this.promptDashboardPendingRefreshOnReveal.add(panelKey);
			return;
		}

		// Забираем только текущую порцию: новые события останутся в накопителях до завершения.
		this.clearPromptDashboardReactiveRefreshTimer(panelKey);
		this.promptDashboardPendingRefreshOnReveal.delete(panelKey);
		const projectNames = Array.from(this.promptDashboardReactiveProjectsByPanel.get(panelKey) || []);
		this.promptDashboardReactiveProjectsByPanel.delete(panelKey);
		const refreshTodos = this.promptDashboardReactiveFileRefreshByPanel.delete(panelKey);
		const refreshProjects = this.promptDashboardReactiveGitRefreshByPanel.delete(panelKey);
		if (!refreshProjects && !refreshTodos) {
			return;
		}

		// Отдельный маркер не даёт завершившемуся расчёту возобновить работу закрытого или сменённого промпта.
		const refreshToken = {};
		this.promptDashboardReactiveRefreshInFlight.set(panelKey, refreshToken);
		this.promptDashboardReactiveRefreshStartedAt.set(panelKey, Date.now());
		try {
			await this.refreshPromptDashboardReactiveWidgetsForPanel(
				panelKey, panel, prompt, { refreshProjects, refreshTodos },
				projectNames.length > 0 ? projectNames : undefined,
			);
		} finally {
			if (this.promptDashboardReactiveRefreshInFlight.get(panelKey) === refreshToken) {
				this.promptDashboardReactiveRefreshInFlight.delete(panelKey);
				if (this.promptDashboardReactiveFileRefreshByPanel.has(panelKey)
					|| this.promptDashboardReactiveGitRefreshByPanel.has(panelKey)) {
					if (this.resolveOpenEditorPanel(panelKey)?.visible) {
						this.schedulePromptDashboardReactiveRefreshForPanel(panelKey, 'file');
					} else {
						this.promptDashboardPendingRefreshOnReveal.add(panelKey);
					}
				}
			}
		}
	}

	/** Routes workspace git/file events into overlay and dashboard refresh paths. */
	private scheduleGitReactiveAutoRefresh(reason: 'file' | 'git', changedPath?: string): void {
		this.scheduleGitOverlayAutoRefreshForActiveSessions(reason, changedPath);
		this.schedulePromptDashboardAutoRefreshForVisiblePanels(reason, changedPath);
	}

	private isGitOverlayMetadataPath(targetPath: string): boolean {
		const normalizedPath = path.resolve(targetPath);
		const gitSegment = `${path.sep}.git${path.sep}`;
		return normalizedPath.includes(gitSegment)
			|| normalizedPath.endsWith(`${path.sep}.git`)
			|| path.basename(normalizedPath) === '.git';
	}

	private scheduleGitOverlayAutoRefreshForActiveSessions(reason: 'file' | 'git', changedPath?: string): void {
		for (const [panelKey, session] of this.gitOverlaySessions.entries()) {
			if (!session.active) {
				continue;
			}

			let shouldRefreshOnlyOtherProjects = false;

			if (changedPath) {
				const pathMatch = this.resolveGitOverlaySessionPathMatch(session, changedPath);
				if (!pathMatch) {
					continue;
				}
				if (reason === 'file' && this.shouldIgnoreGitOverlaySessionFileChange(session, changedPath)) {
					continue;
				}
				shouldRefreshOnlyOtherProjects = !pathMatch.selected;
			}

			this.clearGitOverlaySessionRefreshTimer(session);
			session.refreshTimer = setTimeout(() => {
				session.refreshTimer = null;
				const currentPrompt = this.panelPromptRefs.get(panelKey);
				if (!currentPrompt || !session.active) {
					return;
				}
				const busyReason = reason === 'file' && changedPath
					? { kind: 'file', filePath: changedPath } as const
					: { kind: 'git' } as const;

				if (shouldRefreshOnlyOtherProjects && !session.refreshInFlight) {
					void this.postGitOverlayOtherProjectsSnapshot(
						session.postMessage,
						session.selectedProjects,
						session.snapshotProjects,
						session.promptBranch,
						session.snapshotVersion,
						'peer-refresh',
					);
					return;
				}

				void this.runGitOverlayRefresh(
					panelKey,
					session.postMessage,
					currentPrompt,
					session.promptBranch,
					session.selectedProjects,
					'local',
					true,
					busyReason,
				);
			}, GIT_OVERLAY_AUTO_REFRESH_DEBOUNCE_MS + (reason === 'git' ? 50 : 0));
			this.unrefBackgroundTimer(session.refreshTimer);
		}
	}

	private registerGitOverlayBuiltInRepositoryWatcher(repository: {
		rootUri: vscode.Uri;
		state: { onDidChange: vscode.Event<void> };
		onDidCommit?: vscode.Event<void>;
		onDidCheckout?: vscode.Event<void>;
	}): void {
		const repositoryRootPath = path.resolve(repository.rootUri.fsPath);
		if (this.gitOverlayBuiltInRepositoryDisposables.has(repositoryRootPath)) {
			return;
		}

		// Built-in repository state pulses are noisy during status rescans and can
		// keep auto-refresh queued even when nothing user-visible changed.
		const disposables: vscode.Disposable[] = [];

		if (repository.onDidCommit) {
			disposables.push(repository.onDidCommit(() => {
				this.scheduleGitReactiveAutoRefresh('git', repository.rootUri.fsPath);
			}));
		}

		if (repository.onDidCheckout) {
			disposables.push(repository.onDidCheckout(() => {
				this.scheduleGitReactiveAutoRefresh('git', repository.rootUri.fsPath);
			}));
		}

		this.gitOverlayBuiltInRepositoryDisposables.set(
			repositoryRootPath,
			vscode.Disposable.from(...disposables),
		);
	}

	private async initializeGitOverlayReactiveSources(): Promise<void> {
		// Закрытие или повторное открытие панели заменяет набор подписок даже во время ожидания Git.
		const disposables = this.gitOverlayReactiveDisposables;
		const isCurrent = () => !this.isShuttingDown
			&& disposables === this.gitOverlayReactiveDisposables && this.hasActiveGitReactiveConsumers();
		if (!isCurrent()) {
			return;
		}
		const whenGitReady = this.whenGitReady ?? this.whenProvidersReady;
		if (whenGitReady && (!await whenGitReady() || !isCurrent())) {
			return;
		}

		const workspaceRoots = Array.from(this.workspaceService.getWorkspaceFolderPaths().values())
			.filter(Boolean)
			.map(rootPath => path.resolve(rootPath));
		const gitStatePatterns = [
			'.git/HEAD',
			'.git/index',
			// Ignore refs/remotes/**: git.autofetch updates them in the background and
			// must not trigger a full projects-widget refresh in every visible panel.
			'.git/refs/heads/**',
			'.git/MERGE_HEAD',
			'.git/CHERRY_PICK_HEAD',
			'.git/REVERT_HEAD',
			'.git/rebase-merge/**',
			'.git/rebase-apply/**',
		];

		for (const workspaceRoot of workspaceRoots) {
			const workspaceWatcher = vscode.workspace.createFileSystemWatcher(
				new vscode.RelativePattern(workspaceRoot, '**/*'),
			);
			const handleWorkspaceFileChange = (uri: vscode.Uri) => {
				// Reuse the shared watcher for both Git Overlay and visible dashboard consumers.
				if (!this.hasActiveGitReactiveConsumers()) {
					return;
				}

				if (this.isGitOverlayMetadataPath(uri.fsPath)) {
					return;
				}

				this.scheduleGitReactiveAutoRefresh('file', uri.fsPath);
			};

			this.gitOverlayReactiveDisposables.push(
				workspaceWatcher,
				workspaceWatcher.onDidChange(handleWorkspaceFileChange),
				workspaceWatcher.onDidCreate(handleWorkspaceFileChange),
				workspaceWatcher.onDidDelete(handleWorkspaceFileChange),
			);

			for (const pattern of gitStatePatterns) {
				const gitWatcher = vscode.workspace.createFileSystemWatcher(
					new vscode.RelativePattern(workspaceRoot, pattern),
				);
				const handleGitMetadataChange = () => {
					this.scheduleGitReactiveAutoRefresh('git', workspaceRoot);
				};

				this.gitOverlayReactiveDisposables.push(
					gitWatcher,
					gitWatcher.onDidChange(handleGitMetadataChange),
					gitWatcher.onDidCreate(handleGitMetadataChange),
					gitWatcher.onDidDelete(handleGitMetadataChange),
				);
			}
		}

		const gitApi = typeof this.gitService.getBuiltInGitApi === 'function'
			? await this.gitService.getBuiltInGitApi()
			: null;
		if (!gitApi || !isCurrent()) {
			return;
		}

		for (const repository of gitApi.repositories) {
			this.registerGitOverlayBuiltInRepositoryWatcher(repository);
		}

		if (gitApi.onDidOpenRepository) {
			this.gitOverlayReactiveDisposables.push(gitApi.onDidOpenRepository((repository) => {
				this.registerGitOverlayBuiltInRepositoryWatcher(repository);
			}));
		}

		if (gitApi.onDidCloseRepository) {
			this.gitOverlayReactiveDisposables.push(gitApi.onDidCloseRepository((repository) => {
				this.disposeGitOverlayBuiltInRepositoryWatcher(repository.rootUri.fsPath);
				this.scheduleGitReactiveAutoRefresh('git', repository.rootUri.fsPath);
			}));
		}
	}

	private async ensureGitOverlayReactiveSources(): Promise<void> {
		if (this.gitOverlayReactiveSourcesReady) {
			await this.gitOverlayReactiveSourcesReady;
			return;
		}

		if (this.gitOverlayReactiveDisposables.length > 0) {
			return;
		}

		const initialization = this.initializeGitOverlayReactiveSources().catch(error => {
			appendPromptManagerLog(`[git] Не удалось подключить наблюдение за репозиториями: ${String(error)}`);
		});
		this.gitOverlayReactiveSourcesReady = initialization;
		try {
			await initialization;
		} finally {
			if (this.gitOverlayReactiveSourcesReady === initialization) {
				this.gitOverlayReactiveSourcesReady = null;
			}
		}
	}

	private async setGitOverlaySessionVisibility(
		panelKey: string,
		postMessage: (message: ExtensionToWebviewMessage) => void,
		currentPrompt: Prompt,
		promptBranch: string,
		projects: string[],
		open: boolean,
	): Promise<void> {
		const normalizedPromptBranch = this.resolveGitOverlayPromptBranch(promptBranch, currentPrompt);
		const normalizedSelectedProjects = this.resolveGitOverlayProjects(projects, currentPrompt);
		const normalizedSnapshotProjects = this.resolveGitOverlaySnapshotProjects(projects, currentPrompt);
		const session = this.gitOverlaySessions.get(panelKey) || {
			active: false,
			promptBranch: normalizedPromptBranch,
			selectedProjects: normalizedSelectedProjects,
			snapshotProjects: normalizedSnapshotProjects,
			snapshotVersion: 0,
			lastSnapshot: null,
			postMessage,
			postMessageHistory: [postMessage],
			refreshTimer: null,
			refreshInFlight: false,
			refreshQueued: false,
			queuedMode: null,
			queuedBusyReason: null,
		};

		session.active = open;
		session.promptBranch = normalizedPromptBranch;
		session.selectedProjects = normalizedSelectedProjects;
		session.snapshotProjects = normalizedSnapshotProjects;
		this.rememberGitOverlaySessionPostMessage(session, postMessage);
		this.gitOverlaySessions.set(panelKey, session);

		if (!open) {
			this.clearGitOverlaySessionRefreshTimer(session);
			session.snapshotVersion += 1;
			session.lastSnapshot = null;
			session.refreshQueued = false;
			session.queuedMode = null;
			session.queuedBusyReason = null;
			if (!this.hasActiveGitReactiveConsumers()) {
				this.disposeGitOverlayReactiveSources();
			}
			return;
		}

		// Снимок по кнопке доступен независимо от готовности фоновых подписок.
		void this.ensureGitOverlayReactiveSources();
	}

	private resolveGitOverlayQueuedMode(
		currentMode: GitOverlayRefreshMode | null,
		nextMode: GitOverlayRefreshMode,
	): GitOverlayRefreshMode {
		const priority: Record<GitOverlayRefreshMode, number> = {
			local: 1,
			fetch: 2,
			sync: 3,
		};

		if (!currentMode) {
			return nextMode;
		}

		return priority[nextMode] >= priority[currentMode] ? nextMode : currentMode;
	}

	private async runGitOverlayRefresh(
		panelKey: string,
		postMessage: (message: ExtensionToWebviewMessage) => void,
		currentPrompt: Prompt,
		promptBranch: string,
		projects: string[],
		mode: GitOverlayRefreshMode,
		announceBusy: boolean,
		busyReason: Extract<ExtensionToWebviewMessage, { type: 'gitOverlayBusy' }>['reason'] = null,
	): Promise<void> {
		const startedAtMs = Date.now();
		const normalizedPromptBranch = this.resolveGitOverlayPromptBranch(promptBranch, currentPrompt);
		const normalizedSelectedProjects = this.resolveGitOverlayProjects(projects, currentPrompt);
		const normalizedSnapshotProjects = this.resolveGitOverlaySnapshotProjects(projects, currentPrompt);
		const session = this.gitOverlaySessions.get(panelKey);
		let gitOperationDurationMs: number | null = null;

		if (session) {
			session.postMessage = postMessage;
			session.promptBranch = normalizedPromptBranch;
			session.selectedProjects = normalizedSelectedProjects;
			session.snapshotProjects = normalizedSnapshotProjects;
			if (session.refreshInFlight) {
				session.refreshQueued = true;
				session.queuedMode = this.resolveGitOverlayQueuedMode(session.queuedMode, mode);
				session.queuedBusyReason = busyReason || session.queuedBusyReason;
				return;
			}
			session.refreshInFlight = true;
		}

		if (announceBusy) {
			postMessage({ type: 'gitOverlayBusy', action: 'refresh:auto', reason: busyReason });
		}

		try {
			const paths = this.workspaceService.getWorkspaceFolderPaths();
			if (mode === 'fetch') {
				const gitOperationStartedAtMs = Date.now();
				const result = await this.gitService.fetchProjects(paths, normalizedSelectedProjects);
				gitOperationDurationMs = this.resolveGitOverlayDurationMs(gitOperationStartedAtMs);
				if (result.changedProjects.length > 0 || result.skippedProjects.length > 0 || result.errors.length > 0) {
					postMessage({
						type: result.errors.length > 0 ? 'error' : 'info',
						message: this.describeGitMultiProjectResult(result, 'Git fetch завершён'),
					});
				}
			} else if (mode === 'sync') {
				const gitOperationStartedAtMs = Date.now();
				const result = await this.gitService.syncProjects(paths, normalizedSelectedProjects);
				gitOperationDurationMs = this.resolveGitOverlayDurationMs(gitOperationStartedAtMs);
				if (result.changedProjects.length > 0 || result.skippedProjects.length > 0 || result.errors.length > 0) {
					postMessage({
						type: result.errors.length > 0 ? 'error' : 'info',
						message: this.describeGitMultiProjectResult(result, 'Git sync завершён'),
					});
				}
			}

			const currentSession = this.gitOverlaySessions.get(panelKey);
			if (currentSession && !currentSession.active) {
				return;
			}

			await this.postGitOverlaySnapshot(postMessage, currentPrompt, normalizedPromptBranch, normalizedSelectedProjects, {
				metricSource: 'refresh',
			});
			this.logGitOverlayTiming('gitOverlay.refresh.completed', startedAtMs, {
				mode,
				announceBusy,
				busyReasonKind: busyReason?.kind || null,
				selectedProjectCount: normalizedSelectedProjects.length,
				snapshotProjectCount: normalizedSnapshotProjects.length,
				gitOperationDurationMs,
			});
		} catch (error) {
			if (announceBusy) {
				postMessage({ type: 'gitOverlayBusy', action: null });
			}
			throw error;
		} finally {
			const currentSession = this.gitOverlaySessions.get(panelKey);
			if (!currentSession) {
				return;
			}

			currentSession.refreshInFlight = false;
			if (!currentSession.active) {
				return;
			}

			if (currentSession.refreshQueued) {
				const queuedMode = currentSession.queuedMode || 'local';
				const queuedBusyReason = currentSession.queuedBusyReason || null;
				currentSession.refreshQueued = false;
				currentSession.queuedMode = null;
				currentSession.queuedBusyReason = null;
				const queuedPrompt = this.panelPromptRefs.get(panelKey) || currentPrompt;
				void this.runGitOverlayRefresh(
					panelKey,
					currentSession.postMessage,
					queuedPrompt,
					currentSession.promptBranch,
					currentSession.selectedProjects,
					queuedMode,
					queuedMode === 'local',
					queuedBusyReason,
				);
			}
		}
	}

	private disposeGitOverlaySession(panelKey: string): void {
		const session = this.gitOverlaySessions.get(panelKey);
		if (!session) {
			return;
		}

		this.clearGitOverlaySessionRefreshTimer(session);
		this.gitOverlaySessions.delete(panelKey);
		if (!this.hasActiveGitReactiveConsumers()) {
			this.disposeGitOverlayReactiveSources();
		}
	}

	private describeGitMultiProjectResult(
		result: { changedProjects: string[]; skippedProjects: string[]; errors: string[] },
		successPrefix: string,
	): string {
		const parts = [successPrefix];
		if (result.changedProjects.length > 0) {
			parts.push(`Проекты: ${result.changedProjects.join(', ')}`);
		}
		if (result.skippedProjects.length > 0) {
			parts.push(`Пропущено: ${result.skippedProjects.join(', ')}`);
		}
		if (result.errors.length > 0) {
			parts.push(`Ошибки: ${result.errors.join('; ')}`);
		}
		return parts.filter(Boolean).join('. ');
	}

	/** Преобразует ошибки вида "project: message" в map по проектам. */
	private mapGitOverlayProjectErrors(errors: string[]): Record<string, string> {
		const result: Record<string, string> = {};

		for (const item of errors) {
			const normalizedItem = item.trim();
			if (!normalizedItem) {
				continue;
			}

			const separatorIndex = normalizedItem.indexOf(':');
			if (separatorIndex <= 0) {
				continue;
			}

			const project = normalizedItem.slice(0, separatorIndex).trim();
			const message = normalizedItem.slice(separatorIndex + 1).trim();
			if (!project || !message) {
				continue;
			}

			result[project] = result[project]
				? `${result[project]}; ${message}`
				: message;
		}

		return result;
	}

	private async resolveProjectFileUri(project: string, filePath: string): Promise<vscode.Uri> {
		const projectPaths = this.workspaceService.getWorkspaceFolderPaths();
		const projectRoot = projectPaths.get(project);
		if (!projectRoot) {
			throw new Error(`Проект "${project}" не найден среди workspace folders.`);
		}

		const normalizedPath = filePath.trim();
		const absolutePath = path.isAbsolute(normalizedPath)
			? normalizedPath
			: path.join(projectRoot, normalizedPath);

		return vscode.Uri.file(absolutePath);
	}

	private async tryOpenMergeEditor(uri: vscode.Uri): Promise<boolean> {
		const commands = await vscode.commands.getCommands(true);
		const candidates = [
			'merge.openMergeEditor',
			'git.openMergeEditor',
			'mergeConflicts.openMergeEditor',
		];

		for (const commandId of candidates) {
			if (!commands.includes(commandId)) {
				continue;
			}
			try {
				await vscode.commands.executeCommand(commandId, uri);
				return true;
			} catch {
				// Fallback below.
			}
		}

		if (commands.includes('vscode.openWith')) {
			try {
				await vscode.commands.executeCommand('vscode.openWith', uri, 'mergeEditor');
				return true;
			} catch {
				// Fallback below.
			}
		}

		return false;
	}

	/** Открывает рабочий diff штатной командой Git. Встроенное расширение активируется при её вызове. */
	private async tryOpenGitDiff(uri: vscode.Uri): Promise<boolean> {
		try {
			await vscode.commands.executeCommand('git.openChange', uri);
			return true;
		} catch {
			return false;
		}
	}

	private async openGitOverlayFile(project: string, filePath: string, useMergeEditor: boolean): Promise<void> {
		const uri = await this.resolveProjectFileUri(project, filePath);
		if (useMergeEditor) {
			const openedInMergeEditor = await this.tryOpenMergeEditor(uri);
			if (openedInMergeEditor) {
				return;
			}
		}

		const doc = await vscode.workspace.openTextDocument(uri);
		await vscode.window.showTextDocument(doc, {
			viewColumn: vscode.ViewColumn.Beside,
			preview: false,
			preserveFocus: false,
		});
	}

	/** Для изменённого файла открывает выбранное сравнение по URI, независимо от обновления списка SCM. */
	private async openGitOverlayDiff(
		project: string,
		filePath: string,
		change?: Extract<WebviewToExtensionMessage, { type: 'gitOverlayOpenDiff' }>['change'],
	): Promise<void> {
		const uri = await this.resolveProjectFileUri(project, filePath);
		if (change?.status === 'M' && !change.previousPath && !change.conflicted
			&& (change.group === 'working-tree' || change.group === 'staged')) {
			try {
				const api = await this.gitService.getBuiltInGitApi();
				if (api?.toGitUri && api.getRepository(uri)) {
					const staged = change.group === 'staged';
					const left = api.toGitUri(uri, staged ? 'HEAD' : '');
					const right = staged ? api.toGitUri(uri, '') : uri;
					const context = staged ? 'Индекс' : 'Рабочее дерево';
					await vscode.commands.executeCommand('vscode.diff', left, right, `${path.basename(uri.fsPath)} (${context})`);
					return;
				}
			} catch {
				// В старых или отключённых версиях Git сохраняем обычное открытие через SCM.
			}
		}
		const opened = await this.tryOpenGitDiff(uri);
		if (opened) {
			return;
		}

		await this.openGitOverlayFile(project, filePath, false);
	}

	/** Opens a project-relative ToDo marker location from the prompt dashboard. */
	private async openPromptDashboardTodoMarker(project: string, filePath: string, line: number, column?: number): Promise<void> {
		const normalizedPath = String(filePath || '').trim().replace(/\\/g, '/');
		if (!normalizedPath || path.isAbsolute(normalizedPath) || normalizedPath.split('/').includes('..')) {
			throw new Error('Некорректный путь к ToDo-файлу.');
		}

		const uri = await this.resolveProjectFileUri(project, normalizedPath);
		const document = await vscode.workspace.openTextDocument(uri);
		const targetLine = Math.min(Math.max(0, Math.floor(line) - 1), Math.max(0, document.lineCount - 1));
		const targetColumn = Math.min(
			Math.max(0, Math.floor(column || 1) - 1),
			document.lineAt(targetLine).text.length,
		);
		const position = new vscode.Position(targetLine, targetColumn);
		await vscode.window.showTextDocument(document, {
			viewColumn: vscode.ViewColumn.Beside,
			preview: false,
			preserveFocus: false,
			selection: new vscode.Range(position, position),
		});
	}

	/** Готовит обе стороны сравнения параллельно, включая чтение автора и общей базы веток. */
	private async openPromptDashboardFilePatch(input: {
		project: string;
		filePath: string;
		previousPath?: string;
		mode: 'commit' | 'branch';
		ref: string;
		baseRef?: string;
	}): Promise<void> {
		const projectPath = this.workspaceService.getWorkspaceFolderPaths().get(input.project);
		if (!projectPath) {
			throw new Error(`Проект "${input.project}" не найден.`);
		}
		const rightRef = input.ref;
		const leftPath = input.previousPath || input.filePath;
		const leftRef = input.mode === 'commit'
			? Promise.resolve(`${rightRef}^`)
			: this.resolvePromptDashboardBranchDiffBase(projectPath, input.baseRef || 'HEAD', rightRef);
		const [leftContent, rightContent, author] = await Promise.all([
			leftRef.then(ref => this.gitService.getFileContentAtRef(projectPath, ref, leftPath)),
			this.gitService.getFileContentAtRef(projectPath, rightRef, input.filePath),
			this.gitService.getFileAuthorAtRef(projectPath, rightRef, input.filePath),
		]);
		const diffTitle = buildPromptDashboardFileDiffTitle({
			project: input.project,
			filePath: input.filePath,
			mode: input.mode,
			ref: rightRef,
			baseRef: input.baseRef || 'HEAD',
			author,
		});
		// Временные файлы находятся на том же хосте, что и Git. Обе записи независимы.
		const diffDirectory = await mkdtemp(path.join(os.tmpdir(), 'prompt-manager-dashboard-diff-'));
		const [leftUri, rightUri] = await Promise.all([
			this.writePromptDashboardDiffSide(diffDirectory, 'left', leftPath, leftContent),
			this.writePromptDashboardDiffSide(diffDirectory, 'right', input.filePath, rightContent),
		]);
		await vscode.commands.executeCommand(
			'vscode.diff',
			leftUri,
			rightUri,
			diffTitle,
			{ preview: false, viewColumn: vscode.ViewColumn.Beside },
		);
	}

	/** Resolves a branch comparison base with merge-base semantics. */
	private async resolvePromptDashboardBranchDiffBase(projectPath: string, baseRef: string, branchRef: string): Promise<string> {
		const mergeBase = await this.gitService.getMergeBase(projectPath, baseRef, branchRef);
		return mergeBase || baseRef;
	}

	/** Записывает одну сторону сравнения с исходным расширением файла для подсветки синтаксиса. */
	private async writePromptDashboardDiffSide(
		directory: string,
		side: 'left' | 'right',
		filePath: string,
		content: string,
	): Promise<vscode.Uri> {
		const basename = path.basename(filePath.trim() || 'file.txt');
		const safeName = basename.replace(/[^a-zA-Z0-9._-]/g, '_') || 'file.txt';
		const filename = path.join(directory, `${side}-${safeName}`);
		await writeFile(filename, content, 'utf-8');
		return vscode.Uri.file(filename);
	}

	private async openGitOverlayReviewRequest(url: string): Promise<void> {
		const normalizedUrl = (url || '').trim();
		if (!normalizedUrl) {
			throw new Error('Ссылка на MR/PR не указана.');
		}

		await vscode.env.openExternal(vscode.Uri.parse(normalizedUrl));
	}

	private resolveGitOverlaySetupShellPath(): string | undefined {
		if (process.platform === 'win32') {
			const programFiles = process.env.ProgramFiles || 'C:/Program Files';
			const systemRoot = process.env.SystemRoot || 'C:/Windows';
			const candidates = [
				path.join(programFiles, 'PowerShell', '7', 'pwsh.exe'),
				path.join(programFiles, 'PowerShell', '6', 'pwsh.exe'),
				path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
			];
			return candidates.find(candidate => existsSync(candidate));
		}

		const candidates = ['/bin/bash', '/usr/bin/bash'];
		return candidates.find(candidate => existsSync(candidate));
	}

	private async setupGitOverlayReviewCli(request: {
		project: string;
		cliCommand: 'gh' | 'glab';
		host: string;
		action: 'install-and-auth' | 'auth';
		panelKey?: string;
	}): Promise<string> {
		const normalizedProject = (request.project || '').trim();
		const normalizedHost = (request.host || '').trim();
		if (!normalizedProject) {
			throw new Error('Не указан проект для настройки CLI.');
		}
		if (request.cliCommand !== 'gh' && request.cliCommand !== 'glab') {
			throw new Error('Неизвестный CLI для настройки MR/PR.');
		}

		const projectPath = this.workspaceService.getWorkspaceFolderPaths().get(normalizedProject);
		if (!projectPath) {
			throw new Error(`Проект "${normalizedProject}" не найден среди workspace folders.`);
		}

		const setupCommand = buildGitOverlayReviewCliSetupCommand({
			platform: process.platform,
			cliCommand: request.cliCommand,
			host: normalizedHost,
			action: request.action,
		});
		const shellPath = this.resolveGitOverlaySetupShellPath();

		this.logReportDebug('gitOverlay.reviewCliSetup.started', {
			project: normalizedProject,
			cliCommand: request.cliCommand,
			host: normalizedHost,
			action: request.action,
			shellPath: shellPath || null,
			manualUrl: setupCommand.manualUrl,
			commandPreview: this.reportDebugPreview(setupCommand.command, 1500),
		});

		const terminal = vscode.window.createTerminal({
			name: setupCommand.terminalName,
			cwd: projectPath,
			...(shellPath ? { shellPath } : {}),
		});
		const terminalCloseDisposable = vscode.window.onDidCloseTerminal((closedTerminal) => {
			if (closedTerminal !== terminal) {
				return;
			}
			terminalCloseDisposable.dispose();
			this.logReportDebug('gitOverlay.reviewCliSetup.terminalClosed', {
				project: normalizedProject,
				cliCommand: request.cliCommand,
				host: normalizedHost,
				action: request.action,
				exitCode: closedTerminal.exitStatus?.code ?? null,
			});

			const panelKey = request.panelKey;
			if (!panelKey) {
				return;
			}

			const session = this.gitOverlaySessions.get(panelKey);
			const latestPrompt = this.panelPromptRefs.get(panelKey);
			if (!session?.active || !latestPrompt) {
				this.logReportDebug('gitOverlay.reviewCliSetup.terminalClosed.snapshotSkipped', {
					project: normalizedProject,
					host: normalizedHost,
					reason: !session?.active ? 'inactive-session' : 'missing-prompt',
				});
				return;
			}

			void this.postGitOverlaySnapshot(
				session.postMessage,
				latestPrompt,
				session.promptBranch,
				session.selectedProjects,
			).then(() => {
				this.logReportDebug('gitOverlay.reviewCliSetup.terminalClosed.snapshotPosted', {
					project: normalizedProject,
					host: normalizedHost,
					promptId: latestPrompt.id,
				});
			}).catch((error) => {
				this.logReportDebug('gitOverlay.reviewCliSetup.terminalClosed.snapshotFailed', {
					project: normalizedProject,
					host: normalizedHost,
					message: this.reportDebugPreview(error instanceof Error ? (error.stack || error.message) : String(error), 1000),
				});
			});
		});
		terminal.show(true);

		/* Скрипт записывается во временный файл, чтобы интерактивные команды (glab auth login и др.)
		   получали stdin терминала, а не оставшиеся строки скрипта из sendText-буфера. */
		const scriptExt = process.platform === 'win32' ? '.ps1' : '.sh';
		const scriptPath = path.join(os.tmpdir(), `prompt-manager-cli-setup-${Date.now()}${scriptExt}`);
		writeFileSync(scriptPath, setupCommand.command + '\n', { mode: 0o755 });
		this.logReportDebug('gitOverlay.reviewCliSetup.scriptWritten', {
			project: normalizedProject,
			host: normalizedHost,
			scriptPath,
			scriptExt,
		});

		if (process.platform === 'win32') {
			terminal.sendText(`& '${scriptPath.replace(/'/g, "''")}' ; Remove-Item -Force '${scriptPath.replace(/'/g, "''")}'`, true);
		} else {
			terminal.sendText(`bash '${scriptPath.replace(/'/g, "'\\''")}' ; rm -f '${scriptPath.replace(/'/g, "'\\''")}'`, true);
		}
		this.logReportDebug('gitOverlay.reviewCliSetup.dispatched', {
			project: normalizedProject,
			cliCommand: request.cliCommand,
			host: normalizedHost,
			action: request.action,
			terminalName: setupCommand.terminalName,
		});

		return request.action === 'install-and-auth'
			? `Открыт терминал ${setupCommand.terminalName}: установка и авторизация ${request.cliCommand} запущены. После завершения обновите Git Flow.`
			: `Открыт терминал ${setupCommand.terminalName}: завершите авторизацию ${request.cliCommand}, затем обновите Git Flow.`;
	}

	/** Сохраняет привязку хоста к провайдеру (github/gitlab) в настройки и обновляет snapshot */
	private async assignGitOverlayReviewProvider(host: string, provider: 'github' | 'gitlab'): Promise<void> {
		const normalizedHost = (host || '').trim().toLowerCase();
		if (!normalizedHost) {
			throw new Error('Не указан хост для привязки провайдера.');
		}
		if (provider !== 'github' && provider !== 'gitlab') {
			throw new Error('Неизвестный тип провайдера.');
		}

		const config = vscode.workspace.getConfiguration('promptManager');
		const current = config.get<Record<string, string>>('reviewProviderHosts', {});
		const updated = { ...current, [normalizedHost]: provider };
		await config.update('reviewProviderHosts', updated, vscode.ConfigurationTarget.Global);

		this.logReportDebug('gitOverlay.assignReviewProvider', {
			host: normalizedHost,
			provider,
		});
	}

	private clearContentEditorBinding(panelKey: string): void {
		const binding = this.contentEditorByPanelKey.get(panelKey);
		if (!binding) {
			return;
		}
		this.panelKeyByContentEditorUri.delete(binding.uri.toString());
		this.contentEditorByPanelKey.delete(panelKey);
		this.contentEditorLastActivityByPanelKey.delete(panelKey);
	}

	private clearReportEditorBinding(panelKey: string): void {
		const binding = this.reportEditorByPanelKey.get(panelKey);
		if (!binding) {
			return;
		}
		this.panelKeyByReportEditorUri.delete(binding.uri.toString());
		this.reportEditorByPanelKey.delete(panelKey);
	}

	private sanitizePromptSlugPart(value: string): string {
		return (value || '')
			.toLowerCase()
			.replace(/[\s_]+/g, '-')
			.replace(/[^a-zа-я0-9-]/gi, '')
			.replace(/-+/g, '-')
			.replace(/^-|-$/g, '');
	}

	private makePromptIdBase(taskNumber: string, title: string, description: string): string {
		const titlePart = this.sanitizePromptSlugPart(title || description || '');
		const taskPart = this.sanitizePromptSlugPart(taskNumber || '');
		const combined = [taskPart, titlePart].filter(Boolean).join('-');
		const normalized = combined
			.substring(0, 40)
			.replace(/-+$/g, '');
		return normalized || 'untitled';
	}

	private static readonly UNTITLED_PROMPT_TITLE = 'Промпт без названия';
	private static readonly INTERNAL_AI_DISABLED_MESSAGE = 'Внутренние AI-функции Prompt Manager отключены настройкой promptManager.ai.enabled.';

	private static stripInstructionFrontmatter(text: string): string {
		return stripLegacyInstructionFrontmatter(text).trim();
	}

	private static normalizeInstructionContent(text: string): string {
		return normalizeInstructionMarkdownContent(text);
	}

	private static wordCount(text: string): number {
		return text.trim().split(/\s+/).filter(Boolean).length;
	}

	/**
	 * Check if title is a fallback (prefix of content, smart-generated title, possibly truncated with '…').
	 * Проверяет как старый формат (prefix + …), так и результат generateSmartTitle.
	 */
	private static isTitleFallback(title: string, content: string): boolean {
		const normalizedTitle = title.replace(/…$/, '').trim();
		const normalizedContent = content.replace(/\s+/g, ' ').trim();
		// Старый формат: title — это начало контента
		if (normalizedTitle.length > 0 && normalizedContent.startsWith(normalizedTitle)) {
			return true;
		}
		// Новый формат: title совпадает с результатом generateSmartTitle
		const smartTitle = generateSmartTitle(content);
		if (smartTitle && title === smartTitle) {
			return true;
		}
		return false;
	}

	/** Check if description is a fallback (prefix of content, possibly truncated with '…') */
	private static isDescriptionFallback(description: string, content: string): boolean {
		const normalizedDesc = description.replace(/…$/, '').trim();
		const normalizedContent = content.replace(/\s+/g, ' ').trim();
		return normalizedContent.startsWith(normalizedDesc);
	}

	/**
	 * Генерирует осмысленное название из текста промпта без AI.
	 * Использует алгоритм: заголовок markdown → первое предложение → обрезка по словам.
	 * Fallback: 'Промпт без названия'.
	 */
	private makeTitleFallbackFromContent(content: string): string {
		const smart = generateSmartTitle(content);
		return smart || EditorPanelManager.UNTITLED_PROMPT_TITLE;
	}

	private makeDescriptionFallbackFromContent(content: string): string {
		const singleLine = content.replace(/\s+/g, ' ').trim();
		if (!singleLine) {
			return '';
		}
		return singleLine.length > 140 ? `${singleLine.slice(0, 139)}…` : singleLine;
	}

	private resolvePromptIdBase(promptToSave: Pick<Prompt, 'taskNumber' | 'title' | 'description' | 'content'>): string | undefined {
		const slugSource = (promptToSave.title || promptToSave.description || promptToSave.content || '').trim();
		if (!slugSource) {
			return undefined;
		}

		return this.makePromptIdBase(
			promptToSave.taskNumber,
			promptToSave.title,
			promptToSave.description || promptToSave.content,
		);
	}

	private getPromptSaveFeedbackLocale(): 'en' | 'ru' {
		return vscode.env.language.startsWith('ru') ? 'ru' : 'en';
	}

	/** Определяет необходимость fallback и запуска фонового обогащения после сохранения. */
	private resolvePromptAiEnrichmentPlan(
		promptToSave: Pick<Prompt, 'id' | 'promptUuid' | 'title' | 'description' | 'content'>,
		currentPrompt?: Pick<Prompt, 'id' | 'promptUuid'> | null,
	): { needsTitle: boolean; needsDescription: boolean; needsAiEnrichment: boolean; enrichmentAlreadyRunning: boolean } {
		const contentWordCount = promptToSave.content ? EditorPanelManager.wordCount(promptToSave.content) : 0;
		const isUntitledWithEnoughContent = promptToSave.title === EditorPanelManager.UNTITLED_PROMPT_TITLE
			&& !!promptToSave.content
			&& contentWordCount > 10;
		const hasEnoughContentForTitle = !!promptToSave.content && contentWordCount > 10;
		const isFallbackTitle = !!promptToSave.title
			&& hasEnoughContentForTitle
			&& EditorPanelManager.isTitleFallback(promptToSave.title, promptToSave.content);
		const needsTitle = (!promptToSave.title || isUntitledWithEnoughContent || isFallbackTitle) && !!promptToSave.content;
		const needsDescription = false;

		const enrichmentKey = this.resolvePromptAiEnrichmentKey(
			promptToSave.id || currentPrompt?.id,
			promptToSave.promptUuid || currentPrompt?.promptUuid,
		);
		const enrichmentAlreadyRunning = Boolean(
			enrichmentKey && this.pendingEnrichmentPromptKeys.has(enrichmentKey),
		);
		/** Отключённая фоновая генерация сохраняет локальный fallback, но не планирует запрос. */
		const enrichmentEnabled = getAiSettingsFromConfiguration(
			vscode.workspace.getConfiguration('promptManager'),
		).enabled;

		return {
			needsTitle,
			needsDescription,
			needsAiEnrichment: enrichmentEnabled
				&& (needsTitle || needsDescription)
				&& !enrichmentAlreadyRunning,
			enrichmentAlreadyRunning,
		};
	}

	private applyPromptFallbacksForPendingAiEnrichment(
		promptToSave: Pick<Prompt, 'title' | 'description' | 'content'>,
		plan: { needsTitle: boolean; needsDescription: boolean; enrichmentAlreadyRunning: boolean },
	): void {
		if (plan.enrichmentAlreadyRunning || !promptToSave.content) {
			return;
		}

		if (plan.needsTitle) {
			promptToSave.title = this.makeTitleFallbackFromContent(promptToSave.content);
		}

		if (plan.needsDescription) {
			promptToSave.description = this.makeDescriptionFallbackFromContent(promptToSave.content);
		}
	}

	private async ensurePromptIdMatchesTitle(promptToSave: Prompt, previousId?: string): Promise<string | undefined> {
		const normalizedPreviousId = (previousId || promptToSave.id || '').trim() || undefined;
		const requestedIdBase = this.resolvePromptIdBase(promptToSave);
		const stablePromptId = (normalizedPreviousId || promptToSave.id || '').trim();
		if (shouldPreservePromptIdAfterChatStart({
			stableId: stablePromptId,
			chatSessionIds: promptToSave.chatSessionIds,
			hasRuntimeChatStartLock: this.hasRuntimePromptIdLock(promptToSave),
		})) {
			promptToSave.id = stablePromptId;
			return undefined;
		}

		if (!requestedIdBase) {
			if (normalizedPreviousId) {
				promptToSave.id = normalizedPreviousId;
				return undefined;
			}

			promptToSave.id = await this.storageService.uniqueId('untitled');
			return undefined;
		}

		const nextId = await this.storageService.uniqueId(requestedIdBase, normalizedPreviousId);
		promptToSave.id = nextId;

		return normalizedPreviousId && normalizedPreviousId !== nextId ? normalizedPreviousId : undefined;
	}

	private async withTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
		let timeoutHandle: NodeJS.Timeout | undefined;
		try {
			return await Promise.race<T>([
				promise,
				new Promise<T>((resolve) => {
					timeoutHandle = setTimeout(() => resolve(fallback), timeoutMs);
				}),
			]);
		} finally {
			if (timeoutHandle) {
				clearTimeout(timeoutHandle);
			}
		}
	}

	/**
	 * Фоновое обогащение title и description после сохранения.
	 * Если пользователь не менял title/description вручную (значение совпадает с fallback),
	 * обновляет config.json на диске и отправляет обновлённый промпт в webview.
	 */
	private async scheduleBackgroundAiEnrichment(
		promptId: string,
		promptUuid: string | null | undefined,
		content: string,
		needsTitle: boolean,
		needsDescription: boolean,
		panelKey: string,
	): Promise<void> {
		if (this.isShuttingDown) {
			return;
		}
		const enrichmentKey = this.resolvePromptAiEnrichmentKey(promptId, promptUuid);
		if (!enrichmentKey) {
			return;
		}

		// Дедупликация: если фоновое обогащение для этого промпта уже запущено, пропускаем повтор.
		if (this.pendingEnrichmentPromptKeys.has(enrichmentKey)) {
			this.hooksOutput.appendLine(`[ai-enrichment] skip: already running for promptId=${promptId}`);
			return;
		}
		this.pendingEnrichmentPromptKeys.add(enrichmentKey);
		/** Побочные эффекты выполняются только после полного завершения runtime-состояния. */
		let pendingTrackedFileSync: { prompt: Prompt; previousId?: string } | null = null;
		let savedPromptId: string | null = null;
		try {
			this.setPendingPromptAiEnrichmentState(promptId, promptUuid, {
				title: needsTitle,
				description: needsDescription,
			});
			void this.postMessageToCurrentPanel(panelKey, {
				type: 'promptAiEnrichmentState',
				promptId,
				promptUuid: promptUuid || undefined,
				title: needsTitle,
				description: needsDescription,
			});
			this.hooksOutput.appendLine(`[ai-enrichment] start: promptId=${promptId} needsTitle=${needsTitle} needsDesc=${needsDescription}`);
			// Параллельные запросы генерации ограничены увеличенным таймаутом в 60 секунд.
			const TIMEOUT_MS = 60_000;
			const TIMEOUT_SENTINEL = '\x00__TIMEOUT__';

			const startMs = Date.now();

			// Запускаем оба запроса параллельно
			const [rawTitle, rawDesc] = await Promise.all([
				needsTitle
					? this.withTimeout(this.aiService.generateTitle(content), TIMEOUT_MS, TIMEOUT_SENTINEL)
					: Promise.resolve(''),
				needsDescription
					? this.withTimeout(this.aiService.generateDescription(content), TIMEOUT_MS, TIMEOUT_SENTINEL)
					: Promise.resolve(''),
			]);

			let generatedTitle = rawTitle;
			let generatedDescription = rawDesc;

			if (generatedDescription === TIMEOUT_SENTINEL) {
				this.hooksOutput.appendLine(`[ai-enrichment] desc-timeout: ${Date.now() - startMs}ms promptId=${promptId}`);
				generatedDescription = '';
			}

			if (generatedTitle === TIMEOUT_SENTINEL) {
				this.hooksOutput.appendLine(`[ai-enrichment] title-timeout: ${Date.now() - startMs}ms, retrying promptId=${promptId}`);
				// Retry один раз при timeout
				generatedTitle = await this.withTimeout(
					this.aiService.generateTitle(content), TIMEOUT_MS, TIMEOUT_SENTINEL,
				);
				if (generatedTitle === TIMEOUT_SENTINEL) {
					this.hooksOutput.appendLine(`[ai-enrichment] title-timeout-retry: promptId=${promptId}`);
					generatedTitle = '';
				}
			}
			if (this.isShuttingDown) {
				return;
			}

			// Стандартный fallback не считается сгенерированным результатом.
			if (generatedTitle === EditorPanelManager.UNTITLED_PROMPT_TITLE) {
				generatedTitle = '';
			}

			this.hooksOutput.appendLine(
				`[ai-enrichment] ai-result: promptId=${promptId}`
				+ ` title=${JSON.stringify((generatedTitle || '').slice(0, 60))}`
				+ ` desc=${JSON.stringify((generatedDescription || '').slice(0, 80))}`,
			);

			if (!generatedTitle && !generatedDescription) {
				this.hooksOutput.appendLine(`[ai-enrichment] skip: both AI results empty for promptId=${promptId}`);
				return;
			}

			// Общая очередь не позволяет фоновому названию затереть сохранение формы.
			const enrichmentResult = await this.enqueuePromptSaveOperation({ id: promptId, promptUuid: promptUuid || '' }, async () => {
				// Перечитываем текущий промпт с диска для проверки актуальности
				const currentPrompt = await this.getStoredPromptByIdentity(promptId, promptUuid || undefined);
				if (!currentPrompt) {
					this.hooksOutput.appendLine(`[ai-enrichment] skip: prompt not found on disk promptId=${promptId}`);
					return null;
				}
				if (this.isShuttingDown) {
					return null;
				}

				const beforeEnrichment = { ...currentPrompt };
				let updated = false;

				// Обновляем title только если он ещё fallback (пользователь не менял вручную)
				if (needsTitle && generatedTitle) {
					const titleIsFallback = !currentPrompt.title
						|| currentPrompt.title === EditorPanelManager.UNTITLED_PROMPT_TITLE
						|| EditorPanelManager.isTitleFallback(currentPrompt.title, content);
					this.hooksOutput.appendLine(
						`[ai-enrichment] title-check: promptId=${promptId}`
						+ ` diskTitle=${JSON.stringify((currentPrompt.title || '').slice(0, 40))}`
						+ ` isFallback=${titleIsFallback}`,
					);
					if (titleIsFallback) {
						currentPrompt.title = generatedTitle;
						updated = true;
					}
				}

				// Обновляем description только если оно ещё fallback
				if (needsDescription && generatedDescription) {
					const descIsFallback = !currentPrompt.description
						|| EditorPanelManager.isDescriptionFallback(currentPrompt.description, content);
					if (descIsFallback) {
						currentPrompt.description = generatedDescription;
						updated = true;
					}
				}

				if (!updated) {
					this.hooksOutput.appendLine(`[ai-enrichment] skip: nothing to update for promptId=${promptId}`);
					return null;
				}

				const sourceId = currentPrompt.id;
				const renameFromId = await this.ensurePromptIdMatchesTitle(currentPrompt, sourceId);
				if (this.isShuttingDown) {
					return null;
				}

				// Сохраняем обновлённый промпт на диск (без истории — это просто обогащение)
				const enriched = await this.saveEditorPrompt(currentPrompt, sourceId, {
					skipHistory: true, formEdits: this.getEditorFormEdits(beforeEnrichment, currentPrompt),
				});
				if (this.isShuttingDown) {
					return null;
				}
				const owner = this.panelPromptRefs.get(panelKey);
				let enrichmentChanges: PromptFieldChange[] | undefined;
				if (owner && owner.id === sourceId && owner.promptUuid === enriched.promptUuid) {
					// Независимые поля сравниваются с версией формы до переноса, включая правки другого окна.
					const previous = this.pendingEditorFolders.get(owner)?.saved || this.panelBasePrompts.get(panelKey);
					const base = previous?.id === sourceId && previous.promptUuid === enriched.promptUuid ? previous : beforeEnrichment;
					const changed = this.getEditorFormEdits(enriched, base);
					enrichmentChanges = (Object.keys(changed) as Array<keyof Prompt>).map(field => ({ field, before: base[field] }));
					if (base.report !== enriched.report && !this.localReportEdits.has(owner)) {
						// Перенос каталога ещё не означает, что страница приняла внешний отчёт.
						const value = this.panelLatestPromptSnapshots.get(panelKey)?.report ?? base.report;
						this.localReportEdits.set(owner, { base: base.report, value });
					}
					this.retainFormBaseline(owner, base, enriched);
					this.rememberEditorFolder(owner, sourceId, base, enriched, true);
					const dirty = this.panelLatestPromptSnapshots.get(panelKey);
					if (dirty && dirty.id === sourceId && dirty.promptUuid === enriched.promptUuid) {
						this.panelLatestPromptSnapshots.set(panelKey, mergeEnrichedPrompt(dirty, enriched, enrichmentChanges));
					}
				}

				return { enriched, renameFromId, enrichmentChanges };
			});
			if (!enrichmentResult) { return; }
			const { enriched, renameFromId, enrichmentChanges } = enrichmentResult;

			// Обновляем UI в webview
			const activePrompt = this.panelPromptRefs.get(panelKey);
			const activePromptMatches = Boolean(
				activePrompt
				&& (activePrompt.id === enriched.id || activePrompt.id === renameFromId)
				&& (!activePrompt.promptUuid || activePrompt.promptUuid === enriched.promptUuid),
			);
			this.hooksOutput.appendLine(
				`[ai-enrichment] ui-update: promptId=${promptId}`
				+ ` panelKey=${panelKey}`
				+ ` activeId=${activePrompt?.id || 'null'}`
				+ ` match=${activePromptMatches}`
				+ ` newTitle=${JSON.stringify((enriched.title || '').slice(0, 40))}`,
			);
			if (activePrompt && activePromptMatches) {
				Object.assign(activePrompt, enriched);
				this.setPanelPromptRef(panelKey, activePrompt);
				const panel = this.resolveOpenEditorPanel(panelKey);
				if (panel) {
					this.updatePromptPanelTitle(panel, enriched);
				}
				/** Результат и завершающее состояние отправляются до синхронизации связанных файлов. */
				void this.postMessageToCurrentPanel(panelKey, {
					type: 'prompt',
					prompt: enriched,
					reason: 'ai-enrichment',
					previousId: renameFromId,
					enrichmentChanges,
				});
				void this.postMessageToCurrentPanel(panelKey, {
					type: 'promptSaved',
					prompt: enriched,
					previousId: renameFromId,
				});
				// Обновляем базовый снимок, чтобы dirty-флаг не зажёгся от фонового обновления.
				this.panelBasePrompts.set(panelKey, JSON.parse(JSON.stringify(enriched)));
				pendingTrackedFileSync = { prompt: activePrompt, previousId: renameFromId };
			}
			this.hooksOutput.appendLine(`[ai-enrichment] done: promptId=${promptId} title=${JSON.stringify((enriched.title || '').slice(0, 40))}`);
			savedPromptId = enriched.id;
		} catch (err) {
			this.hooksOutput.appendLine(`[ai-enrichment] error: promptId=${promptId} ${err instanceof Error ? err.message : String(err)}`);
		} finally {
			/** Runtime-состояние очищается без ожиданий, чтобы новый ready-cycle увидел завершение. */
			if (this.isShuttingDown) {
				this.pendingPromptAiEnrichmentStates.delete(enrichmentKey);
			} else {
				this.setPendingPromptAiEnrichmentState(promptId, promptUuid, null);
			}
			if (!this.isShuttingDown) {
				/** Повтор выполняется до освобождения ключа, чтобы старое завершение не затронуло новый запуск. */
				const terminalMessage: ExtensionToWebviewMessage = {
					type: 'promptAiEnrichmentState',
					promptId,
					promptUuid: promptUuid || undefined,
					title: false,
					description: false,
				};
				const terminalStateDelivered = await this.postMessageToCurrentPanel(panelKey, terminalMessage);
				if (!terminalStateDelivered && !this.isShuttingDown) {
					await this.postMessageToCurrentPanel(panelKey, terminalMessage);
				}
			}
			this.pendingEnrichmentPromptKeys.delete(enrichmentKey);
		}

		if (this.isShuttingDown) {
			return;
		}
		// Обновляем список промптов до необязательной синхронизации связанных файлов.
		if (savedPromptId) {
			this._onDidSave.fire(savedPromptId);
		}
		if (pendingTrackedFileSync) {
			try {
				await this.syncTrackedPromptFilesForPanel(
					panelKey,
					pendingTrackedFileSync.prompt,
					pendingTrackedFileSync.previousId,
				);
			} catch (err) {
				this.hooksOutput.appendLine(
					`[ai-enrichment] sync-error: promptId=${promptId} ${err instanceof Error ? err.message : String(err)}`,
				);
			}
		}
	}

	private areAvailableModelsEqual(
		left: Array<{ id: string; name: string }>,
		right: Array<{ id: string; name: string }>,
	): boolean {
		if (left.length !== right.length) {
			return false;
		}

		return left.every((model, index) => {
			const other = right[index];
			return model.id === other?.id && model.name === other?.name;
		});
	}

	private isReadyCycleActive(panelKey: string, currentPrompt: Prompt, readyBootId: string): boolean {
		const activePromptRef = this.panelPromptRefs.get(panelKey);
		if (!activePromptRef) {
			return false;
		}

		const activePromptUuid = (activePromptRef.promptUuid || '').trim();
		const currentPromptUuid = (currentPrompt.promptUuid || '').trim();
		if (activePromptUuid && currentPromptUuid && activePromptUuid !== currentPromptUuid) {
			return false;
		}

		const activePromptId = (activePromptRef.id || '').trim();
		const currentPromptId = (currentPrompt.id || '').trim();
		if (!activePromptUuid && !currentPromptUuid && activePromptId && currentPromptId && activePromptId !== currentPromptId) {
			return false;
		}

		const activeBootId = (this.panelBootIds.get(panelKey) || '').trim();
		if (readyBootId && activeBootId && readyBootId !== activeBootId) {
			return false;
		}

		return true;
	}

	private scheduleAvailableModelsRefreshAfterReady(
		panelKey: string,
		panel: vscode.WebviewPanel,
		currentPrompt: Prompt,
		readyBootId: string,
		initialModels: Array<{ id: string; name: string }>,
	): void {
		if (initialModels.length > 1) {
			return;
		}

		const delaysMs = [1500, 5000];
		let lastModels = [...initialModels];

		for (const delayMs of delaysMs) {
			const refreshTimer = setTimeout(() => {
				void (async () => {
					if (!this.isReadyCycleActive(panelKey, currentPrompt, readyBootId)) {
						return;
					}

					const refreshedModels = await this.aiService.getAvailableModels();
					if (!this.isReadyCycleActive(panelKey, currentPrompt, readyBootId)) {
						return;
					}

					if (this.areAvailableModelsEqual(lastModels, refreshedModels)) {
						return;
					}

					lastModels = [...refreshedModels];
					try {
						await panel.webview.postMessage({ type: 'availableModels', models: refreshedModels } satisfies ExtensionToWebviewMessage);
					} catch {
						// panel/webview might be disposed; ignore
					}
				})();
			}, delayMs);
			this.unrefBackgroundTimer(refreshTimer);
		}
	}

	/** Доставляет завершившийся прогрев/обновление всем живым панелям; тесты — editorPanelManager.test.ts. */
	public refreshAvailableModels(): void {
		const panels = [...openPanels.entries()];
		if (panels.length === 0) {
			return;
		}
		void (async () => {
			const models = await this.aiService.getAvailableModels();
			for (const [panelKey, panel] of panels) {
				// openPanels очищается после autosave; набор живых панелей меняется синхронно при dispose.
				if (openPanels.get(panelKey) === panel && this.promptEditorPanels.has(panel)) {
					await panel.webview.postMessage({ type: 'availableModels', models } satisfies ExtensionToWebviewMessage);
				}
			}
		})().catch(error => console.error('[PromptManager] model catalog broadcast failed:', error));
	}

	private formatSaveConflictMessage(error: unknown): string {
		if (error instanceof Error && error.message === 'REPORT_CONFLICT') {
			return 'Отчет был изменен во внешнем файле. Сохранение отменено, чтобы не перезаписать внешние правки.';
		}

		return error instanceof Error ? error.message : String(error);
	}

	private async syncPromptContentFromEditorDocument(document: vscode.TextDocument): Promise<void> {
		const uriKey = document.uri.toString();
		const panelKey = this.panelKeyByContentEditorUri.get(uriKey);
		if (!panelKey) {
			return;
		}

		const panel = openPanels.get(panelKey);
		if (!panel) {
			return;
		}

		const content = document.getText();
		const binding = this.contentEditorByPanelKey.get(panelKey);
		if (!binding || binding.lastSyncedContent === content) {
			return;
		}

		const now = Date.now();
		const lastActivity = this.contentEditorLastActivityByPanelKey.get(panelKey) || now;
		const rawDelta = now - lastActivity;
		const writingDeltaMs = rawDelta > 0 && rawDelta <= 5000 ? rawDelta : 0;
		this.contentEditorLastActivityByPanelKey.set(panelKey, now);

		binding.lastSyncedContent = content;
		void panel.webview.postMessage({ type: 'promptContentUpdated', content, writingDeltaMs } satisfies ExtensionToWebviewMessage);
	}

	private async syncPromptReportFromDocument(document: vscode.TextDocument): Promise<void> {
		await this.syncPromptReportFromFileUri(document.uri, document.getText(), !document.isDirty);
	}

	private async syncPromptReportFromFileUri(uri: vscode.Uri, reportOverride?: string, persisted = true): Promise<void> {
		const uriKey = uri.toString();
		const panelKey = this.panelKeyByReportEditorUri.get(uriKey);
		if (!panelKey) {
			return;
		}

		const binding = this.reportEditorByPanelKey.get(panelKey);
		if (!binding) {
			this.logReportDebug('syncPromptReportFromFileUri.skip.noBinding', { panelKey, uri: uri.fsPath });
			return;
		}

		let report = typeof reportOverride === 'string' ? reportOverride : '';
		if (reportOverride === undefined) {
			const openDocument = vscode.workspace.textDocuments.find(document => document.uri.toString() === uriKey);
			if (openDocument) {
				report = openDocument.getText();
				persisted = !openDocument.isDirty;
			} else {
				try {
					const fileBytes = await vscode.workspace.fs.readFile(uri);
					report = Buffer.from(fileBytes).toString('utf-8');
				} catch {
					persisted = false;
					report = '';
				}
			}
		}

		const previousSyncedReport = binding.lastSyncedContent;
		const promptRef = this.panelPromptRefs.get(panelKey);
		const basePrompt = this.panelBasePrompts.get(panelKey);
		const latestSnapshot = this.panelLatestPromptSnapshots.get(panelKey);
		const syncDecision = decideFileReportSync({
			previousSyncedReport,
			incomingReport: report,
			baseReport: basePrompt?.report || '',
			localReport: latestSnapshot?.report ?? promptRef?.report ?? '',
		});
		if (syncDecision === 'skip-same-content') {
			// При сохранении документа показанный ранее черновик становится подтверждённой версией на диске.
			if (persisted && reportOverride !== undefined && promptRef) {
				void this.postMessageToCurrentPanel(panelKey, { type: 'reportContentUpdated', report, persisted,
					promptId: promptRef.id, promptUuid: promptRef.promptUuid } satisfies ExtensionToWebviewMessage);
			}
			this.logReportDebug('syncPromptReportFromFileUri.skip.sameContent', {
				panelKey,
				uri: uri.fsPath,
				reportLength: report.length,
			});
			return;
		}

		binding.lastSyncedContent = report;
		try {
			const stat = await vscode.workspace.fs.stat(uri);
			binding.lastModifiedMs = typeof stat.mtime === 'number' ? stat.mtime : null;
		} catch {
			binding.lastModifiedMs = null;
		}

		const baseReport = basePrompt?.report || '';
		const localReport = latestSnapshot?.report ?? promptRef?.report ?? '';
		if (syncDecision === 'skip-local-changes') {
			this.logReportDebug('syncPromptReportFromFileUri.skip.localChanges', {
				panelKey,
				uri: uri.fsPath,
				baseLength: baseReport.length,
				localLength: localReport.length,
				incomingLength: report.length,
				localPreview: this.reportDebugPreview(localReport),
				incomingPreview: this.reportDebugPreview(report),
			});
			return;
		}

		this.logReportDebug('syncPromptReportFromFileUri.apply', {
			panelKey,
			uri: uri.fsPath,
			previousLength: previousSyncedReport.length,
			incomingLength: report.length,
			incomingPreview: this.reportDebugPreview(report),
		});

		if (persisted && promptRef && basePrompt) {
			this.retainFormBaseline(promptRef, basePrompt, { ...basePrompt, report });
		}
		if (promptRef && promptRef.report !== report) {
			promptRef.report = report;
		}

		if (basePrompt && !this.panelDirtyFlags.get(panelKey)) {
			basePrompt.report = report;
		}

		if (latestSnapshot && (latestSnapshot.report || '') === (previousSyncedReport || '')) {
			latestSnapshot.report = report;
		}

		void this.postMessageToCurrentPanel(panelKey, {
			type: 'reportContentUpdated',
			report,
			persisted, promptId: promptRef?.id, promptUuid: promptRef?.promptUuid,
		});

		const promptId = (promptRef?.id || '').trim();
		if (promptId) {
			const reportPanel = this.reportEditorPanels.get(promptId);
			if (reportPanel) {
				void reportPanel.webview.postMessage({
					type: 'reportEditorExternalUpdate',
					report,
				} satisfies ExtensionToWebviewMessage);
			}
		}
	}

	private async refreshPromptReportForPanel(panelKey: string, panel: vscode.WebviewPanel): Promise<void> {
		const promptRef = this.panelPromptRefs.get(panelKey);
		const promptId = (promptRef?.id || '').trim();
		if (!promptRef || !promptId) {
			return;
		}

		const persistedPrompt = await this.storageService.getPrompt(promptId);
		if (!persistedPrompt) {
			return;
		}

		const basePrompt = this.panelBasePrompts.get(panelKey) || null;
		const latestSnapshot = this.panelLatestPromptSnapshots.get(panelKey) || null;
		const baseReport = basePrompt?.report || '';
		const latestReport = latestSnapshot?.report ?? promptRef.report ?? '';
		const hasLocalReportChanges = latestReport !== baseReport;

		if (hasLocalReportChanges && latestReport !== persistedPrompt.report) {
			return;
		}

		if (basePrompt) { this.retainFormBaseline(promptRef, basePrompt, { ...basePrompt, report: persistedPrompt.report }); }
		promptRef.report = persistedPrompt.report;
		promptRef.timeSpentWriting = Math.max(promptRef.timeSpentWriting || 0, persistedPrompt.timeSpentWriting || 0);
		promptRef.timeSpentOnTask = Math.max(promptRef.timeSpentOnTask || 0, persistedPrompt.timeSpentOnTask || 0);
		promptRef.updatedAt = persistedPrompt.updatedAt || promptRef.updatedAt;

		if (basePrompt) {
			basePrompt.report = persistedPrompt.report;
			basePrompt.timeSpentWriting = Math.max(basePrompt.timeSpentWriting || 0, persistedPrompt.timeSpentWriting || 0);
			basePrompt.timeSpentOnTask = Math.max(basePrompt.timeSpentOnTask || 0, persistedPrompt.timeSpentOnTask || 0);
			basePrompt.updatedAt = persistedPrompt.updatedAt || basePrompt.updatedAt;
		}

		if (latestSnapshot && latestSnapshot.report === baseReport) {
			latestSnapshot.report = persistedPrompt.report;
			latestSnapshot.timeSpentWriting = Math.max(latestSnapshot.timeSpentWriting || 0, persistedPrompt.timeSpentWriting || 0);
			latestSnapshot.timeSpentOnTask = Math.max(latestSnapshot.timeSpentOnTask || 0, persistedPrompt.timeSpentOnTask || 0);
			latestSnapshot.updatedAt = persistedPrompt.updatedAt || latestSnapshot.updatedAt;
		}

		this.ensureReportEditorBinding(panelKey, promptRef);
		void panel.webview.postMessage({
			type: 'reportContentUpdated',
			report: persistedPrompt.report,
			persisted: true, promptId: persistedPrompt.id, promptUuid: persistedPrompt.promptUuid,
			timeSpentWriting: persistedPrompt.timeSpentWriting,
			timeSpentOnTask: persistedPrompt.timeSpentOnTask,
			updatedAt: persistedPrompt.updatedAt,
		} satisfies ExtensionToWebviewMessage);
	}

	private async openPromptContentInEditor(panelKey: string, currentPrompt: Prompt, content: string): Promise<void> {
		if (!currentPrompt.id) {
			// Auto-save new prompt before opening in external editor
			if (!currentPrompt.title) {
				currentPrompt.title = this.makeTitleFallbackFromContent(content || currentPrompt.content);
			}
			currentPrompt.id = await this.storageService.uniqueId(
				this.makePromptIdBase(currentPrompt.taskNumber, currentPrompt.title, currentPrompt.description || content || currentPrompt.content)
			);
			currentPrompt.content = content || currentPrompt.content;
			const saved = await this.storageService.savePrompt(currentPrompt);

			// Update panel tracking from 'new-*' key to the real ID
			const panel = openPanels.get(panelKey);
			if (panel) {
				Object.assign(currentPrompt, saved);
				this.setPanelPromptRef(panelKey, currentPrompt);

				if (panelKey.startsWith('new-')) {
					openPanels.delete(panelKey);
					openPanels.set(currentPrompt.id, panel);
					const dirtySetter = this.panelDirtySetters.get(panelKey);
					if (dirtySetter) {
						this.panelDirtySetters.delete(panelKey);
						this.panelDirtySetters.set(currentPrompt.id, dirtySetter);
					}
					const dirtyFlag = this.panelDirtyFlags.get(panelKey);
					this.panelDirtyFlags.delete(panelKey);
					this.panelDirtyFlags.set(currentPrompt.id, Boolean(dirtyFlag));
					const configFieldChangedAt = this.panelPromptConfigFieldChangedAt.get(panelKey);
					this.panelPromptConfigFieldChangedAt.delete(panelKey);
					this.setPanelPromptConfigFieldChangedAt(currentPrompt.id, configFieldChangedAt || null);
					const latestSnapshot = this.panelLatestPromptSnapshots.get(panelKey);
					this.panelLatestPromptSnapshots.delete(panelKey);
					this.panelLatestPromptSnapshots.set(currentPrompt.id, latestSnapshot ? JSON.parse(JSON.stringify(latestSnapshot)) : null);
					const basePrompt = this.panelBasePrompts.get(panelKey);
					this.panelBasePrompts.delete(panelKey);
					this.panelBasePrompts.set(currentPrompt.id, basePrompt ? JSON.parse(JSON.stringify(basePrompt)) : JSON.parse(JSON.stringify(currentPrompt)));
					this.rebindContentEditorPanelKey(panelKey, currentPrompt.id);
					panelKey = currentPrompt.id;
				}

				this.updatePromptPanelTitle(panel, saved);
				void panel.webview.postMessage({ type: 'promptSaved', prompt: saved });
				void panel.webview.postMessage({ type: 'prompt', prompt: currentPrompt, reason: 'save' });
			}

			this._onDidSave.fire(currentPrompt.id);
		}

		const panel = openPanels.get(panelKey);

		const fileUri = this.storageService.getPromptMarkdownUri(currentPrompt.id);
		const existingBinding = this.contentEditorByPanelKey.get(panelKey);
		if (existingBinding) {
			this.contentEditorLastActivityByPanelKey.set(panelKey, Date.now());
			const existingUri = existingBinding.uri.toString() === fileUri.toString()
				? existingBinding.uri
				: fileUri;
			const doc = await vscode.workspace.openTextDocument(existingUri);
			if (!doc.isDirty && doc.getText() !== content) {
				await vscode.workspace.fs.writeFile(existingUri, Buffer.from(content, 'utf-8'));
				existingBinding.lastSyncedContent = content;
			}
			if (existingBinding.uri.toString() !== existingUri.toString()) {
				this.panelKeyByContentEditorUri.delete(existingBinding.uri.toString());
				existingBinding.uri = existingUri;
				this.panelKeyByContentEditorUri.set(existingUri.toString(), panelKey);
			}
			await vscode.window.showTextDocument(existingUri, {
				viewColumn: vscode.ViewColumn.Beside,
				preview: false,
				preserveFocus: false,
			});
			if (panel) {
				void panel.webview.postMessage({ type: 'contentEditorOpened' } satisfies ExtensionToWebviewMessage);
			}
			return;
		}

		await vscode.workspace.fs.createDirectory(vscode.Uri.file(path.dirname(fileUri.fsPath)));

		await vscode.workspace.fs.writeFile(fileUri, Buffer.from(content, 'utf-8'));

		this.contentEditorByPanelKey.set(panelKey, { uri: fileUri, lastSyncedContent: content });
		this.panelKeyByContentEditorUri.set(fileUri.toString(), panelKey);
		this.contentEditorLastActivityByPanelKey.set(panelKey, Date.now());

		const doc = await vscode.workspace.openTextDocument(fileUri);
		await vscode.window.showTextDocument(doc, {
			viewColumn: vscode.ViewColumn.Beside,
			preview: false,
			preserveFocus: false,
		});

		if (panel) {
			void panel.webview.postMessage({ type: 'contentEditorOpened' } satisfies ExtensionToWebviewMessage);
		}
	}

	private async ensurePromptSavedForExternalEditor(
		panelKey: string,
		currentPrompt: Prompt,
		postMessage: (message: ExtensionToWebviewMessage) => void,
		panel: vscode.WebviewPanel
	): Promise<void> {
		if (currentPrompt.id) {
			return;
		}

		if (!currentPrompt.title) {
			currentPrompt.title = this.makeTitleFallbackFromContent(currentPrompt.content || currentPrompt.report);
		}
		currentPrompt.id = await this.storageService.uniqueId(
			this.makePromptIdBase(currentPrompt.taskNumber, currentPrompt.title, currentPrompt.description || currentPrompt.content || currentPrompt.report)
		);

		const saved = await this.storageService.savePrompt(currentPrompt, { historyReason: 'manual' });

		Object.assign(currentPrompt, saved);
		this.setPanelPromptRef(panelKey, currentPrompt);
		this.updatePromptPanelTitle(panel, saved);
		postMessage({ type: 'promptSaved', prompt: saved });
		postMessage({ type: 'prompt', prompt: currentPrompt, reason: 'save' });
		this._onDidSave.fire(currentPrompt.id);
	}

	private async openPromptReportInEditor(
		panelKey: string,
		currentPrompt: Prompt,
		postMessage: (message: ExtensionToWebviewMessage) => void,
		panel: vscode.WebviewPanel
	): Promise<void> {
		await this.ensurePromptSavedForExternalEditor(panelKey, currentPrompt, postMessage, panel);

		const promptId = (currentPrompt.id || '').trim();
		if (!promptId) {
			return;
		}

		const latestStoredPrompt = await this.storageService.getPrompt(promptId);
		if (latestStoredPrompt) {
			currentPrompt.report = latestStoredPrompt.report;
			currentPrompt.updatedAt = latestStoredPrompt.updatedAt || currentPrompt.updatedAt;
			this.setPanelPromptRef(panelKey, currentPrompt);
			this.ensureReportEditorBinding(panelKey, currentPrompt);
			postMessage({
				type: 'reportContentUpdated',
				report: latestStoredPrompt.report,
				persisted: true, promptId: latestStoredPrompt.id, promptUuid: latestStoredPrompt.promptUuid,
				timeSpentWriting: latestStoredPrompt.timeSpentWriting,
				timeSpentOnTask: latestStoredPrompt.timeSpentOnTask,
				updatedAt: latestStoredPrompt.updatedAt,
			});
		} else {
			this.ensureReportEditorBinding(panelKey, currentPrompt);
		}

		const existingPanel = this.reportEditorPanels.get(promptId);
		if (existingPanel) {
			existingPanel.reveal(vscode.ViewColumn.Beside);
			void existingPanel.webview.postMessage({
				type: 'reportEditorInit',
				promptId,
				title: currentPrompt.title || currentPrompt.id,
				report: latestStoredPrompt?.report || currentPrompt.report || '',
			} satisfies ExtensionToWebviewMessage);
			return;
		}

		const reportPanel = vscode.window.createWebviewPanel(
			'promptManager.reportEditor',
			`Результат: ${currentPrompt.title || currentPrompt.id}`,
			{ viewColumn: vscode.ViewColumn.Beside, preserveFocus: false },
			{
				enableScripts: true,
				retainContextWhenHidden: true,
				localResourceRoots: [this.extensionUri],
			}
		);

		reportPanel.webview.html = getWebviewHtml(
			reportPanel.webview,
			this.extensionUri,
			'dist/webview/reportEditor.js',
			'Prompt Manager Report Editor'
		);

		const persistReport = async (
			targetPromptId: string,
			reportValue: string,
			previousReport: string | undefined,
			activityDeltaMs: number,
			saveMode: 'autosave' | 'manual'
		): Promise<Prompt | null> => {
			const storedPrompt = await this.storageService.getPrompt(targetPromptId);
			if (!storedPrompt) {
				return null;
			}

			if (
				typeof previousReport === 'string'
				&& storedPrompt.report !== previousReport
				&& reportValue !== storedPrompt.report
			) {
				throw new Error('REPORT_CONFLICT');
			}

			storedPrompt.report = reportValue;
			switch (TimeTrackingService.getBucketByStatus(storedPrompt.status)) {
				case 'writing':
					storedPrompt.timeSpentWriting = Math.max(0, storedPrompt.timeSpentWriting || 0) + activityDeltaMs;
					break;
				case 'task':
					storedPrompt.timeSpentOnTask = Math.max(0, storedPrompt.timeSpentOnTask || 0) + activityDeltaMs;
					break;
				case 'none':
				default:
					break;
			}

			const saved = saveMode === 'manual'
				? await this.storageService.savePrompt(storedPrompt, { historyReason: 'manual' })
				: await this.storageService.savePrompt(storedPrompt, {
					historyReason: 'autosave',
					skipHistory: true,
				});

			return {
				...storedPrompt,
				...saved,
			};
		};

		reportPanel.onDidDispose(() => {
			this.reportEditorPanels.delete(promptId);
		});

		reportPanel.webview.onDidReceiveMessage(async (msg: WebviewToExtensionMessage) => {
			switch (msg.type) {
				case 'debugLog': {
					this.logReportDebug(`webview.${msg.scope}.${msg.message}`, msg.payload && typeof msg.payload === 'object'
						? msg.payload as Record<string, unknown>
						: { value: msg.payload ?? null });
					break;
				}

				case 'reportEditorReady': {
					const readyPrompt = await this.storageService.getPrompt(promptId);
					void reportPanel.webview.postMessage({
						type: 'reportEditorInit',
						promptId,
						title: currentPrompt.title || currentPrompt.id,
						report: readyPrompt?.report || currentPrompt.report || '',
					} satisfies ExtensionToWebviewMessage);
					break;
				}

				case 'reportEditorUpdate': {
					const targetPromptId = (msg.promptId || promptId).trim();
					if (!targetPromptId) {
						break;
					}
					const nextReport = typeof msg.report === 'string' ? msg.report : '';

					this.logReportDebug('reportEditorUpdate.received', {
						panelKey,
						targetPromptId,
						currentPromptId: currentPrompt.id,
						previousLength: typeof msg.previousReport === 'string' ? msg.previousReport.length : null,
						incomingLength: nextReport.length,
						activityDeltaMs: Math.max(0, Number(msg.activityDeltaMs) || 0),
					});

					if (currentPrompt.id === targetPromptId) {
						currentPrompt.report = nextReport;
						this.setPanelPromptRef(panelKey, currentPrompt);
						this.ensureReportEditorBinding(panelKey, currentPrompt);
						this.logReportDebug('reportEditorUpdate.forwardedToMainPanel', {
							panelKey,
							targetPromptId,
							reportLength: nextReport.length,
							reportPreview: this.reportDebugPreview(nextReport),
						});
						postMessage({
							type: 'reportContentUpdated',
							report: nextReport,
						} satisfies ExtensionToWebviewMessage);
					}

					try {
						const saved = await this.enqueueReportPersist(targetPromptId, () =>
							persistReport(
								targetPromptId,
								nextReport,
								typeof msg.previousReport === 'string' ? msg.previousReport : undefined,
								Math.max(0, Number(msg.activityDeltaMs) || 0),
								'autosave'
							)
						);
						if (!saved) {
							break;
						}

						const isLatestLiveReport = currentPrompt.id === targetPromptId && isLatestPersistedReport({
							currentReport: currentPrompt.report || '',
							persistedReport: nextReport,
						});
						if (isLatestLiveReport) {
							currentPrompt.timeSpentWriting = Math.max(saved.timeSpentWriting || 0, currentPrompt.timeSpentWriting || 0);
							currentPrompt.timeSpentOnTask = Math.max(saved.timeSpentOnTask || 0, currentPrompt.timeSpentOnTask || 0);
							currentPrompt.updatedAt = saved.updatedAt || currentPrompt.updatedAt;
							this.setPanelPromptRef(panelKey, currentPrompt);
							this.ensureReportEditorBinding(panelKey, currentPrompt);
						} else {
							this.logReportDebug('reportEditorUpdate.persistedStale', {
								panelKey,
								targetPromptId,
								reportLength: nextReport.length,
								currentLength: currentPrompt.id === targetPromptId ? currentPrompt.report.length : null,
							});
						}

						this.logReportDebug('reportEditorUpdate.persisted', {
							panelKey,
							targetPromptId,
							reportLength: nextReport.length,
							updatedAt: saved.updatedAt || null,
						});

						if (isLatestLiveReport) {
							void reportPanel.webview.postMessage({
								type: 'reportEditorSynced',
								report: nextReport,
								updatedAt: saved.updatedAt,
							} satisfies ExtensionToWebviewMessage);
						}
					} catch (error) {
						this.logReportDebug('reportEditorUpdate.persistFailed', {
							panelKey,
							targetPromptId,
							message: error instanceof Error ? error.message : String(error),
						});
						const message = this.formatSaveConflictMessage(error);
						void reportPanel.webview.postMessage({ type: 'error', message } satisfies ExtensionToWebviewMessage);
						const storedPrompt = await this.storageService.getPrompt(targetPromptId);
						if (storedPrompt) {
							void reportPanel.webview.postMessage({
								type: 'reportEditorExternalUpdate',
								report: storedPrompt.report,
								updatedAt: storedPrompt.updatedAt,
							} satisfies ExtensionToWebviewMessage);
						}
					}
					break;
				}

				case 'reportEditorSave': {
					const targetPromptId = (msg.promptId || promptId).trim();
					if (!targetPromptId) {
						break;
					}

					this.logReportDebug('reportEditorSave.received', {
						panelKey,
						targetPromptId,
						previousLength: typeof msg.previousReport === 'string' ? msg.previousReport.length : null,
						incomingLength: typeof msg.report === 'string' ? msg.report.length : 0,
						activityDeltaMs: Math.max(0, Number(msg.activityDeltaMs) || 0),
					});

					try {
						const saved = await this.enqueueReportPersist(targetPromptId, () =>
							persistReport(
								targetPromptId,
								typeof msg.report === 'string' ? msg.report : '',
								typeof msg.previousReport === 'string' ? msg.previousReport : undefined,
								Math.max(0, Number(msg.activityDeltaMs) || 0),
								'manual'
							)
						);
						if (!saved) {
							void reportPanel.webview.postMessage({ type: 'error', message: 'Не удалось сохранить отчет.' } satisfies ExtensionToWebviewMessage);
							break;
						}

						this.logReportDebug('reportEditorSave.persisted', {
							panelKey,
							targetPromptId,
							reportLength: typeof msg.report === 'string' ? msg.report.length : 0,
							updatedAt: saved.updatedAt || null,
						});

						if (currentPrompt.id === targetPromptId) {
							currentPrompt.report = typeof msg.report === 'string' ? msg.report : '';
							currentPrompt.timeSpentWriting = Math.max(saved.timeSpentWriting || 0, currentPrompt.timeSpentWriting || 0);
							currentPrompt.timeSpentOnTask = Math.max(saved.timeSpentOnTask || 0, currentPrompt.timeSpentOnTask || 0);
							currentPrompt.updatedAt = saved.updatedAt || currentPrompt.updatedAt;
							this.setPanelPromptRef(panelKey, currentPrompt);
							this.ensureReportEditorBinding(panelKey, currentPrompt);
							postMessage({
								type: 'reportContentUpdated',
								report: currentPrompt.report,
								persisted: true, promptId: saved.id, promptUuid: saved.promptUuid,
								timeSpentWriting: saved.timeSpentWriting,
								timeSpentOnTask: saved.timeSpentOnTask,
								updatedAt: saved.updatedAt,
							} satisfies ExtensionToWebviewMessage);
						}

						void reportPanel.webview.postMessage({
							type: 'reportEditorSaved',
							updatedAt: saved.updatedAt,
						} satisfies ExtensionToWebviewMessage);
					} catch (error) {
						this.logReportDebug('reportEditorSave.persistFailed', {
							panelKey,
							targetPromptId,
							message: error instanceof Error ? error.message : String(error),
						});
						const message = this.formatSaveConflictMessage(error);
						void reportPanel.webview.postMessage({ type: 'error', message } satisfies ExtensionToWebviewMessage);
					}
					break;
				}

				case 'reportEditorGenerate': {
					const targetPromptId = (msg.promptId || promptId).trim();
					if (!targetPromptId) {
						break;
					}

					const storedPrompt = await this.storageService.getPrompt(targetPromptId);
					if (!storedPrompt) {
						void reportPanel.webview.postMessage({ type: 'error', message: 'Не удалось загрузить промпт для генерации отчета.' } satisfies ExtensionToWebviewMessage);
						break;
					}

					try {
						const generatedReportHtml = await this.generateReportHtmlFromPrompt(storedPrompt);
						storedPrompt.report = generatedReportHtml;
						const saved = await this.storageService.savePrompt(storedPrompt, {
							historyReason: 'autosave',
							skipHistory: true,
						});

						if (currentPrompt.id === targetPromptId) {
							currentPrompt.report = storedPrompt.report;
							currentPrompt.updatedAt = saved.updatedAt || currentPrompt.updatedAt;
							this.setPanelPromptRef(panelKey, currentPrompt);
							this.ensureReportEditorBinding(panelKey, currentPrompt);
							postMessage({
								type: 'reportContentUpdated',
								report: storedPrompt.report,
								persisted: true, promptId: saved.id, promptUuid: saved.promptUuid,
								timeSpentWriting: saved.timeSpentWriting,
								timeSpentOnTask: saved.timeSpentOnTask,
								updatedAt: saved.updatedAt,
							});
						}

						void reportPanel.webview.postMessage({ type: 'generatedReport', report: generatedReportHtml } satisfies ExtensionToWebviewMessage);
					} catch (error) {
						const message = error instanceof Error ? error.message : String(error);
						void reportPanel.webview.postMessage({ type: 'error', message } satisfies ExtensionToWebviewMessage);
					}
					break;
				}

				default:
					break;
			}
		});

		this.reportEditorPanels.set(promptId, reportPanel);
	}

	/**
	 * Called when a text document tracked as a content editor is closed.
	 * If the user closed without saving, revert the webview content to the last saved version.
	 */
	private async handleContentEditorClosed(document: vscode.TextDocument): Promise<void> {
		const uriKey = document.uri.toString();
		const panelKey = this.panelKeyByContentEditorUri.get(uriKey);
		if (!panelKey) {
			return;
		}

		const panel = openPanels.get(panelKey);
		const binding = this.contentEditorByPanelKey.get(panelKey);

		// Read the saved content from file to determine if there was a revert
		let savedContent = '';
		try {
			const fileBytes = await vscode.workspace.fs.readFile(document.uri);
			savedContent = Buffer.from(fileBytes).toString('utf-8');
		} catch {
			// File may not exist anymore
		}

		const lastSyncedContent = binding?.lastSyncedContent ?? '';
		const reverted = lastSyncedContent !== savedContent;

		// Clean up binding
		this.clearContentEditorBinding(panelKey);

		if (panel) {
			void panel.webview.postMessage({
				type: 'contentEditorClosed',
				reverted,
				content: savedContent,
			} satisfies ExtensionToWebviewMessage);
		}
	}

	private async openPromptPlanInEditor(panelKey: string, currentPrompt: Prompt): Promise<void> {
		const promptId = (currentPrompt.id || '').trim();
		const promptUuid = (currentPrompt.promptUuid || '').trim();
		if (!promptId || !promptUuid) {
			vscode.window.showWarningMessage('Сначала сохраните промпт, затем откройте план.');
			return;
		}

		const trackedPlanEntry = this.promptPlanByPanelKey.get(panelKey);
		const planUri = trackedPlanEntry?.uri ?? this.storageService.getPromptPlanUri(promptId);
		const openDocument = vscode.workspace.textDocuments.find(document => document.uri.toString() === planUri.toString());
		if (openDocument) {
			await vscode.window.showTextDocument(openDocument, {
				viewColumn: vscode.ViewColumn.Beside,
				preview: false,
				preserveFocus: false,
			});
			return;
		}

		try {
			await vscode.workspace.fs.stat(planUri);
		} catch {
			this.storageService.markInternalWatchedPromptFileWrite(planUri);
			await vscode.workspace.fs.writeFile(planUri, Buffer.from('', 'utf-8'));
			await this.readPromptPlanSnapshot(panelKey, promptId, planUri);
		}

		const doc = await vscode.workspace.openTextDocument(planUri);
		await vscode.window.showTextDocument(doc, {
			viewColumn: vscode.ViewColumn.Beside,
			preview: false,
			preserveFocus: false,
		});
	}

	private async openPromptConfigInEditor(currentPrompt: Prompt): Promise<void> {
		const promptId = (currentPrompt.id || '').trim();
		const promptUuid = (currentPrompt.promptUuid || '').trim();
		if (!promptId || !promptUuid) {
			vscode.window.showWarningMessage('Сначала сохраните промпт, затем откройте config.json.');
			return;
		}

		const configUri = this.storageService.getPromptConfigUri(promptId);
		try {
			const doc = await vscode.workspace.openTextDocument(configUri);
			await vscode.window.showTextDocument(doc, {
				viewColumn: vscode.ViewColumn.Beside,
				preview: false,
				preserveFocus: false,
			});
		} catch {
			vscode.window.showErrorMessage('Не удалось открыть config.json для этого промпта.');
		}
	}

	/**
	 * Called when a content editor document is saved.
	 * Notifies the webview to trigger a prompt save.
	 */
	private async handleContentEditorSaved(document: vscode.TextDocument): Promise<void> {
		const uriKey = document.uri.toString();
		const panelKey = this.panelKeyByContentEditorUri.get(uriKey);
		if (!panelKey) {
			return;
		}

		const panel = openPanels.get(panelKey);
		if (panel) {
			void panel.webview.postMessage({ type: 'contentEditorSaved' } satisfies ExtensionToWebviewMessage);
		}
	}

	/** Normalize legacy string callers and metadata-aware prompt open targets. */
	private normalizePromptOpenTarget(target: string | PromptEditorOpenRequest): PromptEditorOpenRequest {
		const rawId = typeof target === 'string' ? target : target.id;
		const rawPromptUuid = typeof target === 'string' ? '' : target.promptUuid;
		const id = (rawId || '__new__').trim() || '__new__';
		const promptUuid = (rawPromptUuid || '').trim();

		return {
			id,
			...(promptUuid ? { promptUuid } : {}),
			...(typeof target !== 'string' && target.onDraftResolved ? { onDraftResolved: target.onDraftResolved } : {}),
		};
	}

	/** Открывает промпт и сохраняет выбор без задержки интерфейса; проверки: editorPanelManager.test.ts. */
	async openPrompt(target: string | PromptEditorOpenRequest): Promise<void> {
		this.openPromptRequestVersion += 1;
		if (typeof target !== 'string' && target.id === '__new__' && target.promptUuid) {
			const panel = openPanels.get(SINGLE_EDITOR_PANEL_KEY);
			const current = this.panelPromptRefs.get(SINGLE_EDITOR_PANEL_KEY);
			if (panel && this.promptEditorPanels.has(panel)
				&& current?.promptUuid === target.promptUuid && !this.silentClosePanels.has(panel)) {
				this.pendingOpenPromptTarget = null;
				void this.storageService.saveActiveTask(current.id || '__new__', current.promptUuid);
				panel.reveal();
				if (this.inFlightOpen) {
					await this.cancelPromptLoading(panel, target.id, this.inFlightOpen.version);
				}
				return;
			}
		}
		this.pendingOpenPromptTarget = this.normalizePromptOpenTarget(target);
		// Регистрируем выбор сразу: поздняя загрузка не должна затереть более новое выделение в списке.
		const { id, promptUuid } = this.pendingOpenPromptTarget;
		if (id !== '__new__' || !promptUuid) { void this.storageService.saveActiveTask(id, promptUuid); }

		if (!this.openPromptQueue) {
			this.openPromptQueue = this.processPendingOpenPromptRequests().finally(() => {
				this.openPromptQueue = null;
			});
		}

		await this.openPromptQueue;
	}

	/**
	 * Быстро создаёт черновик промпта из сырых введённых данных без открытия editor panel.
	 * Текст попадает в content, а title/description проходят тот же fallback + AI enrichment,
	 * что и при сохранении нового промпта из страницы редактора.
	 */
	public async createQuickAddPrompt(
		content: string,
		options: {
			/** Готовое название из быстрой заметки: фоновый AI его не заменяет. */
			title?: string;
			/** Файлы, копируемые в папку context/ созданного промпта. */
			attachments?: Array<{ path: string; name: string }>;
		} = {},
	): Promise<Prompt | null> {
		const normalizedContent = content.trim();
		if (!normalizedContent) {
			return null;
		}

		const promptToSave = createDefaultPrompt('');
		try {
			await this.applyRecentPromptDefaults(promptToSave);
		} catch {
			// Quick Add should still create a draft even if recent defaults cannot be loaded.
		}
		promptToSave.content = normalizedContent;
		promptToSave.status = 'draft';
		if (options.title?.trim()) {
			promptToSave.title = options.title.trim();
		}

		let aiEnrichmentPlan = this.resolvePromptAiEnrichmentPlan(promptToSave, null);
		// Готовое название не заменяется фоновым AI, даже если описание начинается с него.
		if (options.title?.trim()) {
			aiEnrichmentPlan = {
				...aiEnrichmentPlan,
				needsTitle: false,
				needsAiEnrichment: aiEnrichmentPlan.needsAiEnrichment && aiEnrichmentPlan.needsDescription,
			};
		}
		this.applyPromptFallbacksForPendingAiEnrichment(promptToSave, aiEnrichmentPlan);

		await this.ensurePromptIdMatchesTitle(promptToSave);
		let saved = await this.storageService.savePrompt(promptToSave, {
			historyReason: 'create',
		});
		// Файлы копируются в папку уже сохранённого промпта: заранее созданный каталог занял бы выбранный id,
		// и промпт сохранился бы в соседнюю папку. Фоновое заполнение планируется только после второй записи.
		if (options.attachments && options.attachments.length > 0) {
			saved.contextFiles = await this.copyFilesIntoPromptContext(saved.id, options.attachments);
			saved = await this.storageService.savePrompt(saved, { skipHistory: true });
		}

		if (aiEnrichmentPlan.needsAiEnrichment) {
			void this.scheduleBackgroundAiEnrichment(
				saved.id,
				saved.promptUuid,
				saved.content,
				aiEnrichmentPlan.needsTitle,
				aiEnrichmentPlan.needsDescription,
				SINGLE_EDITOR_PANEL_KEY,
			);
		} else if (!aiEnrichmentPlan.enrichmentAlreadyRunning) {
			this.setPendingPromptAiEnrichmentState(saved.id, saved.promptUuid, null);
		}

		this._onDidSave.fire(saved.id);
		return saved;
	}

	/** Переносит настройки чата из последнего промпта в новый черновик. */
	private async applyRecentPromptDefaults(prompt: Prompt): Promise<void> {
		const promptConfigs = await this.storageService.listPrompts();
		const lastPromptConfig = [...promptConfigs]
			.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())[0];
		if (!lastPromptConfig) {
			return;
		}

		prompt.languages = [...(lastPromptConfig.languages || [])];
		prompt.frameworks = [...(lastPromptConfig.frameworks || [])];
		prompt.skills = [...(lastPromptConfig.skills || [])];
		prompt.mcpTools = [...(lastPromptConfig.mcpTools || [])];
		prompt.hooks = [...(lastPromptConfig.hooks || [])];

		// Для старых конфигураций некорректные значения не заменяют безопасные настройки нового промпта.
		prompt.chatTarget = normalizeChatTarget(lastPromptConfig.chatTarget);
		if (typeof lastPromptConfig.model === 'string') {
			prompt.model = lastPromptConfig.model.trim();
		}
		if (lastPromptConfig.chatMode === 'agent' || lastPromptConfig.chatMode === 'plan') {
			prompt.chatMode = lastPromptConfig.chatMode;
		}
		if (typeof lastPromptConfig.autoStartChatWithXdotool === 'boolean') {
			prompt.autoStartChatWithXdotool = lastPromptConfig.autoStartChatWithXdotool;
		}
		prompt.autoStartOpenCodeChat = lastPromptConfig.autoStartOpenCodeChat === true;
		if (typeof lastPromptConfig.autoStartChat === 'boolean') {
			prompt.autoStartChat = lastPromptConfig.autoStartChat;
		}
	}

	private async processPendingOpenPromptRequests(): Promise<void> {
		while (this.pendingOpenPromptTarget) {
			const target = this.pendingOpenPromptTarget;
			const requestVersion = this.openPromptRequestVersion;
			this.inFlightOpen = { version: requestVersion, target };
			this.pendingOpenPromptTarget = null;
			try {
				await this.openPromptInternal(target, requestVersion);
			} finally {
				this.inFlightOpen = undefined;
				if (target.onDraftResolved && !this.isOpenPromptRequestStale(requestVersion)) {
					const open = this.panelPromptRefs.get(SINGLE_EDITOR_PANEL_KEY);
					target.onDraftResolved(open ? { id: open.id || '__new__', promptUuid: open.promptUuid } : null);
				}
			}
		}
	}

	private isOpenPromptRequestStale(requestVersion: number): boolean {
		return requestVersion !== this.openPromptRequestVersion;
	}

	private createPanelBootId(): string {
		return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
	}

	/** Перезапускает webview с подтверждёнными пользовательскими настройками; tests/editorPanelManager.test.ts. */
	private rebootPromptPanelWebview(
		panelKey: string,
		panel: vscode.WebviewPanel,
		prompt: Prompt,
		promptMessage: ExtensionToWebviewMessage,
	): void {
		const promptTitle = prompt.id ? (prompt.title || prompt.id) : 'New prompt';
		const bootId = this.createPanelBootId();
		// Новый документ использует только подтверждённое состояние, поэтому старые локальные ошибки снимаются.
		this.promptDashboardCollapseOverrides['single-column'].clear();
		this.promptDashboardCollapseOverrides['two-columns'].clear();
		// Незавершённый optimistic layout нужен загрузчикам, но не является сохранённым bootstrap.
		const promptDashboardLayouts = this.stateService.getPromptDashboardLayouts();
		const { collapsedSections, sectionOrder } = promptDashboardLayouts[this.promptDashboardLayoutMode];
		// Новое дерево webview начинает с подтверждённого вида; прежний несохранённый вид больше не отображается.
		this.promptDashboardLayoutsState = promptDashboardLayouts;
		this.syncPromptDashboardCollapsedState();
		if (promptMessage.type === 'prompt') {
			promptMessage.promptDashboardLayouts = promptDashboardLayouts;
		}
		this.panelBootIds.set(panelKey, bootId);
		const previousForm = this.panelPromptRefs.get(panelKey);
		if (previousForm) {
			this.pendingEditorFolders.delete(previousForm);
			this.observedEditorFields.delete(previousForm);
		}
		this.pendingReadyPromptMessages.set(panelKey, promptMessage);
		panel.webview.html = getWebviewHtml(
			panel.webview,
			this.extensionUri,
			'dist/webview/editor.js',
			`Prompt: ${promptTitle}`,
			vscode.env.language,
			bootId,
			[],
			{
				__PROMPT_DASHBOARD_COLLAPSED_SECTIONS__: collapsedSections,
				__PROMPT_DASHBOARD_SECTION_ORDER__: sectionOrder,
				__PROMPT_DASHBOARD_LAYOUTS__: promptDashboardLayouts,
				__PROMPT_EDITOR_LAYOUT__: this.stateService.getPromptEditorLayout(),
				__PROMPT_WORKSPACE_NAME__: this.getPromptHeaderWorkspaceName(),
				__PROMPT_DASHBOARD_PREFERENCES__: this.stateService.getPromptDashboardPreferences(),
			},
		);
	}

	/** Актуализирует ready-payload, включая подтверждённые настройки; tests/editorPanelManager.test.ts. */
	private consumePendingReadyPromptMessage(panelKey: string): ExtensionToWebviewMessage | undefined {
		const promptMessage = this.pendingReadyPromptMessages.get(panelKey);
		if (promptMessage) {
			this.pendingReadyPromptMessages.delete(panelKey);
		}
		if (promptMessage?.type === 'prompt') {
			// Между подготовкой HTML и ready могли завершиться сохранения общих настроек виджетов.
			const layouts = this.stateService.getPromptDashboardLayouts();
			// Раннее локальное действие заменяет объект профилей и защищает видимую политику от позднего ready.
			if (this.promptDashboardLayoutsState === promptMessage.promptDashboardLayouts) {
				this.promptDashboardLayoutsState = layouts;
				this.syncPromptDashboardCollapsedState();
			}
			promptMessage.promptDashboardLayouts = layouts;
			promptMessage.promptDashboardCollapsedSections = layouts[this.promptDashboardLayoutMode].collapsedSections;
			promptMessage.promptDashboardSectionOrder = layouts[this.promptDashboardLayoutMode].sectionOrder;
			promptMessage.promptDashboardPreferences = this.stateService.getPromptDashboardPreferences();
			promptMessage.editorLayout = this.stateService.getPromptEditorLayout();
			/** Сохранённый prompt мог устареть целиком во время перезапуска webview. */
			const currentPrompt = this.panelPromptRefs.get(panelKey);
			if (promptMessage.prompt && currentPrompt && this.isSamePromptIdentity(promptMessage.prompt, currentPrompt)) {
				promptMessage.prompt = JSON.parse(JSON.stringify(currentPrompt)) as Prompt;
			}
			const pendingAiEnrichment = this.getPendingPromptAiEnrichmentState(promptMessage.prompt);
			delete promptMessage.aiEnrichment;
			if (pendingAiEnrichment) {
				promptMessage.aiEnrichment = pendingAiEnrichment;
			}
		}
		return promptMessage;
	}

	private resolvePromptAiEnrichmentKey(promptId?: string | null, promptUuid?: string | null): string | null {
		const normalizedPromptUuid = (promptUuid || '').trim();
		if (normalizedPromptUuid) {
			return `uuid:${normalizedPromptUuid}`;
		}

		const normalizedPromptId = (promptId || '').trim();
		if (normalizedPromptId) {
			return `id:${normalizedPromptId}`;
		}

		return null;
	}

	private getPendingPromptAiEnrichmentState(
		prompt?: Pick<Prompt, 'id' | 'promptUuid'> | null,
	): { title: boolean; description: boolean } | undefined {
		const key = this.resolvePromptAiEnrichmentKey(prompt?.id, prompt?.promptUuid);
		if (!key) {
			return undefined;
		}

		const state = this.pendingPromptAiEnrichmentStates.get(key);
		if (!state || (!state.title && !state.description)) {
			return undefined;
		}

		return {
			title: Boolean(state.title),
			description: Boolean(state.description),
		};
	}

	/** Detect an active runtime lock that freezes prompt id after chat start. */
	private hasRuntimePromptIdLock(prompt?: Pick<Prompt, 'id' | 'promptUuid'> | null): boolean {
		const key = this.resolvePromptAiEnrichmentKey(prompt?.id, prompt?.promptUuid);
		return Boolean(key && this.promptIdLocksAfterChatStart.has(key));
	}

	/** Freeze prompt id for the current prompt once chat start should own the folder path. */
	private lockPromptIdAfterChatStart(prompt?: Pick<Prompt, 'id' | 'promptUuid'> | null): void {
		const key = this.resolvePromptAiEnrichmentKey(prompt?.id, prompt?.promptUuid);
		if (!key) {
			return;
		}

		this.promptIdLocksAfterChatStart.add(key);
	}

	/** Drop the runtime freeze only when chat start did not end up with a bound session. */
	private unlockPromptIdAfterChatStart(
		prompt?: Pick<Prompt, 'id' | 'promptUuid' | 'chatSessionIds'> | null,
	): void {
		if ((prompt?.chatSessionIds?.length || 0) > 0) {
			return;
		}

		const key = this.resolvePromptAiEnrichmentKey(prompt?.id, prompt?.promptUuid);
		if (!key) {
			return;
		}

		this.promptIdLocksAfterChatStart.delete(key);
	}

	private setPendingPromptAiEnrichmentState(
		promptId?: string | null,
		promptUuid?: string | null,
		state?: { title: boolean; description: boolean } | null,
	): void {
		const key = this.resolvePromptAiEnrichmentKey(promptId, promptUuid);
		if (!key) {
			return;
		}

		const previousState = this.pendingPromptAiEnrichmentStates.get(key);
		const nextState = state && (state.title || state.description)
			? {
				title: Boolean(state.title),
				description: Boolean(state.description),
			}
			: null;
		const hasStateChanged = (previousState?.title || false) !== (nextState?.title || false)
			|| (previousState?.description || false) !== (nextState?.description || false);

		if (nextState) {
			this.pendingPromptAiEnrichmentStates.set(key, nextState);
		} else {
			this.pendingPromptAiEnrichmentStates.delete(key);
		}

		if (!hasStateChanged) {
			return;
		}

		const normalizedPromptId = (promptId || '').trim();
		if (!normalizedPromptId) {
			return;
		}

		const normalizedPromptUuid = (promptUuid || '').trim();
		this._onDidPromptAiEnrichmentStateChange.fire({
			promptId: normalizedPromptId,
			...(normalizedPromptUuid ? { promptUuid: normalizedPromptUuid } : {}),
			title: Boolean(nextState?.title),
			description: Boolean(nextState?.description),
		});
	}

	/** Собирает снимок промпта с текущей политикой загрузки и подтверждёнными preferences. */
	private buildPromptMessage(
		prompt: Prompt,
		options: {
			reason?: 'open' | 'save' | 'sync' | 'ai-enrichment' | 'external-config';
			previousId?: string;
			movedFromId?: string;
			requestId?: string;
			openRequestVersion?: number;
			editorViewState?: EditorPromptViewState;
		} = {},
	): ExtensionToWebviewMessage {
		const pendingAiEnrichment = this.getPendingPromptAiEnrichmentState(prompt);
		const promptDashboardCollapsedSections = this.getPromptDashboardCollapsedSections();
		const promptDashboardSectionOrder = this.getPromptDashboardSectionOrder();
		const owner = this.panelPromptRefs.get(SINGLE_EDITOR_PANEL_KEY);
		const recovered = options.reason === 'open' && owner?.id === prompt.id
			&& owner.promptUuid === prompt.promptUuid && this.getRecoveryKey(owner);

		return {
			type: 'prompt',
			prompt,
			...(recovered ? { recoveredDraft: true } : {}),
			editorLayout: this.stateService.getPromptEditorLayout(),
			...options,
			promptDashboardCollapsedSections,
			promptDashboardSectionOrder,
			promptDashboardLayouts: this.promptDashboardLayoutsState,
			promptDashboardPreferences: this.stateService.getPromptDashboardPreferences(),
			...(pendingAiEnrichment ? { aiEnrichment: pendingAiEnrichment } : {}),
		};
	}

	/** Build a prompt-loading message tied to one open request. */
	private buildPromptLoadingMessage(
		promptId: string,
		promptUuid?: string | null,
		openRequestVersion?: number,
		editorViewState?: EditorPromptViewState,
	): ExtensionToWebviewMessage {
		const normalizedPromptId = (promptId || '__new__').trim() || '__new__';
		const normalizedPromptUuid = (promptUuid || '').trim();
		const promptDashboardCollapsedSections = this.getPromptDashboardCollapsedSections();
		const promptDashboardSectionOrder = this.getPromptDashboardSectionOrder();

		return {
			type: 'promptLoading',
			promptId: normalizedPromptId,
			...(normalizedPromptUuid ? { promptUuid: normalizedPromptUuid } : {}),
			...(typeof openRequestVersion === 'number' ? { openRequestVersion } : {}),
			...(editorViewState ? { editorViewState } : {}),
			promptDashboardCollapsedSections,
			promptDashboardSectionOrder,
			promptDashboardLayouts: this.promptDashboardLayoutsState,
		};
	}

	/** Notify the current webview that a prompt switch is waiting on host-side work. */
	private postPromptLoading(
		panel: vscode.WebviewPanel,
		promptId: string,
		promptUuid?: string | null,
		openRequestVersion?: number,
		editorViewState?: EditorPromptViewState,
	): void {
		const startedAt = Date.now();
		const normalizedPromptId = (promptId || '__new__').trim() || '__new__';
		this.logReportDebug('promptLoading.post', {
			promptId: normalizedPromptId,
			promptUuid: (promptUuid || '').trim(),
			openRequestVersion: openRequestVersion ?? null,
			activeTab: editorViewState?.activeTab,
			branchesExpanded: editorViewState?.branchesExpanded ?? false,
			branchesExpandedManual: editorViewState?.branchesExpandedManual ?? false,
			contentHeights: editorViewState?.contentHeights || {},
			sectionHeights: editorViewState?.sectionHeights || {},
			sectionCount: Object.keys(editorViewState?.sectionHeights || {}).length,
		});
		try {
			const postResult = panel.webview.postMessage(this.buildPromptLoadingMessage(
				promptId,
				promptUuid,
				openRequestVersion,
				editorViewState,
			));
			void Promise.resolve(postResult).then(() => {
				this.logReportDebug('promptLoading.posted', {
					promptId: normalizedPromptId,
					openRequestVersion: openRequestVersion ?? null,
					durationMs: Date.now() - startedAt,
				});
			}, () => undefined);
		} catch {
			// If the webview is still booting, the ready cycle will hydrate the latest prompt.
		}
	}

	/** Restore the current prompt shell if an active prompt switch cannot finish. */
	private async cancelPromptLoading(
		panel: vscode.WebviewPanel,
		promptId: string,
		openRequestVersion: number,
	): Promise<void> {
		try {
			await panel.webview.postMessage({
				type: 'promptLoadingCancelled',
				promptId: (promptId || '__new__').trim() || '__new__',
				openRequestVersion,
			} satisfies ExtensionToWebviewMessage);
		} catch {
			// Ignore transient postMessage failures while the webview reloads.
		}
	}

	/** Queue editor layout-state persistence outside prompt open/save critical paths. */
	private enqueuePromptEditorViewStateSave(
		source: EditorPromptViewStateKeySource | null | undefined,
		state: EditorPromptViewState,
	): void {
		const queueKey = this.getPromptEditorViewStateSaveQueueKey(source);
		const normalizedState = normalizeEditorPromptViewState(state);
		this.pendingPromptEditorViewStateSaves.set(
			queueKey,
			{ source, state: normalizedState },
		);
		this.latestPromptEditorViewStateByQueueKey.set(queueKey, normalizedState);
		this.logReportDebug('editorViewStateSave.queued', {
			queueKey,
			promptId: source?.promptId || '',
			promptUuid: source?.promptUuid || '',
			activeTab: normalizedState.activeTab,
			branchesExpanded: normalizedState.branchesExpanded,
			branchesExpandedManual: normalizedState.branchesExpandedManual,
			contentHeights: normalizedState.contentHeights,
			sectionHeights: normalizedState.sectionHeights,
			sectionCount: Object.keys(normalizedState.sectionHeights || {}).length,
			queueSize: this.pendingPromptEditorViewStateSaves.size,
		});
		if (this.promptEditorViewStateSaveFlushScheduled) {
			return;
		}
		this.promptEditorViewStateSaveFlushScheduled = true;
		this.promptEditorViewStateSaveQueue = this.promptEditorViewStateSaveQueue
			.catch(() => undefined)
			.then(async () => {
				this.promptEditorViewStateSaveFlushScheduled = false;
				const pendingSaves = Array.from(this.pendingPromptEditorViewStateSaves.values());
				this.pendingPromptEditorViewStateSaves.clear();
				for (const pendingSave of pendingSaves) {
					const saveStartedAt = Date.now();
					try {
						await this.stateService.savePromptEditorViewState(pendingSave.source, pendingSave.state);
						this.logReportDebug('editorViewStateSave.persisted', {
							promptId: pendingSave.source?.promptId || '',
							promptUuid: pendingSave.source?.promptUuid || '',
							durationMs: Date.now() - saveStartedAt,
							sectionCount: Object.keys(pendingSave.state.sectionHeights || {}).length,
						});
					} catch {
						// Layout state is opportunistic; prompt open/save must not fail because of it.
					}
				}
			});
		void this.promptEditorViewStateSaveQueue.catch(() => undefined);
	}

	private enqueuePendingPanelMessage(panelKey: string, message: ExtensionToWebviewMessage): void {
		const pending = (this.pendingPanelMessages.get(panelKey) || []).filter(item => {
			if (item.type !== 'triggerStartChat' || message.type !== 'triggerStartChat') {
				return true;
			}

			return (item.promptId || '').trim() !== (message.promptId || '').trim();
		});
		pending.push(message);
		this.pendingPanelMessages.set(panelKey, pending);
	}

	private postMessageToPanelIfReady(panelKey: string, message: ExtensionToWebviewMessage, promptId?: string): boolean {
		const panel = openPanels.get(panelKey);
		if (!panel || this.silentClosePanels.has(panel)) {
			return false;
		}

		const normalizedPromptId = (promptId || '').trim();
		if (normalizedPromptId) {
			const currentPromptId = (this.panelPromptRefs.get(panelKey)?.id || '__new__').trim() || '__new__';
			if (currentPromptId !== normalizedPromptId) {
				return false;
			}
		}

		try {
			void panel.webview.postMessage(message);
			return true;
		} catch {
			return false;
		}
	}

	/** Отправляет сообщение в актуальную панель и возвращает подтверждение доставки. */
	private async postMessageToCurrentPanel(
		panelKey: string,
		message: ExtensionToWebviewMessage,
	): Promise<boolean> {
		const panel = this.resolveOpenEditorPanel(panelKey);
		if (!panel || !this.promptEditorPanels.has(panel) || this.silentClosePanels.has(panel)) {
			return false;
		}

		try {
			return await panel.webview.postMessage(message);
		} catch {
			// Игнорируем временную ошибку доставки во время перезапуска webview.
			return false;
		}
	}

	private flushPendingPanelMessages(panelKey: string, panel: vscode.WebviewPanel, currentPrompt: Prompt): void {
		const pending = this.pendingPanelMessages.get(panelKey);
		if (!pending?.length) {
			return;
		}

		const currentPromptId = (currentPrompt.id || '__new__').trim() || '__new__';
		const remaining: ExtensionToWebviewMessage[] = [];

		for (const message of pending) {
			if (message.type === 'triggerStartChat') {
				const targetPromptId = (message.promptId || '').trim() || currentPromptId;
				if (targetPromptId !== currentPromptId) {
					remaining.push(message);
					continue;
				}
			}

			try {
				void panel.webview.postMessage(message);
			} catch {
				remaining.push(message);
			}
		}

		if (remaining.length > 0) {
			this.pendingPanelMessages.set(panelKey, remaining);
			return;
		}

		this.pendingPanelMessages.delete(panelKey);
	}

	/** Resolve the prompt identity persisted by the webview so a restored panel can be adopted. */
	private resolveRevivedPromptOpenTarget(state: unknown): PromptOpenTarget | null {
		const stateRecord = state && typeof state === 'object'
			? state as Record<string, unknown>
			: {};
		const identityValue = stateRecord[EDITOR_WEBVIEW_PROMPT_IDENTITY_STATE_KEY];
		const identityRecord = identityValue && typeof identityValue === 'object'
			? identityValue as Record<string, unknown>
			: null;
		const identityId = identityRecord ? String(identityRecord.id || '').trim() : '';
		const identityPromptUuid = identityRecord ? String(identityRecord.promptUuid || '').trim() : '';
		if (identityId || identityPromptUuid) {
			return {
				id: identityId || identityPromptUuid,
				...(identityPromptUuid ? { promptUuid: identityPromptUuid } : {}),
			};
		}

		const startupRestoreState = this.stateService.getStartupEditorRestoreState();
		const sidebarState = this.stateService.getSidebarState();
		const fallbackPromptUuid = (sidebarState.selectedPromptUuid || '').trim();
		const fallbackPromptId = (
			startupRestoreState.promptId
			|| this.stateService.getLastPromptId()
			|| sidebarState.selectedPromptId
			|| ''
		).trim();
		if (!fallbackPromptId && !fallbackPromptUuid) {
			return null;
		}

		return {
			id: fallbackPromptId || fallbackPromptUuid,
			...(fallbackPromptUuid ? { promptUuid: fallbackPromptUuid } : {}),
		};
	}

	/** Записывает последние локальные правки до очистки формы и отслеживаемых файлов. */
	private async closePromptEditorPanel(panelKey: string, panel: vscode.WebviewPanel, isRu: boolean): Promise<void> {
		const linkedKeys = [...openPanels.entries()].filter(([, p]) => p === panel).map(([key]) => key);
		const disposedCurrentEditorPanel = linkedKeys.includes(SINGLE_EDITOR_PANEL_KEY);
		const silent = this.silentClosePanels.delete(panel);
		if (!linkedKeys.length) { return; }
		this.clearPromptDashboardReactiveRefreshTimer(panelKey, true);
		this.promptDashboardPendingRefreshOnReveal.delete(panelKey);
		this.promptDashboardVisibleRefreshGraceUntilByPanel.delete(panelKey);
		if (disposedCurrentEditorPanel) { this.promptDashboardService.pauseActiveScope('panel-closed'); }
		try {
			await this.promptVoiceService.cancel(panelKey);
			await this.awaitPendingReportPersist(this.panelPromptRefs.get(panelKey)?.id);
			if (!silent && openPanels.get(panelKey) === panel) {
				try {
					await this.flushPanelEdits(panelKey);
				} catch (error) {
					// Для временного отказа повторяем обычную проверку владельца и запись свежей ревизии один раз.
					const code = (error as NodeJS.ErrnoException | null)?.code;
					if (!code || !['EBUSY', 'EAGAIN', 'EINTR', 'ELOCKED', 'Unavailable'].includes(code)) { throw error; }
					await this.flushPanelEdits(panelKey);
				}
			}
		} catch (error) {
			const message = this.formatSaveConflictMessage(error);
			const draft = this.panelLatestPromptSnapshots.get(panelKey) || this.panelPromptRefs.get(panelKey);
			if (!silent && draft && openPanels.get(panelKey) === panel) {
				await this.openPromptRecovery(draft, this.panelBasePrompts.get(panelKey) || null, this.panelPromptRefs.get(panelKey), message, isRu);
			} else {
				vscode.window.showErrorMessage(isRu ? `Ошибка сохранения: ${message}` : `Save error: ${message}`);
			}
		}
		for (const key of linkedKeys) {
			if (openPanels.get(key) !== panel) { continue; }
			const closed = this.panelPromptRefs.get(key);
			const opening = this.pendingOpenPromptTarget ?? this.inFlightOpen?.target;
			if (!this.isShuttingDown && closed && !closed.id
				&& !(opening?.id === '__new__' && opening.promptUuid === closed.promptUuid)) {
				this.draftClosed.fire(closed.promptUuid);
			}
			this.clearPromptDashboardReactiveRefreshTimer(key, true);
			this.promptDashboardPendingRefreshOnReveal.delete(key);
			this.promptDashboardVisibleRefreshGraceUntilByPanel.delete(key);
			this.disposeGitOverlaySession(key);
			openPanels.delete(key);
			this.panelPromptRefs.delete(key);
			this.panelBootIds.delete(key);
			this.pendingReadyPromptMessages.delete(key);
			this.panelForceMainTabOnNextOpen.delete(key);
			this.pendingPanelMessages.delete(key);
			this.chatTrackingDisposables.get(key)?.dispose();
			this.chatTrackingDisposables.delete(key);
			this.panelDirtySetters.delete(key);
			this.panelDirtyFlags.delete(key);
			this.panelPromptConfigFieldChangedAt.delete(key);
			this.panelLatestPromptSnapshots.delete(key);
			this.panelBasePrompts.delete(key);
			this.clearContentEditorBinding(key);
			this.clearReportEditorBinding(key);
			this.clearPromptPlanTracking(key);
		}

		if (disposedCurrentEditorPanel && !this.isShuttingDown && !openPanels.has(SINGLE_EDITOR_PANEL_KEY)) {
			await this.stateService.saveStartupEditorRestoreState(false, null);
		}
	}

	/** При ошибке основного хранилища открывает сохранённый JSON либо отдельный документ для «Сохранить как». */
	private async openPromptRecovery(draft: Prompt, base: Prompt | null, owner: Prompt | undefined, message: string, isRu: boolean): Promise<void> {
		const key = this.recoveryFolderKey(draft);
		const backup = { draft: structuredClone(draft), base: base && structuredClone(base) };
		const reportEdit = owner && this.localReportEdits.get(owner);
		if (backup.base && reportEdit) { backup.base.report = reportEdit.base; }
		// При повторном отказе сохраняем последнюю правку, даже если форма успела поменять имя папки.
		const previousKey = this.getRecoveryKey(owner);
		if (previousKey) {
			this.recoveryDrafts.delete(previousKey);
			this.recoveryDrafts.set(key, backup);
		}
		let uri: vscode.Uri | undefined;
		try { uri = await this.stateService.writePromptRecovery(draft); } catch { /* Остаётся локальный документ редактора. */ }
		let notice: string;
		try {
			await this.showRecoveryDocument(draft, uri);
			notice = uri
				? (isRu ? 'Открыта сохранённая копия черновика.' : 'A saved copy of the draft is open.')
				: (isRu ? 'Черновик открыт отдельно. Сохраните его через «Сохранить как».' : 'The draft is open in a separate document. Use Save As to keep it.');
		} catch {
			if (uri) {
				const file = `prompt-recovery/${path.basename(uri.fsPath)}`;
				notice = isRu ? `Копия в хранилище расширения: ${file}` : `Copy in extension storage: ${file}`;
			} else {
				this.recoveryDrafts.set(key, backup);
				const action = isRu ? 'Открыть копию черновика' : 'Open Draft Copy';
				notice = isRu ? 'Черновик доступен в этом окне через команду Prompt Manager: Open Recovery Draft.'
					: 'Use Prompt Manager: Open Recovery Draft in this window to open a separate copy.';
				// Закрытие вкладки завершается сразу, независимо от выбора в уведомлении.
				void Promise.resolve(vscode.window.showErrorMessage(
					isRu ? `Ошибка сохранения: ${message}. ${notice}` : `Save error: ${message}. ${notice}`, action,
				)).then(async selected => { if (selected === action) { await this.openRecoveryDraft(key); } }, () => undefined);
				return;
			}
		}
		vscode.window.showErrorMessage(isRu ? `Ошибка сохранения: ${message}. ${notice}` : `Save error: ${message}. ${notice}`);
	}

	/** Без URI открывается копия для «Сохранить как», независимая от исходной папки. */
	private async showRecoveryDocument(draft: Prompt, uri?: vscode.Uri): Promise<void> {
		const doc = uri ? await vscode.workspace.openTextDocument(uri) : await vscode.workspace.openTextDocument({
			language: 'json', content: JSON.stringify(draft, null, 2),
		});
		await vscode.window.showTextDocument(doc, { preview: false });
	}

	/** Открывает отдельный JSON из памяти, даже если исходную папку переместили или занял другой промпт. */
	async openRecoveryDraft(key?: string): Promise<void> {
		const isRu = vscode.env.language.startsWith('ru');
		if (!key && this.recoveryDrafts.size > 1) {
			const options = [...this.recoveryDrafts].map(([entryId, { draft }]) => ({
				entryId, label: draft.title || draft.id || (isRu ? 'Новый промпт' : 'New prompt'),
				description: draft.archived ? `archive/${draft.id}` : draft.id,
				detail: draft.promptUuid,
			}));
			const selected = await vscode.window.showQuickPick(options, {
				placeHolder: isRu ? 'Выберите резервный черновик' : 'Select a recovery draft',
			});
			if (!selected) { return; }
			key = selected.entryId;
		}
		const entry = key ? this.recoveryDrafts.get(key) : this.recoveryDrafts.values().next().value;
		if (!entry) {
			void vscode.window.showInformationMessage(isRu ? 'В этом окне нет такого резервного черновика.' : 'No matching recovery draft in this window.');
			return;
		}
		try {
			await this.showRecoveryDocument(entry.draft);
		} catch {
			void vscode.window.showErrorMessage(isRu ? 'Не удалось открыть редактор. Черновик остаётся в памяти этого окна.'
				: 'Could not open the editor. The recovery draft is still available in this window.');
		}
	}

	/** Переоткрытая копия с тем же UUID не должна снять резерв другой формы. */
	private getRecoveryKey(owner?: Prompt): string | undefined {
		if (!owner) { return undefined; }
		for (const [key, entry] of this.recoveryDrafts) {
			if (entry.owner === owner) { return key; }
		}
		return undefined;
	}

	/** Архивная и активная папки могут одновременно содержать копии с одинаковыми именем и UUID. */
	private recoveryFolderKey(prompt: Pick<Prompt, 'id' | 'promptUuid' | 'archived'>): string {
		return `${prompt.archived ? 'archive' : 'active'}:${buildSaveQueueKey(prompt.promptUuid, prompt.id)}`;
	}

	/** Attach the shared prompt editor lifecycle to a live or revived webview panel. */
	private attachPromptEditorPanelRuntime(
		panelKey: string,
		panel: vscode.WebviewPanel,
		setPanelDirty: (value: boolean) => void,
	): void {
		const isRu = vscode.env.language.startsWith('ru');

		// Номер принятого ответа позволяет показывать промежуточную ширину даже при медленном Tunnel.
		let layoutRevision = 0;
		let acceptedRevision = 0;
		let dashboardHidden = false;
		// Ширина, сообщённая страницей, связывает асинхронный ответ с конкретным событием resize.
		let latestViewportWidth: number | undefined;
		// Физическое окно меняется при смене активной группы, но не при перетаскивании её границы.
		let windowScope: { activeColumn: number; result: Promise<DashboardChatWindow | undefined> } | undefined;
		const readWindowScope = (activeColumn: number) => {
			if (windowScope?.activeColumn !== activeColumn) {
				windowScope = { activeColumn, result: readVisibleDashboardChatViews() };
			}
			return windowScope.result;
		};
		/** Обновляет видимую страницу, в том числе после повторной загрузки того же webview. */
		const syncGroupLayout = async (groupsChanged = false): Promise<void> => {
			const revision = ++layoutRevision;
			if (groupsChanged) {
				acceptedRevision = revision;
				windowScope = undefined;
			}
			if (!panel.visible) return;
			const viewportWidth = latestViewportWidth;
			const geometry = await this.readPromptEditorGroupGeometry(panel, readWindowScope)
				.catch(() => ({ singleGroup: false, hideDashboard: false }));
			if (revision < acceptedRevision || !panel.visible) return;
			acceptedRevision = revision;
			if (!geometry) return;
			dashboardHidden = geometry.hideDashboard ?? dashboardHidden;
			await this.resolvePanelPostMessageCallback(panel)({
				type: 'promptEditorGroupLayoutChanged', ...geometry, hideDashboard: dashboardHidden, viewportWidth,
			});
		};
		const groupChanges = vscode.window.tabGroups.onDidChangeTabGroups(() => { void syncGroupLayout(true); });
		this.promptEditorPanels.add(panel);
		panel.onDidDispose(() => {
			acceptedRevision = ++layoutRevision;
			groupChanges.dispose();
			this.promptEditorPanels.delete(panel);
		});

		panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'sidebar-icon.svg');

		panel.onDidDispose(() => {
			const close = this.closePromptEditorPanel(panelKey, panel, isRu).catch(error => {
				vscode.window.showErrorMessage(this.formatSaveConflictMessage(error));
			});
			if (openPanels.get(panelKey) === panel) {
				this.pendingEditorClose = close;
				void close.finally(() => { if (this.pendingEditorClose === close) { this.pendingEditorClose = null; } });
			}
			return close;
		});

		panel.onDidChangeViewState((event) => {
			void syncGroupLayout(true);
			if (!event.webviewPanel.visible) {
				// Host останавливает polling, даже если скрытое webview не успело отправить false.
				this.promptDashboardService.setDockerLiveMetricsVisibility(false);
				void event.webviewPanel.webview.postMessage({ type: 'clearNotice' } satisfies ExtensionToWebviewMessage);
				if (
					(this.promptDashboardReactiveProjectsByPanel.get(panelKey)?.size || 0) > 0
					|| this.promptDashboardReactiveFileRefreshByPanel.has(panelKey)
					|| this.promptDashboardReactiveGitRefreshByPanel.has(panelKey)
				) {
					this.promptDashboardPendingRefreshOnReveal.add(panelKey);
				}
				this.clearPromptDashboardReactiveRefreshTimer(panelKey);
				if (!this.hasActiveGitReactiveConsumers()) {
					this.disposeGitOverlayReactiveSources();
				}
				return;
			}

			void event.webviewPanel.webview.postMessage({ type: 'clearNotice' } satisfies ExtensionToWebviewMessage);
			// При показе догоняем изменения прогресса, пропущенные во время скрытия вкладки.
			void this.syncAgentProgressForPanel(panelKey);
			void this.refreshPromptReportForPanel(panelKey, event.webviewPanel);
			void this.ensureGitOverlayReactiveSources();
			const promptRef = this.panelPromptRefs.get(panelKey);
			const visibleRefreshGraceUntil = this.promptDashboardVisibleRefreshGraceUntilByPanel.get(panelKey) || 0;
			const shouldSkipBootstrapDashboardRefresh = visibleRefreshGraceUntil > Date.now();
			const shouldRefreshAfterHiddenChanges = this.promptDashboardPendingRefreshOnReveal.delete(panelKey);
			if (visibleRefreshGraceUntil > 0) {
				this.promptDashboardVisibleRefreshGraceUntilByPanel.delete(panelKey);
			}
			if (promptRef) {
				void this.syncPromptPlanSnapshot(panelKey, promptRef);
				if (shouldRefreshAfterHiddenChanges) {
					void this.runPromptDashboardReactiveRefreshForPanel(panelKey);
				} else if (!shouldSkipBootstrapDashboardRefresh) {
					this.hooksOutput.appendLine(`[dashboard-refresh] panel=${panelKey} skipped visible refresh; no hidden git changes detected`);
				}
			}
		});

		// Handle messages.
		panel.webview.onDidReceiveMessage(
			async (msg: WebviewToExtensionMessage) => {
				// Геометрия доступна уже при монтировании страницы, до загрузки данных промпта.
				if (msg.type === 'requestPromptEditorGroupLayout') {
					latestViewportWidth = typeof msg.viewportWidth === 'number' && Number.isFinite(msg.viewportWidth) && msg.viewportWidth > 0
						? msg.viewportWidth : undefined;
					await syncGroupLayout();
					return;
				}
				const currentPrompt = this.panelPromptRefs.get(panelKey);
				if (!currentPrompt) {
					return;
				}
				if (msg.type === 'promptExternalConfigApplied') {
					const pending = this.pendingEditorFolders.get(currentPrompt);
					if (!msg.bootId || msg.bootId !== this.panelBootIds.get(panelKey) || msg.promptUuid !== currentPrompt.promptUuid
						|| (msg.id !== currentPrompt.id && !pending?.sources.has(msg.id)) || !Array.isArray(msg.fields)) { return; }
					const previous = this.observedEditorFields.get(currentPrompt);
					const revision = (previous?.revision || 0) + 1;
					const fields = new Map(previous?.fields);
					for (const change of msg.fields) {
						if (change && PROMPT_FORM_SYNC_FIELDS.includes(change.field)) {
							fields.set(change.field, { revision, value: change.value, formValue: change.value });
							if (change.field === 'report') { this.localReportEdits.delete(currentPrompt); }
						}
					}
					this.observedEditorFields.set(currentPrompt, { revision, fields });
					return;
				}
				if (msg.type === 'ready') {
					const activeBootId = this.panelBootIds.get(panelKey) || '';
					if (activeBootId && (msg.bootId || '') !== activeBootId) {
						return;
					}
				}
				// Страница уже закрыта: её отложенный снимок не должен записать ни новую форму, ни копию в старой папке.
				if ((msg.type === 'markDirty' || msg.type === 'savePrompt') && msg.bootId
					&& msg.bootId !== this.panelBootIds.get(panelKey)) { return; }
				if (msg.type === 'debugLog') {
					this.logReportDebug(`webview.${msg.scope}.${msg.message}`, msg.payload && typeof msg.payload === 'object'
						? msg.payload as Record<string, unknown>
						: { value: msg.payload ?? null });
					return;
				}
				if (msg.type === 'markDirty') {
					const incoming = msg.prompt;
					const moved = this.matchPendingEditorFolder(currentPrompt, msg.prompt, panelKey, msg.bootId, msg.folderIdOnly);
					if (moved && msg.prompt && (!msg.promptId || msg.promptId === (msg.prompt.id || '__new__'))) {
						msg.prompt = this.rebaseEditorForm(moved.base, msg.prompt, moved.saved);
						msg.promptId = msg.prompt.id;
					} else if (msg.prompt?.id && msg.prompt.id === currentPrompt.id && msg.prompt.promptUuid === currentPrompt.promptUuid) {
						const observed = this.observedEditorFields.get(currentPrompt);
						const base = this.panelBasePrompts.get(panelKey);
						if (observed && base) { msg.prompt = this.rebaseEditorForm(this.withObservedFields(base, undefined, observed), msg.prompt, base); }
					}
					if ((currentPrompt.id && msg.prompt && !msg.prompt.id)
						|| this.isStalePromptMessage(currentPrompt, msg.prompt, msg.promptId)) {
						return;
					}
					if (msg.dirty && incoming) {
						const base = moved?.base || this.withObservedFields(this.panelBasePrompts.get(panelKey) || currentPrompt,
							undefined, this.observedEditorFields.get(currentPrompt));
						this.recordReportEdit(currentPrompt, base.report || '', incoming.report || '');
					}

					const latestPromptState = this.panelLatestPromptSnapshots.get(panelKey) || null;
					const previousLanguages = latestPromptState?.languages || currentPrompt.languages;
					const previousFrameworks = latestPromptState?.frameworks || currentPrompt.frameworks;
					const previousCurrentReport = currentPrompt.report || '';

					this.panelDirtyFlags.set(panelKey, msg.dirty);
					this.setPanelLatestLocalPromptRevision(panelKey, msg.localRevision);
					this.setPanelPromptConfigFieldChangedAt(panelKey, msg.dirty ? msg.configFieldChangedAt || null : null);
					if (msg.prompt) {
						Object.assign(currentPrompt, msg.prompt);
						this.setPanelPromptRef(panelKey, currentPrompt);
						this.panelLatestPromptSnapshots.set(panelKey, JSON.parse(JSON.stringify(msg.prompt)));
					} else if (msg.dirty && !latestPromptState) {
						this.panelLatestPromptSnapshots.set(panelKey, JSON.parse(JSON.stringify(currentPrompt)));
					} else if (!msg.dirty) {
						this.panelLatestPromptSnapshots.set(panelKey, null);
					}

					const updatedLatestPromptState = this.panelLatestPromptSnapshots.get(panelKey) || null;

					const debugReportSource = msg.prompt?.report
						?? updatedLatestPromptState?.report
						?? currentPrompt.report
						?? '';
					this.logReportDebug('markDirty', {
						panelKey,
						dirty: msg.dirty,
						reportLength: debugReportSource.length,
						reportPreview: this.reportDebugPreview(debugReportSource),
					});

					if (msg.prompt && currentPrompt.id) {
						const nextReport = msg.prompt.report || '';
						if (nextReport !== previousCurrentReport) {
							const reportPanel = this.reportEditorPanels.get(currentPrompt.id);
							if (reportPanel) {
								this.logReportDebug('markDirty.forwardedToReportEditor', {
									panelKey,
									promptId: currentPrompt.id,
									previousLength: previousCurrentReport.length,
									nextLength: nextReport.length,
								});
								void reportPanel.webview.postMessage({
									type: 'reportEditorExternalUpdate',
									report: nextReport,
								} satisfies ExtensionToWebviewMessage);
							}
						}
					}

					if (msg.prompt && msg.dirty) {
						const normalize = (items: string[]): string[] => [...items].map(v => v.trim()).filter(Boolean).sort();
						const languagesChanged = JSON.stringify(normalize(previousLanguages)) !== JSON.stringify(normalize(msg.prompt.languages || []));
						const frameworksChanged = JSON.stringify(normalize(previousFrameworks)) !== JSON.stringify(normalize(msg.prompt.frameworks || []));
						if (languagesChanged || frameworksChanged) {
							await this.broadcastAvailableLanguagesAndFrameworks([msg.prompt]);
						}
					}

					this.updatePromptPanelTitle(panel, updatedLatestPromptState || currentPrompt, {
						dirty: this.panelDirtyFlags.get(panelKey) || false,
						isRu,
					});
					return;
				}
				await this.handleMessage(msg, panel, currentPrompt, panelKey, () => this.panelDirtyFlags.get(panelKey) || false, setPanelDirty);
			},
		);
	}

	/** Adopt a restored prompt editor panel so startup restore can reuse it instead of creating a duplicate tab. */
	public async revivePromptEditorPanel(panel: vscode.WebviewPanel, state: unknown): Promise<void> {
		const panelKey = SINGLE_EDITOR_PANEL_KEY;
		const liveSingletonPanel = openPanels.get(panelKey);
		if (liveSingletonPanel && liveSingletonPanel !== panel && !this.silentClosePanels.has(liveSingletonPanel)) {
			this.silentClosePanels.add(panel);
			panel.dispose();
			return;
		}

		if (!this.promptEditorPanels.has(panel)) {
			const setPanelDirty = (value: boolean): void => {
				this.panelDirtyFlags.set(panelKey, value);
			};
			this.attachPromptEditorPanelRuntime(panelKey, panel, setPanelDirty);
			this.panelDirtySetters.set(panelKey, setPanelDirty);
		}

		openPanels.set(panelKey, panel);
		void this.ensureGitOverlayReactiveSources();
		this.syncStartupEditorRestoreState();
		this.enforceSinglePromptEditorPage(panel);

		const target = this.resolveRevivedPromptOpenTarget(state);
		if (!target) {
			this.silentClosePanels.add(panel);
			panel.dispose();
			return;
		}

		await this.openPrompt(target);
	}

	/** Перед заменой дерева ждёт настройки и повторно проверяет актуальность открытия; dashboard reopen test. */
	private async switchPromptInExistingPanel(
		panelKey: string,
		panel: vscode.WebviewPanel,
		prompt: Prompt,
		options: {
			dirty: boolean;
			isRu: boolean;
			forceMainTab?: boolean;
			loadingAlreadySent?: boolean;
			openRequestVersion?: number;
			rebootWebview?: boolean;
			targetPromptId?: string;
		},
	): Promise<void> {
		await this.stateService.waitForPromptDashboardSaves();
		if (openPanels.get(panelKey) !== panel
			|| (options.openRequestVersion !== undefined && this.isOpenPromptRequestStale(options.openRequestVersion))) {
			return;
		}
		const openEditorViewState = resolvePromptOpenEditorViewState(
			this.getPromptEditorViewState(panelKey, prompt),
			{ forceMainTab: options.forceMainTab === true },
		);

		if (!options.loadingAlreadySent) {
			this.postPromptLoading(
				panel,
				options.targetPromptId || prompt.id || '__new__',
				prompt.promptUuid,
				options.openRequestVersion,
				openEditorViewState,
			);
		}

		this.updateEditorWebviewOptions(panel, prompt.contextFiles);
		this.updatePromptPanelTitle(panel, prompt, options);
		const promptMessage = this.buildPromptMessage(prompt, {
			reason: 'open',
			openRequestVersion: options.openRequestVersion,
			editorViewState: openEditorViewState,
		});

		const shouldRebootWebview = options.rebootWebview || !((this.panelBootIds.get(panelKey) || '').trim());

		if (shouldRebootWebview) {
			this.rebootPromptPanelWebview(panelKey, panel, prompt, promptMessage);
		} else {
			try {
				await panel.webview.postMessage(promptMessage);
				void this.syncAgentProgressForPanel(panelKey);
			} catch {
				// Ignore boot-time postMessage failures; the eventual ready event replays current state.
			}

			this.flushPendingPanelMessages(panelKey, panel, prompt);
		}
		panel.reveal(vscode.ViewColumn.One);
		this.enforceSinglePromptEditorPage(panel);
		this.syncStartupEditorRestoreState();
	}

	/** Читает выбранную папку; после перемещения промпта восстанавливает его по стабильному UUID. */
	private async getStoredPromptByIdentity(promptId: string, promptUuid?: string): Promise<Prompt | null> {
		const stored = promptId ? await this.storageService.getPrompt(promptId) : null;
		if (!promptUuid || stored?.promptUuid === promptUuid) { return stored; }
		return this.storageService.getPromptByUuid(promptUuid);
	}

	/** Load a saved prompt for opening, preferring an in-flight save result over stale disk data. */
	private async loadPromptForOpen(promptId: string, promptUuid?: string): Promise<Prompt | null> {
		const loadStartedAt = Date.now();
		this.logReportDebug('openPrompt.loadTarget.started', {
			promptId,
			promptUuid: promptUuid || '',
		});

		const normalizedPromptUuid = (promptUuid || '').trim();
		const pendingSaveEntry = findPendingSaveEntry(this.pendingSaveQueue, promptId, normalizedPromptUuid || undefined);
		if (pendingSaveEntry) {
			const pendingSnapshotId = (pendingSaveEntry.snapshot.id || '').trim();
			const pendingSnapshotUuid = (pendingSaveEntry.snapshot.promptUuid || '').trim();
			// При сохранении соседней копии читаем выбранную папку до перехода по общему UUID.
			if (pendingSnapshotId && pendingSnapshotId !== promptId && await this.storageService.exists(pendingSnapshotId)) {
				const requested = await this.storageService.getPrompt(promptId);
				if (requested && requested.promptUuid === normalizedPromptUuid) { return requested; }
			}
			if (pendingSnapshotId === promptId || (normalizedPromptUuid && pendingSnapshotUuid === normalizedPromptUuid)) {
				const pendingSnapshot = JSON.parse(JSON.stringify(pendingSaveEntry.snapshot)) as Prompt;
				this.logReportDebug('openPrompt.loadTarget.pendingSaveSnapshot', {
					promptId,
					promptUuid: promptUuid || '',
					contentSize: pendingSnapshot.content.length,
					reportSize: pendingSnapshot.report.length,
					contextFileCount: pendingSnapshot.contextFiles.length,
					durationMs: Date.now() - loadStartedAt,
				});
				return pendingSnapshot;
			}

			const pendingSaveStartedAt = Date.now();
			const savedResult = await pendingSaveEntry.promise;
			this.logReportDebug('openPrompt.loadTarget.pendingSaveResolved', {
				promptId,
				promptUuid: promptUuid || '',
				resolvedPromptId: savedResult?.id || '',
				resolvedPromptUuid: savedResult?.promptUuid || '',
				waitMs: Date.now() - pendingSaveStartedAt,
				durationMs: Date.now() - loadStartedAt,
			});
			if (
				savedResult
				&& (savedResult.id === promptId || (normalizedPromptUuid && (savedResult.promptUuid || '').trim() === normalizedPromptUuid))
			) {
				return savedResult;
			}
		}

		const storageReadStartedAt = Date.now();
		const prompt = await this.getStoredPromptByIdentity(promptId, normalizedPromptUuid);
		this.logReportDebug('openPrompt.loadTarget.storageRead', {
			promptId,
			promptUuid: promptUuid || '',
			found: Boolean(prompt),
			readMs: Date.now() - storageReadStartedAt,
			durationMs: Date.now() - loadStartedAt,
			contentSize: prompt?.content.length || 0,
			reportSize: prompt?.report.length || 0,
			contextFileCount: prompt?.contextFiles.length || 0,
		});
		return prompt;
	}

	async openPromptAndStartChat(promptId: string): Promise<void> {
		const normalizedPromptId = (promptId || '').trim();
		if (!normalizedPromptId) {
			return;
		}

		const panelKey = SINGLE_EDITOR_PANEL_KEY;
		const message: ExtensionToWebviewMessage = { type: 'triggerStartChat', promptId: normalizedPromptId };
		const panel = openPanels.get(panelKey);
		const activePromptId = panel && !this.silentClosePanels.has(panel)
			? (this.panelPromptRefs.get(panelKey)?.id || '').trim()
			: '';

		if (activePromptId === normalizedPromptId) {
			await this.openPrompt(normalizedPromptId);
			this.postMessageToPanelIfReady(panelKey, message, normalizedPromptId);
			return;
		}

		this.enqueuePendingPanelMessage(panelKey, message);
		await this.openPrompt(normalizedPromptId);
	}

	/** Сохраняет все принятые ревизии перед переходом; тесты: editorPanelManager.test.ts. */
	private async flushPanelEdits(panelKey: string, requestVersion?: number): Promise<void> {
		const closing = requestVersion === undefined;
		let awaitedSave: Promise<void> | undefined;
		while (requestVersion === undefined || !this.isOpenPromptRequestStale(requestVersion)) {
			// После ожидания берём свежий снимок: за время записи могли прийти дополнительные правки.
			const pendingSave = this.pendingPromptSaveByPanelKey.get(panelKey);
			if (pendingSave && pendingSave !== awaitedSave) {
				awaitedSave = pendingSave;
				await pendingSave;
				continue;
			}
			const base = this.panelBasePrompts.get(panelKey) || null;
			const latest = this.panelLatestPromptSnapshots.get(panelKey)
				|| this.panelPromptRefs.get(panelKey) || base;
			if (!latest) { return; }
			const snapshot = JSON.parse(JSON.stringify(latest)) as Prompt;
			const revision = this.getPanelLatestLocalPromptRevision(panelKey);
			const dirty = this.panelDirtyFlags.get(panelKey) || false;
			const unsaved = !snapshot.id;
			const owner = this.panelPromptRefs.get(panelKey);
			const recovered = this.getRecoveryKey(owner);
			if (!recovered && unsaved) {
				// Исходная форма уже включает настройки предыдущего промпта. Учитываем только правки пользователя.
				const initial = base || createDefaultPrompt();
				if (diffPromptFormSyncFields(initial, snapshot).length === 0
					&& isDeepStrictEqual(initial.customGroupIds, snapshot.customGroupIds)) { return; }
			}
			if (!recovered && (!dirty || closing) && !unsaved && base && !this.hasMeaningfulPromptDiff(snapshot, base)) { return; }
			if (!recovered && !dirty && !unsaved && snapshot.id) {
				const persisted = await this.storageService.getPrompt(snapshot.id);
				if (this.getPanelLatestLocalPromptRevision(panelKey) > revision) { continue; }
				if (!this.hasMeaningfulPromptDiff(snapshot, persisted)) { return; }
			}
			const pending = owner && this.pendingEditorFolders.get(owner);
			const saved = await this.persistEditorSnapshot(snapshot, pending?.saved || base, panelKey, closing ? 'close' : 'switch');
			if (!saved) { return; }
			if (recovered && this.recoveryDrafts.get(recovered)?.owner === owner) { this.recoveryDrafts.delete(recovered); }
			this.panelBasePrompts.set(panelKey, JSON.parse(JSON.stringify(saved)));
			const newer = this.panelLatestPromptSnapshots.get(panelKey);
			if (newer && this.getPanelLatestLocalPromptRevision(panelKey) > revision) {
				// Сравнение с только что записанной ревизией учитывает и явную отмену правки во время перехода.
				this.panelLatestPromptSnapshots.set(panelKey, this.rebaseEditorForm(snapshot, newer, saved));
				if (owner && pending && this.pendingEditorFolders.get(owner) === pending) {
					const edits = this.getEditorFormEdits(pending.saved, snapshot);
					for (const source of pending.sources.values()) { source.base = { ...source.base, ...edits }; }
					this.rememberEditorFolder(owner, pending.saved.id, snapshot, saved);
				}
			} else {
				this.setPanelPromptRef(panelKey, saved);
				this.panelLatestPromptSnapshots.set(panelKey, null);
				this.panelDirtyFlags.set(panelKey, false);
			}
			this._onDidSave.fire(saved.id);
		}
	}

	private async openPromptInternal(target: PromptEditorOpenRequest, requestVersion: number): Promise<void> {
		if (this.pendingEditorClose) {
			await this.pendingEditorClose;
			if (this.isOpenPromptRequestStale(requestVersion)) { return; }
		}
		// Пока временная строка ещё видна, закрытие могло уже сохранить её папку.
		if (target.id === '__new__' && target.promptUuid) {
			let saved: Prompt | null;
			try {
				saved = await this.storageService.getPromptByUuid(target.promptUuid, true);
			} catch (error) {
				if (!this.isOpenPromptRequestStale(requestVersion)) {
					void vscode.window.showWarningMessage(this.formatSaveConflictMessage(error));
				}
				return;
			}
			if (this.isOpenPromptRequestStale(requestVersion)) { return; }
			if (saved) {
				target = { ...target, id: saved.id };
			}
			void this.storageService.saveActiveTask(target.id, target.promptUuid);
		}
		const openStartedAt = Date.now();
		const promptId = target.id;
		const isNew = promptId === '__new__';
		const panelKey = SINGLE_EDITOR_PANEL_KEY;
		const isRu = vscode.env.language.startsWith('ru');

		const singletonPanel = openPanels.get(panelKey);
		const reusableSingletonPanel = singletonPanel && !this.silentClosePanels.has(singletonPanel)
			? singletonPanel
			: undefined;
		const singletonPrompt = reusableSingletonPanel ? this.panelPromptRefs.get(panelKey) : undefined;
		const panelSwitchStrategy = resolvePromptEditorPanelSwitchStrategy({
			hasReusableSingletonPanel: Boolean(reusableSingletonPanel),
			currentPromptId: singletonPrompt?.id,
			currentPromptUuid: singletonPrompt?.promptUuid,
			nextPromptId: promptId,
			nextPromptUuid: target.promptUuid,
		});
		this.logReportDebug('openPrompt.stage', {
			stage: 'start',
			promptId,
			promptUuid: target.promptUuid || '',
			requestVersion,
			panelSwitchStrategy,
			hasReusableSingletonPanel: Boolean(reusableSingletonPanel),
			elapsedMs: Date.now() - openStartedAt,
		});
		if (panelSwitchStrategy !== 'noop') {
			this.promptDashboardService.pauseActiveScope('prompt-switch', {
				nextPromptId: promptId,
				requestVersion,
			});
		}
		if (panelSwitchStrategy === 'noop' && reusableSingletonPanel) {
			const currentPromptSnapshot = this.panelLatestPromptSnapshots.get(panelKey)
				|| this.panelPromptRefs.get(panelKey)
				|| singletonPrompt;
			if (currentPromptSnapshot) {
				await this.switchPromptInExistingPanel(
					panelKey,
					reusableSingletonPanel,
					JSON.parse(JSON.stringify(currentPromptSnapshot)) as Prompt,
					{
						dirty: this.panelDirtyFlags.get(panelKey) || false,
						isRu,
						forceMainTab: this.consumePanelForceMainTabOnNextOpen(panelKey),
						loadingAlreadySent: true,
						openRequestVersion: requestVersion,
						rebootWebview: true,
						targetPromptId: promptId,
					},
				);
				return;
			}

			try {
				await reusableSingletonPanel.webview.postMessage({ type: 'clearNotice' } satisfies ExtensionToWebviewMessage);
			} catch {
				// panel/webview may be reloading
			}
			this.syncStartupEditorRestoreState();
			reusableSingletonPanel.reveal();
			this.enforceSinglePromptEditorPage(reusableSingletonPanel);
			return;
		}

		let promptLoadingSentToReusablePanel = false;
		if (panelSwitchStrategy === 'reuse' && reusableSingletonPanel) {
			this.postPromptLoading(
				reusableSingletonPanel,
				promptId,
				target.promptUuid,
				requestVersion,
				this.getPromptLoadingEditorViewState(panelKey, target),
			);
			promptLoadingSentToReusablePanel = true;
		}

		const targetPromptLoadTask = isNew ? null : this.loadPromptForOpen(promptId, target.promptUuid)
			.then(prompt => {
				this.logReportDebug('openPrompt.stage', {
					stage: 'targetLoaded',
					promptId,
					requestVersion,
					found: Boolean(prompt),
					elapsedMs: Date.now() - openStartedAt,
				});
				return { prompt, error: null as unknown };
			})
			.catch(error => {
				this.logReportDebug('openPrompt.stage', {
					stage: 'targetLoadFailed',
					promptId,
					requestVersion,
					elapsedMs: Date.now() - openStartedAt,
					error: error instanceof Error ? error.message : String(error),
				});
				return { prompt: null, error };
			});

		const existingEntries = [...openPanels.entries()]
			.filter(([, existingPanel]) => !this.silentClosePanels.has(existingPanel));
		const panelsToDispose: vscode.WebviewPanel[] = [];

		for (const [existingKey, existingPanel] of existingEntries) {
			try {
				await this.flushPanelEdits(existingKey, requestVersion);
			} catch (error) {
				// Не заменяем редактор и его черновик после отказа записи.
				if (promptLoadingSentToReusablePanel && reusableSingletonPanel
					&& !this.isOpenPromptRequestStale(requestVersion)) {
					await this.cancelPromptLoading(reusableSingletonPanel, promptId, requestVersion);
				}
				const message = this.formatSaveConflictMessage(error);
				vscode.window.showErrorMessage(
					isRu ? `Ошибка сохранения перед переключением: ${message}` : `Save before switch error: ${message}`,
				);
				return;
			}
			if (existingKey === panelKey) {
				continue;
			}
			panelsToDispose.push(existingPanel);
		}

		if (this.isOpenPromptRequestStale(requestVersion)) {
			this.logReportDebug('openPrompt.stage', {
				stage: 'staleBeforeLoadApply',
				promptId,
				requestVersion,
				elapsedMs: Date.now() - openStartedAt,
			});
			return;
		}

		// Load prompt data
		let prompt: Prompt;
		if (isNew) {
			prompt = createDefaultPrompt('');
			if (target.promptUuid) { prompt.promptUuid = target.promptUuid; }
			await this.applyRecentPromptDefaults(prompt);
		} else {
			const loadedResult = await targetPromptLoadTask;
			if (loadedResult?.error) {
				throw loadedResult.error;
			}
			const loaded = loadedResult?.prompt || null;
			if (!loaded) {
				if (promptLoadingSentToReusablePanel && reusableSingletonPanel && !this.isOpenPromptRequestStale(requestVersion)) {
					await this.cancelPromptLoading(reusableSingletonPanel, promptId, requestVersion);
				}
				vscode.window.showErrorMessage(`Промпт "${promptId}" не найден.`);
				return;
			}
			prompt = loaded;
		}

		let restoredUnsaved = false;
		// Панель могла закрыться во время загрузки назначения. Открываем его после завершения записи старой формы.
		if (reusableSingletonPanel && (this.pendingEditorClose || openPanels.get(panelKey) !== reusableSingletonPanel)) {
			if (!this.isOpenPromptRequestStale(requestVersion)) { await this.openPromptInternal(target, requestVersion); }
			return;
		}
		const diskBase = prompt;
		const recovery = isNew
			? [...this.recoveryDrafts.values()].reverse().find(entry => !entry.draft.id && (!target.promptUuid || entry.draft.promptUuid === target.promptUuid))
			: this.recoveryDrafts.get(this.recoveryFolderKey(prompt));
		if (recovery) {
			prompt = !isNew && recovery.base?.id === prompt.id && recovery.base.promptUuid === prompt.promptUuid
				? this.rebaseEditorForm(recovery.base, recovery.draft, diskBase) : structuredClone(recovery.draft);
			restoredUnsaved = true;
		}

		this.markPanelForceMainTabOnNextOpen(panelKey, isNew && !restoredUnsaved);

		if (isNew && !restoredUnsaved) {
			await this.stateService.savePromptEditorViewState(
				this.getPromptEditorViewStateSource(panelKey, null),
				createDefaultEditorPromptViewState(),
			);
		}

		const title = isNew ? 'New prompt' : (prompt.title || prompt.id);

		if (this.isOpenPromptRequestStale(requestVersion)) {
			this.logReportDebug('openPrompt.stage', {
				stage: 'staleBeforePanelApply',
				promptId,
				requestVersion,
				elapsedMs: Date.now() - openStartedAt,
			});
			return;
		}

		this.clearPromptPlanTracking(panelKey);

		this.ensureContentEditorBinding(panelKey, prompt);
		this.ensureReportEditorBinding(panelKey, prompt);
		this.setPanelPromptRef(panelKey, prompt);
		if (recovery) {
			recovery.owner = prompt;
			if (recovery.base && recovery.draft.report !== recovery.base.report && recovery.draft.report !== diskBase.report) {
				this.recordReportEdit(prompt, recovery.base.report, recovery.draft.report);
			}
		}
		this.panelDirtyFlags.set(panelKey, restoredUnsaved);
		this.setPanelLatestLocalPromptRevision(panelKey, PROMPT_LOCAL_REVISION_DEFAULT);
		this.setPanelPromptConfigFieldChangedAt(panelKey, null);
		this.panelLatestPromptSnapshots.set(panelKey, restoredUnsaved ? JSON.parse(JSON.stringify(prompt)) : null);
		this.panelBasePrompts.set(panelKey, structuredClone(recovery ? { ...diskBase, promptUuid: prompt.promptUuid } : prompt));

		const setPanelDirty = (v: boolean): void => {
			this.panelDirtyFlags.set(panelKey, v);
		};

		if (panelSwitchStrategy === 'reuse' && reusableSingletonPanel) {
			this.panelDirtySetters.set(panelKey, setPanelDirty);
			const switchStartedAt = Date.now();
			await this.switchPromptInExistingPanel(panelKey, reusableSingletonPanel, prompt, {
				dirty: restoredUnsaved,
				isRu,
				forceMainTab: this.consumePanelForceMainTabOnNextOpen(panelKey),
				loadingAlreadySent: promptLoadingSentToReusablePanel,
				openRequestVersion: requestVersion,
				targetPromptId: promptId,
			});
			this.logReportDebug('openPrompt.stage', {
				stage: 'switchPosted',
				promptId,
				requestVersion,
				durationMs: Date.now() - switchStartedAt,
				elapsedMs: Date.now() - openStartedAt,
			});

			for (const existingPanel of panelsToDispose) {
				this.silentClosePanels.add(existingPanel);
				existingPanel.dispose();
			}
			return;
		}

		// Закрытая панель тоже могла оставить запись: новый bootstrap берёт её результат до создания HTML.
		await this.stateService.waitForPromptDashboardSaves();
		if (this.isOpenPromptRequestStale(requestVersion)) {
			return;
		}

		/**
		 * Защита от дубликата окна редактора: пока выше выполнялись awaits
		 * (загрузка промпта с диска, ожидание pending save), параллельный вызов
		 * openPrompt мог уже создать singleton-панель. В этом случае повторно
		 * её создавать нельзя — переключаемся на reuse существующей.
		 */
		const raceWonSingletonPanel = openPanels.get(panelKey);
		if (raceWonSingletonPanel && !this.silentClosePanels.has(raceWonSingletonPanel)) {
			this.panelDirtySetters.set(panelKey, setPanelDirty);
			await this.switchPromptInExistingPanel(panelKey, raceWonSingletonPanel, prompt, {
				dirty: restoredUnsaved,
				isRu,
				forceMainTab: this.consumePanelForceMainTabOnNextOpen(panelKey),
				openRequestVersion: requestVersion,
				targetPromptId: promptId,
			});

			for (const existingPanel of panelsToDispose) {
				if (existingPanel === raceWonSingletonPanel) {
					continue;
				}
				this.silentClosePanels.add(existingPanel);
				existingPanel.dispose();
			}
			return;
		}

		const panel = vscode.window.createWebviewPanel(
			EDITOR_PANEL_VIEW_TYPE,
			`⚡ ${title}`,
			vscode.ViewColumn.One,
			{
				retainContextWhenHidden: true,
				...this.getEditorWebviewOptions(prompt.contextFiles),
			}
		);
		this.attachPromptEditorPanelRuntime(panelKey, panel, setPanelDirty);
		const initialPromptMessage = this.buildPromptMessage(prompt, {
			reason: 'open',
			openRequestVersion: requestVersion,
			editorViewState: resolvePromptOpenEditorViewState(
				this.getPromptEditorViewState(panelKey, prompt),
				{ forceMainTab: this.consumePanelForceMainTabOnNextOpen(panelKey) },
			),
		});
		this.rebootPromptPanelWebview(panelKey, panel, prompt, initialPromptMessage);

		openPanels.set(panelKey, panel);
		void this.ensureGitOverlayReactiveSources();
		this.panelDirtySetters.set(panelKey, setPanelDirty);
		this.syncStartupEditorRestoreState();
		this.enforceSinglePromptEditorPage(panel);

		for (const existingPanel of panelsToDispose) {
			this.silentClosePanels.add(existingPanel);
			existingPanel.dispose();
		}
	}

	/**
	 * Возвращает один и тот же postMessage callback для панели.
	 * Новый callback на каждое сообщение вытеснял из истории сессии callback открытия overlay,
	 * и его snapshot отбрасывался как устаревший — окно зависало на загрузке.
	 */
	private resolvePanelPostMessageCallback(panel: vscode.WebviewPanel): (message: ExtensionToWebviewMessage) => Promise<void> {
		const cached = this.panelPostMessageCallbacks.get(panel);
		if (cached) {
			return cached;
		}

		const postMessage = async (message: ExtensionToWebviewMessage): Promise<void> => {
			try {
				await panel.webview.postMessage(message);
			} catch {
				// panel/webview might be disposed; ignore to keep background flows alive
			}
		};
		this.panelPostMessageCallbacks.set(panel, postMessage);
		return postMessage;
	}

	/** Handle messages from editor webview */
	private async handleMessage(
		msg: WebviewToExtensionMessage,
		panel: vscode.WebviewPanel,
		currentPrompt: Prompt,
		panelKey: string,
		getIsDirty: () => boolean,
		setIsDirty: (v: boolean) => void,
	): Promise<void> {
		const postMessage = this.resolvePanelPostMessageCallback(panel);
		const gitOverlaySession = this.gitOverlaySessions.get(panelKey);
		if (gitOverlaySession) {
			this.rememberGitOverlaySessionPostMessage(gitOverlaySession, postMessage);
		}

		switch (msg.type) {
			case 'ready': {
				const readyBootId = (msg.bootId || '').trim();
				const readyAssetVersion = (msg.assetVersion || '').trim();
				const isReadyCycleStale = (): boolean => {
					return !this.isReadyCycleActive(panelKey, currentPrompt, readyBootId);
				};

				if (isReadyCycleStale()) {
					break;
				}

				const assetVersionMismatch = readyAssetVersion !== EDITOR_WEBVIEW_ASSET_VERSION;
				if (assetVersionMismatch && this.panelAssetReloadState.get(panel) === 'pending') {
					break;
				}
				if (assetVersionMismatch && !this.panelAssetReloadState.has(panel)) {
					this.panelAssetReloadState.set(panel, 'pending');
					// Перезагрузка устаревшего bundle подчиняется той же очереди, что и обычное повторное открытие.
					const openRequestVersion = this.openPromptRequestVersion;
					await this.stateService.waitForPromptDashboardSaves();
					if (isReadyCycleStale() || this.isOpenPromptRequestStale(openRequestVersion)) {
						this.panelAssetReloadState.delete(panel);
						break;
					}
					this.logReportDebug('ready.assetVersionMismatch.reboot', {
						panelKey,
						readyAssetVersion,
						expectedAssetVersion: EDITOR_WEBVIEW_ASSET_VERSION,
					});
					this.panelAssetReloadState.set(panel, 'retried');
					this.rebootPromptPanelWebview(
						panelKey,
						panel,
						currentPrompt,
						this.buildPromptMessage(currentPrompt, {
							reason: 'open',
							editorViewState: resolvePromptOpenEditorViewState(
								this.getPromptEditorViewState(panelKey, currentPrompt),
								{ forceMainTab: false },
							),
						}),
					);
					break;
				}

				// Send the exact open payload that triggered the reboot before any slower follow-up messages.
				const promptMessage = this.consumePendingReadyPromptMessage(panelKey)
					|| this.buildPromptMessage(currentPrompt, {
						reason: 'open',
						editorViewState: resolvePromptOpenEditorViewState(
							this.getPromptEditorViewState(panelKey, currentPrompt),
							{ forceMainTab: this.consumePanelForceMainTabOnNextOpen(panelKey) },
						),
					});
				postMessage(promptMessage);
				if (assetVersionMismatch) {
					// Cache-маркер не должен лишать пользователя страницы: после одной попытки доставляем данные.
					postMessage({ type: 'info', message: vscode.env.language.startsWith('ru')
						? 'Страница открыта без повторных перезагрузок. Для полного обновления перезагрузите окно VS Code.'
						: 'The page is open without further reloads. Reload the VS Code window to finish updating.' });
				}
				void this.syncAgentProgressForPanel(panelKey);
				this.flushPendingPanelMessages(panelKey, panel, currentPrompt);

				postMessage(this.buildGlobalContextMessage());
				postMessage({ type: 'workspaceFolders', folders: this.workspaceService.getWorkspaceFolders() });
				postMessage({ type: 'allowedBranches', branches: this.getAllowedBranchesSetting() });
				postMessage({
					type: 'gitOverlayTrackedBranchPreference',
					branch: this.getGitOverlayTrackedBranchPreference(),
					branchesByProject: this.getGitOverlayTrackedBranchesByProjectPreference(),
				});

				// Промпт и его настройки уже доступны. Фоновое чтение и проверка сохранённых сессий ждут провайдеров.
				if (this.whenProvidersReady && (!await this.whenProvidersReady() || isReadyCycleStale())) {
					break;
				}
				void (async () => {
					if (!currentPrompt.chatSessionIds?.length || this.panelPromptRefs.get(panelKey) !== currentPrompt) {
						return;
					}

					const existingSessionIds: string[] = [];
					for (const sessionId of currentPrompt.chatSessionIds) {
						if (await this.stateService.hasChatSession(sessionId)) {
							existingSessionIds.push(sessionId);
						}
					}

					if (isReadyCycleStale() || this.panelPromptRefs.get(panelKey) !== currentPrompt
						|| existingSessionIds.length === currentPrompt.chatSessionIds.length) {
						return;
					}

					currentPrompt.chatSessionIds = existingSessionIds;
					await this.storageService.savePrompt(currentPrompt);
					if (isReadyCycleStale()) {
						return;
					}

					this._onDidSave.fire(currentPrompt.id);
					postMessage(this.buildPromptMessage(currentPrompt, { reason: 'sync' }));
				})().catch(error => {
					console.error('[PromptManager] ready chat session validation failed:', error);
				});

				void (async () => {
					const models = await this.withTimeout(this.aiService.getAvailableModels(), 2000, [] as Array<{ id: string; name: string }>);
					if (isReadyCycleStale()) {
						return;
					}

					postMessage({ type: 'availableModels', models });
					this.scheduleAvailableModelsRefreshAfterReady(panelKey, panel, currentPrompt, readyBootId, models);
				})().catch(error => {
					console.error('[PromptManager] ready models hydration failed:', error);
				});

				void (async () => {
					const skills = await this.withTimeout(this.workspaceService.getSkills(), 2000, [] as any[]);
					if (!isReadyCycleStale()) {
						postMessage({ type: 'availableSkills', skills });
					}
				})().catch(error => {
					console.error('[PromptManager] ready skills hydration failed:', error);
				});

				void (async () => {
					const tools = await this.withTimeout(this.workspaceService.getMcpTools(), 2000, [] as any[]);
					if (!isReadyCycleStale()) {
						postMessage({ type: 'availableMcpTools', tools });
					}
				})().catch(error => {
					console.error('[PromptManager] ready MCP tools hydration failed:', error);
				});

				void (async () => {
					const hooks = await this.withTimeout(this.workspaceService.getHooks(), 2000, [] as any[]);
					if (!isReadyCycleStale()) {
						postMessage({ type: 'availableHooks', hooks });
					}
				})().catch(error => {
					console.error('[PromptManager] ready hooks hydration failed:', error);
				});

				void (async () => {
					const fallbackMessages = {
						languagesMessage: { type: 'availableLanguages', options: [] } satisfies ExtensionToWebviewMessage,
						frameworksMessage: { type: 'availableFrameworks', options: [] } satisfies ExtensionToWebviewMessage,
					};
					const messages = await this.withTimeout(this.buildAvailableLanguagesAndFrameworksMessages(), 2000, fallbackMessages);
					if (!isReadyCycleStale()) {
						postMessage(messages.languagesMessage);
						postMessage(messages.frameworksMessage);
					}
				})().catch(error => {
					console.error('[PromptManager] ready language/framework hydration failed:', error);
				});

				void (async () => {
					const fallbackMessage: ExtensionToWebviewMessage = {
						type: 'projectInstructions',
						content: '',
						exists: false,
					};
					const projectInstructionsMessage = await this.withTimeout(this.buildProjectInstructionsMessage(), 2000, fallbackMessage);
					if (!isReadyCycleStale()) {
						postMessage(projectInstructionsMessage);
					}
				})().catch(error => {
					console.error('[PromptManager] ready project instructions hydration failed:', error);
				});
				break;
			}

			case 'savePrompt': {
				/** Deferred-промис для регистрации в очереди сохранений по идентификатору промпта */
				const operationId = crypto.randomUUID();
				const saveRequestId = (msg.requestId || '').trim() || undefined;
				const saveLocalRevision = this.normalizePromptLocalRevision(msg.localRevision);
				const moved = this.matchPendingEditorFolder(currentPrompt, msg.prompt, panelKey, msg.bootId, msg.folderIdOnly);
				const sameForm = Boolean(moved)
					|| (msg.prompt.id === currentPrompt.id && msg.prompt.promptUuid === currentPrompt.promptUuid);
				if (sameForm) {
					this.setPanelLatestLocalPromptRevision(
						panelKey,
						Math.max(this.getPanelLatestLocalPromptRevision(panelKey), saveLocalRevision),
					);
				}
				let saveQueueResolve: (value: Prompt | null) => void;
				const saveQueuePromise = new Promise<Prompt | null>(resolve => { saveQueueResolve = resolve; });
				const saveQueueKey = buildSaveQueueKey(
					msg.prompt.promptUuid || currentPrompt.promptUuid,
					msg.prompt.id || currentPrompt.id,
				);
				let finalSaveQueueKey = saveQueueKey;
				const observed = sameForm ? this.observedEditorFields.get(currentPrompt) : undefined;
				const loadedBase = this.panelBasePrompts.get(panelKey);
				const panelBase = loadedBase || currentPrompt;
				const base = moved?.base || this.withObservedFields(panelBase, undefined, observed);
				const snapshot = structuredClone(msg.prompt);
				const form: EditorFormSave = {
					panelKey, owner: currentPrompt, snapshot, folderIdOnly: msg.folderIdOnly, observed,
					reportBase: sameForm && this.getPanelLatestLocalPromptRevision(panelKey) <= saveLocalRevision
						? this.recordReportEdit(currentPrompt, base.report || '', snapshot.report || '') : base.report || '',
					statusEdits: msg.source === 'status-change'
						? { ...this.getEditorFormEdits(base, snapshot), status: snapshot.status }
						: undefined,
				};
				this.setPendingSaveEntry(saveQueueKey, {
					snapshot,
					promise: saveQueuePromise,
					operationId,
				});

				// Окно может принять ручное редактирование, пока фоновое название ещё переносит папку.
				const waitingForSave = this.pendingPromptSaveChainByPromptKey.has(this.resolvePromptSaveSerializationKey(msg.prompt));
				const target = moved?.saved || (loadedBase && snapshot.id && loadedBase.id === snapshot.id
					&& loadedBase.promptUuid === snapshot.promptUuid ? loadedBase : undefined);
				const queued: QueuedEditorSave | undefined = (waitingForSave || target) && sameForm ? {
					...form, base: structuredClone(base), baseRevision: observed?.revision || 0, movedTo: target || undefined,
				} : undefined;
				if (queued) { this.queuedEditorSaves.add(queued); }
				const saveTask = this.enqueuePromptSaveOperation(msg.prompt, async (): Promise<void> => {
					if (queued) { this.queuedEditorSaves.delete(queued); }
					const detachedSave = this.isStalePromptMessage(currentPrompt, queued?.movedTo || msg.prompt);
					const saveStateId = (msg.prompt.id || '__new__').trim() || '__new__';
					const savePromptUuid = msg.prompt.promptUuid || currentPrompt.promptUuid;
					this.logReportDebug('savePrompt.received', {
						panelKey,
						source: msg.source || 'manual',
						promptId: msg.prompt.id || currentPrompt.id || '',
						reportLength: (msg.prompt.report || '').length,
						reportPreview: this.reportDebugPreview(msg.prompt.report || ''),
					});
					const saveStartedAt = Date.now();
					this._onDidSaveStateChange.fire({
						id: saveStateId,
						promptUuid: savePromptUuid,
						saving: true,
					});
					postMessage({
						type: 'promptSaving',
						id: saveStateId,
						promptUuid: savePromptUuid,
						saving: true,
						...(saveRequestId ? { requestId: saveRequestId } : {}),
					});
					let visibleSaveFinished = false;
					const finishVisibleSave = (savedPrompt?: Pick<Prompt, 'id' | 'promptUuid'> | null): void => {
						if (visibleSaveFinished) {
							return;
						}

						visibleSaveFinished = true;
						this._onDidSaveStateChange.fire({
							id: saveStateId,
							promptUuid: savePromptUuid,
							saving: false,
						});
						const savedPromptId = (savedPrompt?.id || '').trim();
						if (savedPromptId && savedPromptId !== saveStateId) {
							this._onDidSaveStateChange.fire({
								id: savedPromptId,
								promptUuid: savedPrompt?.promptUuid || savePromptUuid,
								saving: false,
							});
						}
						void postMessage({
							type: 'promptSaving',
							id: saveStateId,
							promptUuid: savePromptUuid,
							saving: false,
							...(saveStateId === '__new__' && savedPromptId ? { createdPromptId: savedPromptId } : {}),
							...(saveRequestId ? { requestId: saveRequestId } : {}),
						});
						this.logReportDebug('savePrompt.visibleDone', {
							panelKey,
							promptId: savedPromptId || saveStateId,
							source: msg.source || 'manual',
						});
					};
					let retrySnapshot = snapshot;
					try {
						const reportEdit = { base: queued?.reportBase ?? form.reportBase, value: snapshot.report || '' };
						let promptToSave = msg.prompt;
						let persistedFormBase: Prompt | undefined;
						if (queued?.movedTo) {
							// После публикации папки сохраняем независимые правки, поступившие из другого окна.
							const pending = this.pendingEditorFolders.get(currentPrompt);
							const folder = pending && (!queued.snapshot.id || (msg.bootId && msg.bootId === this.panelBootIds.get(panelKey)))
								? this.resolvePendingFolderFields(pending, queued.snapshot, queued.folderIdOnly, queued.observed) || moved : moved;
							// Обычное сохранение читает актуальное состояние один раз. Для смены статуса чтение выполняет хранилище под блокировкой.
							const latest = msg.source !== 'status-change' ? await this.storageService.getPrompt(queued.movedTo.id) : queued.movedTo;
							if (!latest || latest.id !== queued.movedTo.id || latest.promptUuid !== queued.snapshot.promptUuid
								|| latest.archived !== queued.movedTo.archived) {
								throw new Error('Каталог промпта изменился. Откройте актуальную версию перед сохранением.');
							}
							// База очереди учитывает уже записанные правки и явно отменённые пользователем значения.
							const formBase = this.withObservedFields(queued.base, queued.baseRevision, queued.observed);
							promptToSave = this.rebaseEditorForm(formBase, queued.snapshot, latest, queued.statusEdits);
							if (folder?.keepAutoTitle) { promptToSave.title = latest.title; }
							persistedFormBase = latest;
							retrySnapshot = this.rebaseEditorForm(formBase, queued.snapshot, queued.movedTo, queued.statusEdits);
							if (folder?.keepAutoTitle) { retrySnapshot.title = queued.movedTo.title; }
						}
						const currentPromptForSave = await this.resolvePromptSaveBase(currentPrompt, promptToSave, detachedSave);
						const saveSource = msg.source || 'manual';
						const canUseCachedReportBinding = saveSource === 'status-change';
						if (!canUseCachedReportBinding) {
							await this.awaitPendingReportPersist(promptToSave.id || currentPromptForSave.id);
						}
						if (saveSource === 'status-change' && promptToSave.status === 'in-progress') {
							markPromptChatAutoCompleteAfter(promptToSave);
						}
						const previousPromptId = promptToSave.id?.trim() || undefined;
						const aiEnrichmentPlan = this.resolvePromptAiEnrichmentPlan(promptToSave, currentPromptForSave);

						this.hooksOutput.appendLine(
							`[ai-enrichment] save: promptId=${promptToSave.id || currentPrompt.id || '?'}`
							+ ` title=${JSON.stringify((promptToSave.title || '').slice(0, 40))}`
							+ ` needsTitle=${aiEnrichmentPlan.needsTitle}`
							+ ` needsDesc=${aiEnrichmentPlan.needsDescription}`
							+ ` words=${promptToSave.content ? EditorPanelManager.wordCount(promptToSave.content) : 0}`,
						);
						this.applyPromptFallbacksForPendingAiEnrichment(promptToSave, aiEnrichmentPlan);
						const needsAiEnrichment = aiEnrichmentPlan.needsAiEnrichment;
						const requestedIdBase = this.resolvePromptIdBase(promptToSave);

						let renameFromId: string | undefined;
						const statusChangePromptId = canUseCachedReportBinding
							? (promptToSave.id || currentPromptForSave.id || '').trim()
							: '';
						if (statusChangePromptId) {
							promptToSave.id = statusChangePromptId;
						} else {
							renameFromId = await this.ensurePromptIdMatchesTitle(promptToSave, previousPromptId);
						}
						const reportBindingState = detachedSave
							? null
							: (canUseCachedReportBinding
								? this.getReportBindingSnapshot(panelKey)
								: await this.refreshReportBindingFromDisk(panelKey));
						if (!detachedSave) {
							await this.reconcileReportWithExtensionState(
								panelKey,
								promptToSave,
								currentPromptForSave,
								reportBindingState,
							);
						}
						const basePrompt = detachedSave
							? currentPromptForSave
							: (this.panelBasePrompts.get(panelKey) || null);
						if (!detachedSave) {
							await this.guardReportOverwriteBeforeSave(panelKey, promptToSave, basePrompt || null, reportBindingState, reportEdit);
						}

						// У нового промпта ещё нет сохранённой базы: вычисленный slug не является исходным каталогом.
						const existingPrompt = !previousPromptId ? null : canUseCachedReportBinding
							? (basePrompt || currentPromptForSave)
							: persistedFormBase || await this.storageService.getPrompt(previousPromptId);
						const allowStatusOverwrite = canUseCachedReportBinding;
						this.mergePersistedPromptStateBeforeSave(
							promptToSave,
							existingPrompt,
							basePrompt || null,
							{ allowStatusOverwrite },
						);

						const storageSaveStartedAt = Date.now();
						const saved = await this.saveEditorPrompt(promptToSave, previousPromptId, {
							historyReason: saveSource, existingPrompt,
							formEdits: persistedFormBase ? this.getEditorFormEdits(persistedFormBase, promptToSave) : undefined,
							reportEdit: previousPromptId && sameForm && loadedBase ? reportEdit : undefined,
						}, sameForm ? queued || form : undefined);
						const storageDurationMs = Date.now() - storageSaveStartedAt;

						/** Обновляем ключ очереди, если id изменился после сохранения (переименование, генерация id) */
						const updatedSaveQueueKey = buildSaveQueueKey(saved.promptUuid, saved.id);
						finalSaveQueueKey = updatedSaveQueueKey;
						this.movePendingSaveEntry(saveQueueKey, updatedSaveQueueKey, {
							snapshot: saved,
							promise: saveQueuePromise,
							operationId,
						});
						saveQueueResolve!(saved);

						const shouldNotifyArchiveRename = shouldNotifyReservedArchiveRename(requestedIdBase, saved.id, previousPromptId);
						this.logReportDebug('savePrompt.saved', {
							panelKey,
							promptId: saved.id,
							source: saveSource,
							durationMs: Date.now() - saveStartedAt,
							storageDurationMs,
							fastStatusPath: canUseCachedReportBinding,
							reportLength: (promptToSave.report || '').length,
							reportPreview: this.reportDebugPreview(promptToSave.report || ''),
						});
						const promptForPanel = saved;
						finishVisibleSave(promptForPanel);
						void this.scheduleBoundChatSessionRenames(promptForPanel, existingPrompt, ' (save)')
							.catch(error => {
								this.hooksOutput.appendLine(
									`[chat-rename] (save) error: ${error instanceof Error ? error.message : String(error)}`,
								);
							});
						if (!needsAiEnrichment && !aiEnrichmentPlan.enrichmentAlreadyRunning) {
							this.setPendingPromptAiEnrichmentState(saved.id, saved.promptUuid, null);
						}
						const livePanelPrompt = this.panelPromptRefs.get(panelKey);
						const shouldApplyToCurrentPanel = !detachedSave && Boolean(livePanelPrompt) && shouldApplySavedPromptToPanel(
							promptForPanel.id,
							promptForPanel.promptUuid,
							livePanelPrompt?.id,
							livePanelPrompt?.promptUuid,
							previousPromptId,
						);

						if (shouldApplyToCurrentPanel) {
							await this.stateService.migratePromptEditorViewState(
								[
									this.getPromptEditorViewStateSource(panelKey, currentPromptForSave),
									previousPromptId
										? this.getPromptEditorViewStateSource(panelKey, null, { promptId: previousPromptId })
										: null,
								],
								this.getPromptEditorViewStateSource(panelKey, promptForPanel),
							);
						}

						if (shouldApplyToCurrentPanel && livePanelPrompt) {
							setIsDirty(false);
							Object.assign(livePanelPrompt, promptForPanel);
							this.setPanelPromptRef(panelKey, livePanelPrompt);
							await this.syncTrackedPromptFilesForPanel(panelKey, livePanelPrompt, renameFromId);
						}

						if (shouldApplyToCurrentPanel && panelKey.startsWith('new-')) {
							openPanels.delete(panelKey);
							openPanels.set(saved.id, panel);
							const dirtySetter = this.panelDirtySetters.get(panelKey);
							if (dirtySetter) {
								this.panelDirtySetters.delete(panelKey);
								this.panelDirtySetters.set(saved.id, dirtySetter);
							}
							const dirtyFlag = this.panelDirtyFlags.get(panelKey);
							this.panelDirtyFlags.delete(panelKey);
							this.panelDirtyFlags.set(saved.id, Boolean(dirtyFlag));
							const configFieldChangedAt = this.panelPromptConfigFieldChangedAt.get(panelKey);
							this.panelPromptConfigFieldChangedAt.delete(panelKey);
							this.setPanelPromptConfigFieldChangedAt(saved.id, configFieldChangedAt || null);
							const latestSnapshot = this.panelLatestPromptSnapshots.get(panelKey);
							this.panelLatestPromptSnapshots.delete(panelKey);
							this.panelLatestPromptSnapshots.set(saved.id, latestSnapshot ? JSON.parse(JSON.stringify(latestSnapshot)) : null);
							const latestLocalRevision = this.getPanelLatestLocalPromptRevision(panelKey);
							this.panelLatestLocalPromptRevisions.delete(panelKey);
							this.setPanelLatestLocalPromptRevision(saved.id, latestLocalRevision);
							const basePrompt = this.panelBasePrompts.get(panelKey);
							this.panelBasePrompts.delete(panelKey);
							this.panelBasePrompts.set(saved.id, basePrompt ? JSON.parse(JSON.stringify(basePrompt)) : JSON.parse(JSON.stringify(promptForPanel)));
							this.rebindContentEditorPanelKey(panelKey, saved.id);
							this.rebindReportEditorPanelKey(panelKey, saved.id);
						}

						if (shouldApplyToCurrentPanel) {
							const stateKey = panelKey.startsWith('new-') ? saved.id : panelKey;
							const latestLocalRevision = this.getPanelLatestLocalPromptRevision(stateKey);
							const hasNewerLocalSnapshot = latestLocalRevision > saveLocalRevision;
							this.panelDirtyFlags.set(stateKey, hasNewerLocalSnapshot);
							if (!hasNewerLocalSnapshot) {
								this.setPanelPromptConfigFieldChangedAt(stateKey, null);
								this.panelLatestPromptSnapshots.set(stateKey, null);
							} else if (snapshot.id !== saved.id) {
								const newer = this.panelLatestPromptSnapshots.get(stateKey);
								if (newer && newer.id === snapshot.id && newer.promptUuid === saved.promptUuid) {
									this.panelLatestPromptSnapshots.set(stateKey, this.rebaseEditorForm(snapshot, newer, saved));
								}
							}
							this.panelBasePrompts.set(stateKey, JSON.parse(JSON.stringify(promptForPanel)));
						}

						if (shouldApplyToCurrentPanel) {
							// Страница со старым именем должна узнать собственный запрос в обоих ответах.
							const previousId = snapshot.id && snapshot.id !== saved.id ? snapshot.id : renameFromId;
							const intermediate = renameFromId && renameFromId !== previousId ? { movedFromId: renameFromId } : {};
							this.updatePromptPanelTitle(panel, saved);
							await postMessage({
								type: 'promptSaved',
								prompt: saved,
								previousId,
								...intermediate,
								...(saveRequestId ? { requestId: saveRequestId } : {}),
							});
							await postMessage(this.buildPromptMessage(promptForPanel, {
								reason: 'save',
								previousId,
								...intermediate,
								...(saveRequestId ? { requestId: saveRequestId } : {}),
							}));
							if (shouldNotifyArchiveRename) {
								await postMessage({
									type: 'info',
									message: buildReservedArchiveRenameNotice(saved.id, this.getPromptSaveFeedbackLocale()),
								});
							}
						}

						void this.broadcastAvailableLanguagesAndFrameworks().catch(() => { });
						if (promptForPanel.status !== 'in-progress') {
							void (async () => {
								try {
									await (await this.getChatMemoryInstructionService?.())?.handlePromptStatusChange(promptForPanel);
								} catch (error) {
									this.hooksOutput.appendLine(`[chat-memory] status cleanup after save failed: ${error instanceof Error ? error.message : String(error)}`);
								}
							})();
						}

						if (needsAiEnrichment) {
							void this.scheduleBackgroundAiEnrichment(
								saved.id,
								saved.promptUuid || currentPrompt.promptUuid,
								saved.content,
								aiEnrichmentPlan.needsTitle,
								aiEnrichmentPlan.needsDescription,
								panelKey,
							);
						}

						this._onDidSave.fire(saved.id);
					} catch (error) {
						saveQueueResolve!(null);
						// При закрытии страница могла уже сбросить dirty. Оставляем её снимок до записи или восстановления.
						if (sameForm && this.panelPromptRefs.get(panelKey) === currentPrompt
							&& this.getPanelLatestLocalPromptRevision(panelKey) <= saveLocalRevision) {
							this.panelLatestPromptSnapshots.set(panelKey, retrySnapshot);
							this.panelDirtyFlags.set(panelKey, true);
						}
						const message = this.formatSaveConflictMessage(error);
						postMessage({
							type: 'error',
							message: `Save failed: ${message}`,
							...(saveRequestId ? { requestId: saveRequestId } : {}),
						});
						throw error;
					} finally {
						finishVisibleSave();
						this.clearPendingSaveEntry(saveQueueKey, operationId);
						if (finalSaveQueueKey !== saveQueueKey) {
							this.clearPendingSaveEntry(finalSaveQueueKey, operationId);
						}
					}
				});

				this.pendingPromptSaveByPanelKey.set(panelKey, saveTask);
				try {
					await saveTask;
				} catch {
					// Сообщение об ошибке уже доставлено; очередь сохраняет отказ для ожидающего переключения.
				} finally {
					if (this.pendingPromptSaveByPanelKey.get(panelKey) === saveTask) {
						this.pendingPromptSaveByPanelKey.delete(panelKey);
					}
					/** Cleanup уже сделан внутри serial save operation; здесь ничего дополнительно не удаляем. */
				}
				break;
			}

			case 'mainReportUpdate': {
				const targetPromptId = (msg.promptId || currentPrompt.id || '').trim();
				if (!targetPromptId || currentPrompt.id !== targetPromptId) {
					break;
				}

				const nextReport = typeof msg.report === 'string' ? msg.report : '';
				const previousReport = currentPrompt.report || '';
				currentPrompt.report = nextReport;
				this.setPanelPromptRef(panelKey, currentPrompt);
				const latestSnapshot = this.panelLatestPromptSnapshots.get(panelKey);
				if (latestSnapshot) {
					latestSnapshot.report = nextReport;
					this.panelLatestPromptSnapshots.set(panelKey, JSON.parse(JSON.stringify(latestSnapshot)));
				}

				const reportPanel = this.reportEditorPanels.get(targetPromptId);
				if (reportPanel && previousReport !== nextReport) {
					this.logReportDebug('mainReportUpdate.forwardedToReportEditor', {
						panelKey,
						promptId: targetPromptId,
						previousLength: previousReport.length,
						nextLength: nextReport.length,
					});
					void reportPanel.webview.postMessage({
						type: 'reportEditorExternalUpdate',
						report: nextReport,
					} satisfies ExtensionToWebviewMessage);
				}
				break;
			}

			case 'openPrompt': {
				await this.openPrompt({ id: msg.id, promptUuid: msg.promptUuid });
				break;
			}

			case 'savePromptPlanViewMode': {
				if (msg.mode !== 'compact' && msg.mode !== 'full') {
					break;
				}
				const source = this.getPromptEditorViewStateSource(panelKey, currentPrompt, {
					promptId: msg.promptId ?? currentPrompt.id,
					promptUuid: msg.promptUuid ?? currentPrompt.promptUuid,
				});
				const key = getEditorPromptPlanViewModeKeys(source)[0];
				if (!key) {
					break;
				}
				// Reopening may happen while workspaceState.update is still pending.
				this.latestPromptPlanModeByKey.set(key, msg.mode);
				try {
					await this.stateService.savePromptPlanViewMode(source, msg.mode);
					// Once persisted, the workspace state becomes authoritative again.
					if (this.latestPromptPlanModeByKey.get(key) === msg.mode) {
						this.latestPromptPlanModeByKey.delete(key);
					}
				} catch (error) {
					if (this.latestPromptPlanModeByKey.get(key) === msg.mode) {
						this.latestPromptPlanModeByKey.delete(key);
					}
					vscode.window.showWarningMessage(`Не удалось сохранить режим плана: ${String(error)}`);
				}
				break;
			}

			case 'savePromptEditorViewState': {
				this.enqueuePromptEditorViewStateSave(
					this.getPromptEditorViewStateSource(panelKey, currentPrompt, {
						promptId: msg.promptId ?? currentPrompt.id,
						promptUuid: msg.promptUuid ?? currentPrompt.promptUuid,
					}),
					msg.state,
				);
				break;
			}

			case 'savePromptEditorLayout': {
				try {
					await this.stateService.savePromptEditorLayout(msg.state, msg.baseState,
						this.getPromptEditorViewStateSource(panelKey, currentPrompt));
					await postMessage({ type: 'promptDashboardStateSaved', requestId: msg.requestId,
						settings: this.getPromptUiSettings() });
				} catch {
					await postMessage({ type: 'error', requestId: msg.requestId,
						message: 'Не удалось сохранить расположение блоков. Повторите изменение.' });
				}
				break;
			}

			case 'promptDashboardLayoutModeChanged': {
				// Переключаем правила фоновой загрузки без записи настроек соседнего режима.
				if (msg.layoutMode === 'single-column' || msg.layoutMode === 'two-columns') {
					this.promptDashboardLayoutMode = msg.layoutMode;
					this.syncPromptDashboardCollapsedState();
				}
				break;
			}

			case 'savePromptDashboardCollapsedSections': {
				// Загрузчики сразу учитывают раскрытие; подтверждение долговременной записи ждёт await.
				const layoutMode = msg.layoutMode === 'single-column' ? 'single-column' : 'two-columns';
				const collapsedSections = normalizePromptDashboardCollapsedSections(msg.state);
				const revision = this.registerPromptDashboardCollapseChange(layoutMode, collapsedSections, msg.baseState);
				this.promptDashboardLayoutsState = this.applyPromptDashboardCollapseOverrides(this.promptDashboardLayoutsState);
				this.syncPromptDashboardCollapsedState();
				try {
					await this.stateService.savePromptDashboardCollapsedSections(msg.state, layoutMode, msg.baseState,
						this.getPromptEditorViewStateSource(panelKey, currentPrompt));
					this.confirmPromptDashboardCollapseChange(layoutMode, revision);
					this.logReportDebug('promptDashboard.collapsedSections.saved', { panelKey, layoutMode, collapsedSections });
					if (msg.requestId) {
						await postMessage({ type: 'promptDashboardStateSaved', requestId: msg.requestId, settings: this.getPromptUiSettings() });
					}
				} catch {
					// Видимый layout остаётся источником политики загрузки; StateService хранит подтверждённый снимок.
					// Регрессия: dashboard manual refresh remains available в editorPanelManager.test.ts.
					await postMessage({
						type: 'error', requestId: msg.requestId,
						message: vscode.env.language.startsWith('ru')
							? 'Не удалось сохранить сворачивание виджетов. Повторите изменение.'
							: 'Could not save widget collapse state. Retry the change.',
					});
				}
				break;
			}

			case 'savePromptDashboardSectionOrder': {
				// Режим сообщения сохраняется независимо от последующего изменения ширины webview.
				const layoutMode = msg.layoutMode === 'single-column' ? 'single-column' : 'two-columns';
				const sectionOrder = normalizePromptDashboardSectionOrder(msg.order, layoutMode);
				this.promptDashboardLayoutsState = {
					...this.promptDashboardLayoutsState,
					[layoutMode]: {
						...this.promptDashboardLayoutsState[layoutMode],
						sectionOrder,
					},
				};
				try {
					await this.stateService.savePromptDashboardSectionOrder(msg.order, layoutMode,
						this.getPromptEditorViewStateSource(panelKey, currentPrompt));
					this.logReportDebug('promptDashboard.sectionOrder.saved', { panelKey, layoutMode, sectionOrder });
					if (msg.requestId) {
						await postMessage({ type: 'promptDashboardStateSaved', requestId: msg.requestId, settings: this.getPromptUiSettings() });
					}
				} catch {
					// Ошибка хранения не меняет текущий порядок на экране и не отменяет более поздние действия.
					await postMessage({
						type: 'error', requestId: msg.requestId,
						message: vscode.env.language.startsWith('ru')
							? 'Не удалось сохранить порядок виджетов. Повторите изменение.'
							: 'Could not save widget order. Retry the change.',
					});
				}
				break;
			}

			case 'savePromptDashboardQuickCommand': {
				if (!msg.requestId || !msg.edit?.command) break;
				let error: string | undefined;
				try {
					// Only this widget's edit is applied; the modal keeps its draft until this request is acknowledged.
					await this.stateService.saveDashboardQuickCommand(msg.edit, msg.migration, this.getPromptEditorViewStateSource(panelKey, currentPrompt));
				} catch (cause) {
					error = cause instanceof QuickCommandConflict ? cause.message : 'Не удалось сохранить команду. Повторите сохранение.';
				}
				await postMessage({ type: 'promptDashboardQuickCommandSaved', requestId: msg.requestId, settings: this.getPromptUiSettings(), error });
				break;
			}

			case 'savePromptDashboardPreferences': {
				// Скрытие виджетов учитывается до ожидания записи: следующий за сохранением запрос обновления
				// показанного виджета не должен быть пропущен как запрос к скрытому.
				this.promptDashboardHiddenSections = normalizePromptDashboardHiddenSections(msg.state?.hiddenSections);
				this.syncPromptDashboardCollapsedState();
				// Полный снимок нормализуется и сериализуется StateService без второго optimistic-кеша.
				try {
					await this.stateService.savePromptDashboardPreferences(msg.state, msg.baseState,
						this.getPromptEditorViewStateSource(panelKey, currentPrompt));
					if (msg.requestId) {
						await postMessage({ type: 'promptDashboardStateSaved', requestId: msg.requestId, settings: this.getPromptUiSettings() });
					}
				} catch {
					await postMessage({
						type: 'error', requestId: msg.requestId,
						message: vscode.env.language.startsWith('ru')
							? 'Не удалось сохранить настройки виджетов. Повторите изменение.'
							: 'Could not save widget preferences. Retry the change.',
					});
				}
				break;
			}

			case 'promptDashboardDockerLiveMetricsVisibility': {
				// Запоздавшее true скрытой панели не запускает polling; после reveal webview измеряет видимость заново.
				if (msg.visible !== true || panel.visible) {
					this.promptDashboardService.setDockerLiveMetricsVisibility(msg.visible === true);
				}
				break;
			}

			case 'requestPromptPlanState': {
				const requestedPromptId = (msg.promptId || '').trim();
				const currentPromptId = (currentPrompt.id || '').trim();
				if (requestedPromptId && currentPromptId && requestedPromptId !== currentPromptId) {
					break;
				}

				await this.syncPromptPlanSnapshot(panelKey, currentPrompt);
				break;
			}

			case 'openPromptContentInEditor': {
				await this.openPromptContentInEditor(panelKey, currentPrompt, msg.content || '');
				break;
			}

			case 'startPromptVoiceRecording': {
				await this.promptVoiceService.start(panelKey, msg.sessionId, postMessage);
				break;
			}

			case 'pausePromptVoiceRecording': {
				await this.promptVoiceService.pause(panelKey, msg.sessionId);
				break;
			}

			case 'resumePromptVoiceRecording': {
				await this.promptVoiceService.resume(panelKey, msg.sessionId);
				break;
			}

			case 'markPromptVoiceManualConfirmIntent': {
				this.promptVoiceService.markManualConfirmIntent(panelKey, msg.sessionId);
				break;
			}

			case 'confirmPromptVoiceRecording': {
				await this.promptVoiceService.confirm(panelKey, msg.sessionId);
				break;
			}

			case 'cancelPromptVoiceRecording': {
				await this.promptVoiceService.cancel(panelKey, msg.sessionId);
				break;
			}

			case 'promptVoiceDebugEvent': {
				this.promptVoiceService.logWebviewTrace(panelKey, msg.sessionId, msg.event, msg.status, msg.details);
				break;
			}

			case 'openPromptReportInEditor': {
				currentPrompt.report = typeof msg.report === 'string' ? msg.report : currentPrompt.report;
				await this.openPromptReportInEditor(panelKey, currentPrompt, postMessage, panel);
				break;
			}

			case 'openPromptConfigInEditor': {
				await this.openPromptConfigInEditor(currentPrompt);
				break;
			}

			case 'openPromptPlanInEditor': {
				await this.openPromptPlanInEditor(panelKey, currentPrompt);
				break;
			}

			case 'showPromptHistory': {
				const promptId = (msg.id || currentPrompt.id || '').trim();
				if (!promptId) {
					postMessage({ type: 'error', message: 'Сначала сохраните промпт, затем откройте историю.' });
					break;
				}

				const owner = { promptUuid: currentPrompt.promptUuid, archived: Boolean(currentPrompt.archived) };
				const isStillSelected = () => {
					const live = this.panelPromptRefs.get(panelKey);
					return live?.id === promptId && live.promptUuid === owner.promptUuid && Boolean(live.archived) === owner.archived;
				};
				if (!isStillSelected()) { break; }
				const history = await this.storageService.listPromptHistory(promptId, owner);
				if (!isStillSelected()) { break; }
				if (history.length === 0) {
					vscode.window.showInformationMessage('История для этого промпта пуста.');
					break;
				}

				const items = history.map(entry => {
					const when = new Date(entry.createdAt);
					const label = `${when.toLocaleString('ru-RU')} • ${entry.reason}`;
					return {
						label,
						description: entry.id,
						entryId: entry.id,
					};
				});

				const selected = await vscode.window.showQuickPick(items, {
					placeHolder: 'Выберите ревизию для полного восстановления',
					matchOnDescription: true,
				});

				if (!selected || !isStillSelected()) {
					break;
				}

				const restored = await this.storageService.restorePromptHistory(promptId, selected.entryId, owner);
				if (!isStillSelected()) {
					if (restored) { this._onDidSave.fire(restored.id); }
					break;
				}
				if (!restored) {
					postMessage({ type: 'error', message: 'Не удалось восстановить выбранную ревизию.' });
					break;
				}

				Object.assign(currentPrompt, restored);
				this.setPanelPromptRef(panelKey, currentPrompt);
				setIsDirty(false);
				this.panelDirtyFlags.set(panelKey, false);
				this.panelLatestPromptSnapshots.set(panelKey, null);
				this.panelBasePrompts.set(panelKey, JSON.parse(JSON.stringify(restored)));
				this.updatePromptPanelTitle(panel, restored);
				postMessage(this.buildPromptMessage(restored, {
					reason: 'open',
					editorViewState: this.getPromptEditorViewState(panelKey, restored),
				}));
				await this.broadcastAvailableLanguagesAndFrameworks();
				this._onDidSave.fire(restored.id);
				break;
			}

			case 'generateTitle': {
				if (!areInternalAiFeaturesEnabled()) {
					await this.postInternalAiDisabledError(postMessage);
					break;
				}

				const title = await this.aiService.generateTitle(msg.content);
				postMessage({ type: 'generatedTitle', title });
				break;
			}

			case 'generateDescription': {
				if (!areInternalAiFeaturesEnabled()) {
					await this.postInternalAiDisabledError(postMessage);
					break;
				}

				const description = await this.aiService.generateDescription(msg.content);
				postMessage({ type: 'generatedDescription', description });
				break;
			}

			case 'generateSlug': {
				if (!areInternalAiFeaturesEnabled()) {
					await this.postInternalAiDisabledError(postMessage);
					break;
				}

				const slug = await this.aiService.generateSlug(msg.title, msg.description, this.stateService.getGlobalAgentContext());
				postMessage({ type: 'generatedSlug', slug });
				break;
			}

			case 'improvePromptText': {
				if (!areInternalAiFeaturesEnabled()) {
					await this.postInternalAiDisabledError(postMessage);
					break;
				}

				const projectContext = await this.buildProjectsContextSnapshot(msg.projects || currentPrompt.projects || []);
				const improvedContent = await this.aiService.improvePromptText(msg.content, projectContext);
				postMessage({ type: 'improvedPromptText', content: improvedContent });
				break;
			}

			case 'generateReportFromStagedChanges': {
				const promptSnapshot: Prompt = msg.prompt
					? JSON.parse(JSON.stringify(msg.prompt))
					: JSON.parse(JSON.stringify(currentPrompt));
				try {
					const generatedReportHtml = await this.generateReportHtmlFromPrompt(promptSnapshot);
					postMessage({ type: 'generatedReport', report: generatedReportHtml });
				} catch (error) {
					const warning = error instanceof Error ? error.message : String(error);
					vscode.window.showWarningMessage(warning);
					postMessage({ type: 'error', message: warning });
				}
				break;
			}

			case 'getWorkspaceFolders': {
				const folders = this.workspaceService.getWorkspaceFolders();
				postMessage({ type: 'workspaceFolders', folders });
				break;
			}

			case 'getAvailableModels': {
				const models = await this.aiService.getAvailableModels();
				postMessage({ type: 'availableModels', models });
				break;
			}

			case 'getCustomGroups': {
				if (this.customGroupsService) {
					try {
						const groups = await this.customGroupsService.listGroups();
						postMessage({ type: 'customGroups', groups });
					} catch (error) {
						postMessage({ type: 'error', message: `Custom groups load failed: ${(error as Error).message}` });
					}
				}
				break;
			}

			case 'createCustomGroup': {
				if (this.customGroupsService) {
					try {
						await this.customGroupsService.createGroup(msg.group);
						const groups = await this.customGroupsService.listGroups();
						postMessage({ type: 'customGroups', groups });
					} catch (error) {
						postMessage({ type: 'error', message: `Custom group create failed: ${(error as Error).message}` });
					}
				}
				break;
			}

			case 'updateCustomGroup': {
				if (this.customGroupsService) {
					try {
						await this.customGroupsService.updateGroup(msg.id, msg.patch);
						const groups = await this.customGroupsService.listGroups();
						postMessage({ type: 'customGroups', groups });
					} catch (error) {
						postMessage({ type: 'error', message: `Custom group update failed: ${(error as Error).message}` });
					}
				}
				break;
			}

			case 'deleteCustomGroup': {
				if (this.customGroupsService) {
					try {
						await this.customGroupsService.deleteGroup(msg.id);
						const groups = await this.customGroupsService.listGroups();
						postMessage({ type: 'customGroups', groups });
					} catch (error) {
						postMessage({ type: 'error', message: `Custom group delete failed: ${(error as Error).message}` });
					}
				}
				break;
			}

			case 'replaceCustomGroups': {
				if (this.customGroupsService) {
					try {
						await this.customGroupsService.replaceAll(msg.groups);
						const groups = await this.customGroupsService.listGroups();
						postMessage({ type: 'customGroups', groups });
					} catch (error) {
						postMessage({ type: 'error', message: `Custom groups save failed: ${(error as Error).message}` });
					}
				}
				break;
			}

			case 'getAvailableSkills': {
				const skills = await this.workspaceService.getSkills();
				postMessage({ type: 'availableSkills', skills });
				break;
			}

			case 'getAvailableMcpTools': {
				const tools = await this.workspaceService.getMcpTools();
				postMessage({ type: 'availableMcpTools', tools });
				break;
			}

			case 'getAvailableHooks': {
				const hooks = await this.workspaceService.getHooks();
				postMessage({ type: 'availableHooks', hooks });
				break;
			}

			case 'startChatPreflight': {
				const prompt = msg.prompt ? { ...msg.prompt } : await this.storageService.getPrompt(msg.id);
				const requestId = (msg.requestId || '').trim();
				if (!prompt) {
					postMessage({
						type: 'error',
						message: 'Не удалось подготовить запуск чата: промпт не найден.',
						requestId: requestId || undefined,
					});
					break;
				}

				const shouldCheckAnyBranches = prompt.projects.length > 0
					&& Boolean((prompt.branch || '').trim());
				if (!shouldCheckAnyBranches) {
					postMessage({
						type: 'startChatPreflightResult',
						requestId: requestId || undefined,
						shouldOpenGitFlow: false,
					});
					break;
				}

				const mismatches = await this.getStartChatTrackedBranchMismatches(prompt);
				if (mismatches.length === 0) {
					postMessage({
						type: 'startChatPreflightResult',
						requestId: requestId || undefined,
						shouldOpenGitFlow: false,
					});
					break;
				}

				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const snapshot = await this.gitService.getGitOverlaySnapshot(
					paths,
					this.resolveGitOverlayProjects(prompt.projects, prompt),
					(prompt.branch || '').trim(),
					this.getTrackedBranchesSetting(),
				);
				postMessage({
					type: 'startChatPreflightResult',
					requestId: requestId || undefined,
					shouldOpenGitFlow: true,
					snapshot,
				});
				break;
			}

			case 'startChat': {
				let prompt: Prompt | null = msg.prompt ? { ...msg.prompt } : await this.storageService.getPrompt(msg.id);
				// Повторный запуск не меняет сохранённый статус первой задачи и её общий composer.
				if (this.preparingCopilotCodexChat && this.normalizeChatTarget(prompt?.chatTarget) === 'copilot') {
					postMessage({ type: 'error', message: 'Подготовка другого чата Codex ещё не завершена.', requestId: msg.requestId });
					break;
				}
				const skipBranchMismatchCheck = msg.skipBranchMismatchCheck === true;
				const shouldForceRebindChat = msg.forceRebindChat === true
					&& prompt?.chatTarget !== 'claude' && prompt?.chatTarget !== 'opencode-cli';
				const startChatRequestId = (msg.requestId || '').trim();
				const initialStatus = msg.originalStatus || prompt?.status || 'draft';
				const initialChatSessionIds = [...(prompt?.chatSessionIds || [])];
				let startStatePersisted = false;
				let chatMessageDispatched = false;
				let sessionBindingSucceeded = false;
				let ownsCodexLaunch = false;
				let ownsOpenCodeLaunch = false;
				let hookPayloadBase: Record<string, unknown> | null = null;
				let trackedSessionId = '';
				const defaultStartChatError = 'Не удалось запустить чат. Проверьте, что Copilot Chat доступен, и повторите попытку.';
				const formatStartChatErrorMessage = (error: unknown): string => {
					const raw = error instanceof Error ? error.message : String(error ?? '');
					const normalized = raw.trim();
					if (!normalized) {
						return defaultStartChatError;
					}
					if (normalized.startsWith('Не удалось')) {
						return normalized;
					}
					return `Не удалось запустить чат: ${normalized}`;
				};
				const restorePromptAfterStartFailure = async (): Promise<void> => {
					// CLI возвращает статус после отказа до отправки, даже если подготовка уже была сохранена.
					const isOpenCode = prompt?.chatTarget === 'opencode-cli';
					if (isOpenCode ? chatMessageDispatched : EditorPanelManager.resolveStartChatFailureRecovery({
						startStatePersisted,
						chatMessageDispatched,
					}) !== 'restore') {
						return;
					}

					if (!prompt?.id) {
						return;
					}
					const promptFromStorage = await this.storageService.getPrompt(prompt.id);
					if (!promptFromStorage) {
						return;
					}
					// Поздняя ошибка не отменяет смену цели, закрытие и другие явные переходы состояния.
					if (isOpenCode && (promptFromStorage.promptUuid !== prompt.promptUuid
						|| promptFromStorage.chatTarget !== 'opencode-cli' || promptFromStorage.status !== 'in-progress')) return;
					const restoredChatSessionIds = isOpenCode ? promptFromStorage.chatSessionIds
						: shouldForceRebindChat ? [] : initialChatSessionIds;
					const changed = promptFromStorage.status !== initialStatus
						|| JSON.stringify(promptFromStorage.chatSessionIds || []) !== JSON.stringify(restoredChatSessionIds);
					if (!changed) {
						return;
					}
					promptFromStorage.status = initialStatus;
					promptFromStorage.chatSessionIds = restoredChatSessionIds;
					await this.storageService.savePrompt(promptFromStorage, { historyReason: 'status-change' });
					this.unlockPromptIdAfterChatStart(promptFromStorage);
					Object.assign(prompt, promptFromStorage);
					if (currentPrompt.id === promptFromStorage.id) {
						this.applyPersistedPromptToPanelState(panelKey, currentPrompt, promptFromStorage, {
							clearDirty: true,
						});
						postMessage({ type: 'prompt', prompt: promptFromStorage, reason: 'sync' });
					}
					this._onDidSave.fire(promptFromStorage.id);
				};
				const reportStartChatFailure = async (message: string): Promise<void> => {
					const finalMessage = (message || '').trim() || defaultStartChatError;
					this.hooksOutput.appendLine(`[chat-start] failed for prompt=${prompt?.id || '-'}: ${finalMessage}`);
					if (hookPayloadBase) {
						try {
							await this.runConfiguredHooks(prompt?.hooks || [], {
								event: 'chatError',
								error: finalMessage,
								...hookPayloadBase,
							}, 'chatError');
						} catch (error) {
							this.hooksOutput.appendLine(`[chat-start] chatError hook failed for prompt=${prompt?.id || '-'}: ${error instanceof Error ? error.message : String(error)}`);
						}
					}
					if (prompt?.promptUuid) {
						try {
							await (await this.getChatMemoryInstructionService?.())?.noteChatError(
								prompt.promptUuid,
								finalMessage,
								trackedSessionId || undefined,
							);
						} catch (error) {
							this.hooksOutput.appendLine(`[chat-memory] noteChatError failed for prompt=${prompt.id}: ${error instanceof Error ? error.message : String(error)}`);
						}
					}
					try {
						await restorePromptAfterStartFailure();
					} catch (error) {
						this.hooksOutput.appendLine(`[chat-start] restore after failure failed for prompt=${prompt?.id || '-'}: ${error instanceof Error ? error.message : String(error)}`);
					}
					if (!panel.visible) {
						void vscode.window.showErrorMessage(finalMessage);
					}
					postMessage({ type: 'error', message: finalMessage, requestId: startChatRequestId || undefined });
				};

				if (!prompt || !prompt.content) {
					await reportStartChatFailure('Не удалось запустить чат: промпт пуст или не найден.');
					break;
				}

				if (prompt.chatTarget === 'opencode-cli') {
					if (this.openCodeCliLaunches.has(prompt.promptUuid)) {
						postMessage({ type: 'error', message: 'Подготовка OpenCode CLI для этого промпта ещё не завершена.', requestId: msg.requestId });
						break;
					}
					this.openCodeCliLaunches.add(prompt.promptUuid);
					this.openCodeCliLaunchGenerations.set(prompt.promptUuid, Symbol(prompt.promptUuid));
					ownsOpenCodeLaunch = true;
				}
				try {
					await this.syncIncomingGlobalAgentContextState(
						msg.globalContext,
						msg.globalContextSource,
						panel,
					);

					// --- Branch mismatch check ---
					if (!skipBranchMismatchCheck && prompt.projects.length > 0) {
						const paths = this.workspaceService.getWorkspaceFolderPaths();
						const allowedBranches = this.getAllowedBranchesSetting();
						const mismatches = await this.gitService.getBranchMismatches(paths, prompt.projects, prompt.branch, allowedBranches);
						if (mismatches.length > 0) {
							await restorePromptAfterStartFailure();
							const snapshot = await this.gitService.getGitOverlaySnapshot(
								paths,
								this.resolveGitOverlayProjects(prompt.projects, prompt),
								(prompt.branch || '').trim(),
								this.getTrackedBranchesSetting(),
							);
							postMessage({
								type: 'startChatPreflightResult',
								requestId: startChatRequestId || undefined,
								shouldOpenGitFlow: true,
								snapshot,
							});
							break;
						}
					}

					prompt.status = 'in-progress';
					markPromptChatAutoCompleteAfter(prompt);
					this.lockPromptIdAfterChatStart(prompt);

					const bindSessionToPrompt = async (sessionId: string): Promise<boolean> => {
						const normalizedSessionId = (sessionId || '').trim();
						if (!normalizedSessionId) {
							this.hooksOutput.appendLine(`[chat-start] bind skipped for prompt=${prompt?.id || '-'}: empty session id`);
							return false;
						}
						const promptForSessionBinding = prompt;
						if (!promptForSessionBinding) {
							return false;
						}

						const promptFromStorage = await this.storageService.getPrompt(promptForSessionBinding.id);
						if (!promptFromStorage) {
							this.hooksOutput.appendLine(`[chat-start] bind skipped for prompt=${promptForSessionBinding.id}: prompt missing in storage`);
							return false;
						}
						if (promptFromStorage.chatTarget === 'claude' || promptFromStorage.chatTarget === 'opencode-cli') {
							return false;
						}

						const updatedChatSessionIds = shouldForceRebindChat
							? [normalizedSessionId]
							: [
								normalizedSessionId,
								...(promptFromStorage.chatSessionIds || []).filter(id => id !== normalizedSessionId),
							];
						const changed = JSON.stringify(updatedChatSessionIds) !== JSON.stringify(promptFromStorage.chatSessionIds || []);
						if (!changed) {
							return true;
						}

						promptFromStorage.chatSessionIds = updatedChatSessionIds;
						await this.storageService.savePrompt(promptFromStorage, { historyReason: 'start-chat' });
						this.lockPromptIdAfterChatStart(promptFromStorage);
						try {
							await (await this.getChatMemoryInstructionService?.())?.bindChatSession(promptFromStorage.promptUuid, normalizedSessionId);
						} catch (error) {
							this.hooksOutput.appendLine(`[chat-memory] bindChatSession failed for prompt=${promptFromStorage.id}: ${error instanceof Error ? error.message : String(error)}`);
						}
						Object.assign(promptForSessionBinding, promptFromStorage);
						if (currentPrompt.id === promptFromStorage.id) {
							this.applyPersistedPromptToPanelState(panelKey, currentPrompt, promptFromStorage);
							postMessage({ type: 'prompt', prompt: promptFromStorage, reason: 'sync' });
						}
						this._onDidSave.fire(promptFromStorage.id);
						void this.scheduleChatSessionRename(
							normalizedSessionId,
							promptFromStorage,
							' (bind)',
							{
								notifyOnSuccess: false,
								attemptDelaysMs: [0, 5000, 12000, 25000],
								onInitialAttemptStateChange: (state) => {
									postMessage({
										type: 'chatLaunchRenameState',
										promptId: promptFromStorage.id,
										requestId: startChatRequestId || undefined,
										state,
									});
								},
								keepRetryingLiveRefreshAfterPersist: true,
							},
						);
						this.hooksOutput.appendLine(`[chat-start] prompt=${promptFromStorage.id} bound to session=${normalizedSessionId}`);
						return true;
					};

					// Ensure prompt has id and persist latest editor state before starting chat
					const promptPreviousId = (prompt.id || '').trim() || undefined;
					const renameFromId = await this.ensurePromptIdMatchesTitle(prompt, promptPreviousId);
					const existingBeforeChat = await this.storageService.getPrompt(renameFromId || prompt.id);
					if (existingBeforeChat) {
						prompt.claudeChat = existingBeforeChat.claudeChat;
						prompt.timeSpentWriting = Math.max(prompt.timeSpentWriting || 0, existingBeforeChat.timeSpentWriting || 0);
						prompt.timeSpentImplementing = Math.max(prompt.timeSpentImplementing || 0, existingBeforeChat.timeSpentImplementing || 0);
						prompt.timeSpentOnTask = Math.max(prompt.timeSpentOnTask || 0, existingBeforeChat.timeSpentOnTask || 0);
						prompt.timeSpentUntracked = Number.isFinite(prompt.timeSpentUntracked)
							? Math.max(0, prompt.timeSpentUntracked || 0)
							: (existingBeforeChat.timeSpentUntracked || 0);
						if (shouldForceRebindChat) {
							prompt.chatSessionIds = [];
						} else {
							prompt.chatSessionIds = prompt.chatSessionIds?.length ? prompt.chatSessionIds : (existingBeforeChat.chatSessionIds || []);
						}
					}
					prompt = await this.saveEditorPrompt(prompt, promptPreviousId, { historyReason: 'start-chat' });
					startStatePersisted = true;
					this.lockPromptIdAfterChatStart(prompt);
					const normalizedCurrentPromptId = (currentPrompt.id || '').trim();
					const shouldSyncCurrentPanel = !normalizedCurrentPromptId
						|| normalizedCurrentPromptId === prompt.id
						|| Boolean(renameFromId && normalizedCurrentPromptId === renameFromId);
					if (shouldSyncCurrentPanel) {
						this.applyPersistedPromptToPanelState(panelKey, currentPrompt, prompt, {
							clearDirty: true,
						});
						await this.syncTrackedPromptFilesForPanel(panelKey, currentPrompt, renameFromId);
						if (renameFromId && renameFromId !== prompt.id) {
							postMessage({ type: 'promptSaved', prompt, previousId: renameFromId });
							postMessage({ type: 'prompt', prompt, reason: 'save', previousId: renameFromId });
						} else {
							postMessage({ type: 'prompt', prompt, reason: 'sync' });
						}
					}
					this._onDidSave.fire(prompt.id);

					// Compose query with prompt content and metadata
					const globalContext = await this.resolveGlobalAgentContextForChatStart(
						prompt.id,
						(state) => {
							postMessage({
								type: 'chatContextAutoLoadState',
								promptId: prompt?.id || '',
								requestId: startChatRequestId || undefined,
								state,
							});
						},
					);
					const parts: string[] = [];
					try {
						await this.workspaceService.syncGlobalAgentInstructionsFile(globalContext);
					} catch (error) {
						this.hooksOutput.appendLine(`[global-context] sync project instruction file failed for prompt=${prompt.id}: ${error instanceof Error ? error.message : String(error)}`);
					}
					try {
						await this.workspaceService.ensureProjectInstructionsFolderRegistered();
					} catch (error) {
						this.hooksOutput.appendLine(`[global-context] register .github/instructions failed for prompt=${prompt.id}: ${error instanceof Error ? error.message : String(error)}`);
					}
					// Настроенные инструкции должны быть подготовлены и при запуске чата из восстановленного окна.
					const codeMapService = getCodeMapSettings().enabled ? await this.getCodeMapChatInstructionService?.() : undefined;
					let codeMapSummary: ChatMemoryCodemapSummary | null = null;
					if (codeMapService) {
						try {
							codeMapSummary = await codeMapService.prepareInstruction(prompt) ?? null;
						} catch (error) {
							this.hooksOutput.appendLine(`[codemap] prepareInstruction failed for prompt=${prompt.id}: ${error instanceof Error ? error.message : String(error)}`);
						}
					}
					const memoryService = getMemorySettings().enabled ? await this.getChatMemoryInstructionService?.() : undefined;
					let sessionInstructionRecord: Awaited<ReturnType<ChatMemoryInstructionService['prepareSessionInstruction']>> | null = null;
					if (memoryService) {
						try {
							sessionInstructionRecord = await memoryService.prepareSessionInstruction(prompt) ?? null;
						} catch (error) {
							this.hooksOutput.appendLine(`[chat-memory] prepareSessionInstruction failed for prompt=${prompt.id}: ${error instanceof Error ? error.message : String(error)}`);
						}
					}

					const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || '';
					const storageDir = this.storageService.getStorageDirectoryPath();
					const chatMemoryDirectory = getChatMemoryDirectoryPath(storageDir);
					const chatContextFiles = buildChatContextFiles({
						workspaceRoot,
						storageDir,
						promptContextFiles: prompt.contextFiles,
						sessionInstructionFilePath: sessionInstructionRecord?.instructionFilePath,
						includeCodeMapInstructionFile: Boolean(codeMapService),
					});
					const fileUris = chatContextFiles.allAbsolutePaths.map(filePath => vscode.Uri.file(filePath));

					// Build structured markdown message via chatMessageBuilder
					const promptDirectory = prompt.id
						? this.storageService.getPromptDirectoryPath(prompt.id)
						: '';
					const promptFilePath = prompt.id
						? this.storageService.getPromptMarkdownUri(prompt.id).fsPath
						: '';
					const excludedProjectNames = typeof this.workspaceService.getExcludedProjectNames === 'function'
						? this.resolveVisibleWorkspaceProjects(
							this.workspaceService.getExcludedProjectNames(),
							false,
							true,
						)
						: [];
					const effectiveProjectNames = prompt.projects.length > 0
						? this.resolveVisibleWorkspaceProjects(prompt.projects, false)
						: [];
					const messageContext: ChatMessageContext = {
						workspaceName: this.getPromptHeaderWorkspaceName(),
						promptDirectory,
						promptFilePath,
						chatMemoryDirectory,
						promptContextReferences: chatContextFiles.promptContextReferences,
						instructionReferences: chatContextFiles.instructionReferences,
						effectiveProjectNames,
						excludedProjectNames,
					};
					// Маркер связывает один запуск с первым запросом, в том числе после ручной отправки черновика.
					const codexTitles = prompt.chatTarget === 'codex' ? this.getCodexChatTitles() : undefined;
					const codexLaunch = codexTitles ? {
						marker: createCodexChatMarker(),
						title: formatPromptHeaderTitle(prompt, messageContext.workspaceName),
						titleParts: { workspaceName: messageContext.workspaceName, taskNumber: prompt.taskNumber },
						roots: (vscode.workspace.workspaceFolders ?? []).map(folder => folder.uri.fsPath),
						startedAt: Date.now(),
					} : undefined;
					messageContext.codexLaunchMarker = codexLaunch?.marker;
					parts.push(buildChatMessage(prompt, messageContext, vscode.env.language));

					// Change status to in-progress and save
					if (prompt.status !== 'in-progress') {
						prompt.status = 'in-progress';
						await this.storageService.savePrompt(prompt, { historyReason: 'status-change' });
						if (currentPrompt.id === prompt.id) {
							Object.assign(currentPrompt, prompt);
							setIsDirty(false);
							postMessage({ type: 'prompt', prompt, reason: 'sync' });
						}
						this._onDidSave.fire(prompt.id);
					}

					const query = parts.join('\n');
					const chatTarget = this.normalizeChatTarget(prompt.chatTarget);
					hookPayloadBase = {
						promptId: prompt.id,
						title: prompt.title,
						description: prompt.description,
						status: prompt.status,
						chatTarget,
						query,
						model: prompt.model,
						taskNumber: prompt.taskNumber,
						branch: prompt.branch,
						contextFiles: prompt.contextFiles,
						hooks: prompt.hooks,
						timestamp: new Date().toISOString(),
					};
					const requestStartTimestamp = Date.now();
					await this.runConfiguredHooks(prompt.hooks || [], {
						event: 'beforeChat',
						...hookPayloadBase,
					}, 'beforeChat');

					if (chatTarget !== 'copilot') {
						try {
							const commands = await vscode.commands.getCommands(true);
							const dispatchResult = await this.dispatchExternalChatTarget(
								chatTarget, prompt, query, fileUris, commands, messageContext.workspaceName,
							);
							// Даже выданный в буфер текст можно отправить позднее. Отправку подтверждает сам Codex.
							if (codexLaunch) codexTitles?.track({ ...codexLaunch, requestFile: dispatchResult.requestFile });
							if (chatTarget === 'claude') {
								const latest = await this.storageService.getPrompt(prompt.id) || prompt;
								if (currentPrompt.id === latest.id && currentPrompt.promptUuid === latest.promptUuid) {
									Object.assign(currentPrompt, latest);
									postMessage({ type: 'prompt', prompt: latest, reason: 'sync' });
								}
							}
							chatMessageDispatched = dispatchResult.dispatched;
							await appendPromptAiLog({
								kind: 'chat',
								prompt: query,
								callerMethod: `EditorPanelManager.startChat.${chatTarget}${dispatchResult.dispatched ? '' : '.clipboard'}`,
								model: prompt.model || chatTarget,
							});
							// План и служебный файл меняются только после фактической отправки внешнего запроса.
							if (dispatchResult.dispatched) {
								await this.clearPromptPlanFileIfExists(panelKey, prompt.id);
								try {
									await this.storageService.createAgentFile(prompt.id);
								} catch (error) {
									this.hooksOutput.appendLine(`[agent-file] create agent.json failed for prompt=${prompt.id}: ${error instanceof Error ? error.message : String(error)}`);
								}
							}
							if (dispatchResult.dispatched) {
								postMessage({ type: 'chatStarted', promptId: prompt.id, requestId: startChatRequestId || undefined });
								postMessage({ type: 'chatRequestStarted', promptId: prompt.id, requestId: startChatRequestId || undefined });
							}
							postMessage({ type: 'chatOpened', promptId: prompt.id, requestId: startChatRequestId || undefined });
							if (dispatchResult.message) {
								postMessage({ type: 'info', message: dispatchResult.message, requestId: startChatRequestId || undefined });
							}
							try {
								const memorySummary = await this.buildChatMemorySummary(
									sessionInstructionRecord,
									chatContextFiles,
									prompt,
									panel.webview,
									codeMapSummary,
								);
								postMessage({ type: 'chatMemorySummary', memorySummary, promptId: prompt.id });
							} catch {
								// Non-critical: summary display failure must not block chat
							}
						} catch (error) {
							if (chatTarget !== 'opencode-cli') startStatePersisted = false;
							await reportStartChatFailure(formatStartChatErrorMessage(error));
						}
						break;
					}

					let requestModelIdentifier = '';
					let requestModelSelector: vscode.LanguageModelChatSelector | undefined;

					// Для нового чата Codex (Agent Host) режим всегда Agent, иначе VS Code оставляет его в Ask.
					const selectedChatSessionType = await this.aiService.resolveSelectedChatSessionType();
					if (this.preparingCopilotCodexChat) throw new Error('Подготовка другого чата Codex ещё не завершена.');
					if (isCodexAgentHostSessionType(selectedChatSessionType)) {
						this.preparingCopilotCodexChat = true;
						ownsCodexLaunch = true;
					}
					// Фиксируем запомненную модель до открытия созданной сессии и обновления model picker.
					const initialCodexModel = isCodexAgentHostSessionType(selectedChatSessionType)
						&& (!prompt.model || isKeepCurrentChatModel(prompt.model))
						? await this.aiService.resolveSelectedSessionTypeModel() : undefined;
					if (isCodexAgentHostSessionType(selectedChatSessionType)) {
						await this.ensureNewChatSessionDefaultAgentMode();
					}
					const chatMode = resolveChatModeForSessionType(prompt.chatMode, selectedChatSessionType);
					const chatModeName = chatMode === 'agent' ? 'Agent' : 'Plan';

					// Open chat in the requested mode using mode-specific commands first
					const openChatCmds = chatMode === 'agent'
						? ['workbench.action.chat.openAgent', 'workbench.action.chat.open']
						: [`workbench.action.chat.open${chatModeName}`, 'workbench.action.chat.open'];
					let opened = false;
					for (const openCmd of openChatCmds) {
						try {
							if (openCmd === 'workbench.action.chat.open') {
								await vscode.commands.executeCommand(openCmd, { mode: chatModeName });
							} else {
								await vscode.commands.executeCommand(openCmd);
							}
							opened = true;
							break;
						} catch {
							// try next open command
						}
					}

					// Ensure correct mode via toggleAgentMode (accepts both id and name)
					if (opened) {
						try {
							await vscode.commands.executeCommand(
								'workbench.action.chat.toggleAgentMode',
								{ modeId: chatMode },
							);
						} catch {
							// best-effort mode switch
						}
					}

					if (prompt.model && !isKeepCurrentChatModel(prompt.model)) {
						try {
							await new Promise(resolve => setTimeout(resolve, 200));
							const storageModel = await this.aiService.resolveModelStorageIdentifier(prompt.model);
							requestModelIdentifier = storageModel || requestModelIdentifier;
							requestModelSelector = await this.aiService.resolveChatOpenModelSelector(prompt.model);
							await this.aiService.tryApplyChatModelSafely(prompt.model);
						} catch {
							// keep default model if model switch fails
						}
					}

					const sendMessage = async (message: string): Promise<void> => {
						const modelForLog = String(
							requestModelIdentifier
							|| requestModelSelector?.id
							|| requestModelSelector?.family
							|| prompt?.model
							|| '',
						).trim() || 'default';
						if (requestModelSelector) {
							try {
								const openArg: Record<string, unknown> = {
									query: message,
									modelSelector: requestModelSelector,
									mode: chatModeName,
								};
								await vscode.commands.executeCommand('workbench.action.chat.open', openArg);
								await appendPromptAiLog({
									kind: 'chat',
									prompt: message,
									callerMethod: 'EditorPanelManager.startChat',
									model: modelForLog,
								});
								return;
							} catch {
								// fallback to compatibility variants
							}
						}

						const args: unknown[] = [
							{ query: message, mode: chatModeName },
							{ query: message },
							message,
							{ message },
							{ prompt: message },
						];

						if (requestModelIdentifier) {
							args.unshift(
								{ query: message, userSelectedModelId: requestModelIdentifier, mode: chatModeName },
								{ query: message, userSelectedModelId: requestModelIdentifier },
								{ query: message, modelId: requestModelIdentifier, mode: chatModeName },
								{ query: message, model: requestModelIdentifier, mode: chatModeName },
								{ message, userSelectedModelId: requestModelIdentifier },
								{ prompt: message, userSelectedModelId: requestModelIdentifier },
								{ query: message, options: { userSelectedModelId: requestModelIdentifier } },
							);
						}

						for (const arg of args) {
							for (const openCmd of openChatCmds) {
								try {
									await vscode.commands.executeCommand(openCmd, arg);
									await appendPromptAiLog({
										kind: 'chat',
										prompt: message,
										callerMethod: 'EditorPanelManager.startChat',
										model: modelForLog,
									});
									return;
								} catch {
									// try next variant
								}
							}
						}

						throw new Error('VS Code не принял команду отправки сообщения в чат.');
					};

					/** Заполняет поле Copilot подготовленным текстом без отправки сообщения. */
					const prepareChatInput = async (message: string): Promise<void> => {
						const partialArgs: Array<Record<string, unknown>> = [
							...(requestModelSelector
								? [{
									query: message,
									modelSelector: requestModelSelector,
									mode: chatModeName,
									isPartialQuery: true,
								}]
								: []),
							{ query: message, mode: chatModeName, isPartialQuery: true },
							{ query: message, isPartialQuery: true },
						];

						if (requestModelIdentifier) {
							partialArgs.unshift(
								{ query: message, userSelectedModelId: requestModelIdentifier, mode: chatModeName, isPartialQuery: true },
								{ query: message, userSelectedModelId: requestModelIdentifier, isPartialQuery: true },
								{ query: message, modelId: requestModelIdentifier, mode: chatModeName, isPartialQuery: true },
							);
						}

						for (const partialArg of partialArgs) {
							try {
								await vscode.commands.executeCommand('workbench.action.chat.open', partialArg);
								return;
							} catch {
								// try the next compatibility variant
							}
						}

						throw new Error('VS Code не принял текст для поля чата.');
					};

					const forceNewChatSession = async (): Promise<void> => {
						const commands = await vscode.commands.getCommands(true);
						const newSessionCmds = [
							'workbench.action.chat.newChat',
							'workbench.action.chat.new',
							'workbench.action.chat.openNew',
							'workbench.action.chat.clear',
						].filter(c => commands.includes(c));

						for (const cmd of newSessionCmds) {
							try {
								await vscode.commands.executeCommand(cmd);
								return;
							} catch {
								// try next command
							}
						}
					};

					await new Promise(resolve => setTimeout(resolve, 150));
					const commands = await vscode.commands.getCommands(true);
					const sessionIdsToExclude = new Set<string>(initialChatSessionIds.filter(Boolean));
					const activeSessionBeforeStart = await this.stateService.getActiveChatSessionId(1200, 150);
					if (activeSessionBeforeStart) {
						sessionIdsToExclude.add(activeSessionBeforeStart);
					}
					// Codex получает отдельную адресную сессию; newChat после этого сбросил бы её разрешения.
					if (isCodexAgentHostSessionType(selectedChatSessionType)) {
						try {
							await this.prepareCopilotCodexChat(prompt);
						} catch (error) {
							// Сохраняем полный текст для восстановления, не отправляя его в неподтверждённый чат.
							await vscode.env.clipboard.writeText(query);
							throw new Error(`${error instanceof Error ? error.message : 'Не удалось подготовить Full Access.'} `
								+ 'Текст задачи скопирован в буфер обмена; автоматическая отправка отменена.');
						}
					} else if (shouldForceRebindChat) {
						await forceNewChatSession();
						await new Promise(resolve => setTimeout(resolve, 120));
					}

					// Keep the active chat selection untouched when the prompt uses the keep-current sentinel.
					if (prompt.model && !isKeepCurrentChatModel(prompt.model)) {
						const storageModel = await this.aiService.resolveModelStorageIdentifier(prompt.model);
						requestModelIdentifier = storageModel || requestModelIdentifier;
						requestModelSelector = await this.aiService.resolveChatOpenModelSelector(prompt.model);
						await this.aiService.tryApplyChatModelSafely(prompt.model);
					} else {
						// Codex через Agent Host запускает ветку с моделью из запроса; если модель была только
						// «запомнена», VS Code иногда стартует ветку с провайдером Copilot и она навсегда
						// получает ошибку model_not_supported. Явный выбор той же модели, как вручную в списке,
						// передаётся вместе с текстом через modelSelector и закрепляет модель до отправки.
						const sessionTypeModel = initialCodexModel ?? await this.aiService.resolveSelectedSessionTypeModel();
						if (sessionTypeModel) {
							requestModelSelector = sessionTypeModel.selector;
							this.hooksOutput.appendLine(
								`[chat-start] reapplying remembered ${sessionTypeModel.sessionType} model `
								+ `${sessionTypeModel.identifier} for prompt=${prompt.id}`,
							);
						}
					}

					const attachFiles = async () => {
						const attachCmds = [
							'workbench.action.chat.attachFile',
							'workbench.action.chat.addFile',
							'workbench.action.chat.addContext',
							'workbench.action.chat.attachContext',
						].filter(c => commands.includes(c));

						for (const cmd of attachCmds) {
							for (const fileUri of fileUris) {
								try {
									await vscode.commands.executeCommand(cmd, fileUri);
								} catch {
									try {
										await vscode.commands.executeCommand(cmd, { uri: fileUri });
									} catch {
										// try next variant
									}
								}
							}
						}
					};

					if (fileUris.length > 0) {
						await attachFiles();
					}

					// При отключенном автостарте пользователь отправляет заполненное сообщение вручную.
					if (prompt.autoStartChat === false) {
						await prepareChatInput(query);
						this.hooksOutput.appendLine(`[chat-start] Copilot Chat prompt prepared without auto-submit for prompt=${prompt.id}`);
						postMessage({ type: 'chatOpened', promptId: prompt.id, requestId: startChatRequestId || undefined });
						break;
					}

					await sendMessage(query);
					chatMessageDispatched = true;
					await this.clearPromptPlanFileIfExists(panelKey, prompt.id);

					/* Create agent.json only after the chat message was dispatched. */
					try {
						await this.storageService.createAgentFile(prompt.id);
					} catch (error) {
						this.hooksOutput.appendLine(`[agent-file] create agent.json failed for prompt=${prompt.id}: ${error instanceof Error ? error.message : String(error)}`);
					}
					let chatRequestStartedNotified = false;
					let chatOpenedNotified = false;
					const trackedPromptId = prompt?.id || '';
					const notifyChatRequestStarted = (sessionId?: string): void => {
						if (chatRequestStartedNotified) {
							return;
						}
						chatRequestStartedNotified = true;
						postMessage({
							type: 'chatRequestStarted',
							promptId: trackedPromptId,
							requestId: startChatRequestId || undefined,
							sessionId: (sessionId || '').trim() || undefined,
						});
					};
					const notifyChatOpened = (): void => {
						if (chatOpenedNotified) {
							return;
						}
						chatOpenedNotified = true;
						postMessage({ type: 'chatOpened', promptId: trackedPromptId, requestId: startChatRequestId || undefined });
					};
					const notifySessionConfirmationTimeout = (): void => {
						const message = 'Запуск чата не подтвердился. Можно попробовать ещё раз.';
						this.hooksOutput.appendLine(`[chat-start] confirmation timeout for prompt=${prompt?.id || '-'}; request did not produce a detectable chat session`);
						postMessage({ type: 'error', message, requestId: startChatRequestId || undefined });
					};
					postMessage({ type: 'chatStarted', promptId: prompt.id, requestId: startChatRequestId || undefined });

					// Send memory summary to the Process tab
					try {
						const memorySummary = await this.buildChatMemorySummary(
							sessionInstructionRecord,
							chatContextFiles,
							prompt,
							panel.webview,
							codeMapSummary,
						);
						postMessage({ type: 'chatMemorySummary', memorySummary, promptId: prompt.id });
					} catch {
						// Non-critical: summary display failure must not block chat
					}

					void (async () => {
						const bindConfirmedSession = async (sessionId: string, source: string): Promise<boolean> => {
							const normalizedSessionId = (sessionId || '').trim();
							if (!normalizedSessionId) {
								return false;
							}
							trackedSessionId = normalizedSessionId;
							notifyChatRequestStarted(normalizedSessionId);
							this.hooksOutput.appendLine(`[chat-start] binding prompt=${trackedPromptId || '-'} via ${source} session=${normalizedSessionId}`);
							sessionBindingSucceeded = await bindSessionToPrompt(normalizedSessionId);
							if (sessionBindingSucceeded) {
								notifyChatOpened();
							}
							return sessionBindingSucceeded;
						};

						const waitForCompletionSnapshot = async (
							timeoutMs: number,
							pollIntervalMs: number,
							source: string,
						): Promise<Awaited<ReturnType<StateService['waitForChatRequestCompletion']>>> => {
							const completion = await this.stateService.waitForChatRequestCompletion(
								requestStartTimestamp,
								timeoutMs,
								pollIntervalMs,
								trackedSessionId || undefined,
							);
							if (Number(completion.lastRequestStarted || 0) > 0) {
								notifyChatRequestStarted(completion.sessionId || trackedSessionId);
							}
							if (!sessionBindingSucceeded && completion.sessionId) {
								await bindConfirmedSession(completion.sessionId, source);
							}
							return completion;
						};

						/** Retry session confirmation once more before surfacing a user-visible timeout. */
						const waitForLateSessionConfirmation = async (
						): Promise<Awaited<ReturnType<StateService['waitForChatRequestCompletion']>> | null> => {
							const lateActiveSessionId = await this.stateService.getActiveChatSessionId(
								CHAT_START_CONFIRMATION_GRACE_TIMEOUT_MS,
								CHAT_START_CONFIRMATION_ACTIVE_SESSION_POLL_INTERVAL_MS,
								{
									excludeSessionIds: Array.from(sessionIdsToExclude),
								},
							);
							const lateActiveSessionSource = shouldForceRebindChat
								? 'active-session-confirmation-grace-rebind'
								: 'active-session-confirmation-grace';
							if (await bindConfirmedSession(lateActiveSessionId, lateActiveSessionSource)) {
								if (shouldForceRebindChat) {
									sessionIdsToExclude.add(lateActiveSessionId);
								}
								this.hooksOutput.appendLine(
									`[chat-start] confirmation grace bound late session for prompt=${trackedPromptId || '-'}; session=${lateActiveSessionId}`,
								);
								return null;
							}

							const graceCompletion = await waitForCompletionSnapshot(
								CHAT_START_CONFIRMATION_GRACE_TIMEOUT_MS,
								CHAT_START_CONFIRMATION_GRACE_POLL_INTERVAL_MS,
								'request-completion-confirmation-grace',
							);
							const requestObserved = Number(graceCompletion.lastRequestStarted || 0) > 0;
							if (sessionBindingSucceeded || requestObserved) {
								this.hooksOutput.appendLine(
									`[chat-start] confirmation grace observed late request activity for prompt=${trackedPromptId || '-'}; session=${graceCompletion.sessionId || '-'} started=${graceCompletion.lastRequestStarted || 0}`,
								);
								return graceCompletion;
							}

							return null;
						};

						let completion: Awaited<ReturnType<StateService['waitForChatRequestCompletion']>> | null = null;

						if (shouldForceRebindChat) {
							const freshActiveSessionId = await this.stateService.getActiveChatSessionId(7000, 150, {
								excludeSessionIds: Array.from(sessionIdsToExclude),
							});
							if (await bindConfirmedSession(freshActiveSessionId, 'active-session-rebind')) {
								sessionIdsToExclude.add(freshActiveSessionId);
							}
						}

						if (!sessionBindingSucceeded) {
							this.hooksOutput.appendLine(`[chat-start] waiting for indexed session start for prompt=${prompt.id}`);
							const startedSession = await this.stateService.waitForChatSessionStarted(
								requestStartTimestamp,
								shouldForceRebindChat ? 20000 : 15000,
								500,
								trackedSessionId || undefined,
							);
							this.hooksOutput.appendLine(`[chat-start] indexed session result for prompt=${prompt.id}: ok=${String(startedSession.ok)} session=${startedSession.sessionId || '-'} reason=${startedSession.reason || '-'}`);
							if (startedSession.ok && startedSession.sessionId) {
								await bindConfirmedSession(startedSession.sessionId, 'session-index');
							}
						}

						if (!sessionBindingSucceeded) {
							const activeSessionId = shouldForceRebindChat
								? await this.stateService.getActiveChatSessionId(15000, 250, {
									excludeSessionIds: Array.from(sessionIdsToExclude),
								})
								: await this.stateService.getActiveChatSessionId(10000, 250, {
									excludeSessionIds: Array.from(sessionIdsToExclude),
								});
							const activeSessionSource = shouldForceRebindChat
								? 'active-session-late-rebind'
								: 'active-session-fallback';
							if (await bindConfirmedSession(activeSessionId, activeSessionSource)) {
								if (shouldForceRebindChat) {
									sessionIdsToExclude.add(activeSessionId);
								}
							} else {
								const launchConfirmation = await waitForCompletionSnapshot(
									shouldForceRebindChat ? 7000 : 5000,
									500,
									'request-completion-confirmation',
								);
								const requestObserved = Number(launchConfirmation.lastRequestStarted || 0) > 0;
								if (sessionBindingSucceeded || requestObserved) {
									completion = launchConfirmation;
									this.hooksOutput.appendLine(
										`[chat-start] confirmation fallback observed request activity for prompt=${prompt.id}; session=${launchConfirmation.sessionId || '-'} started=${launchConfirmation.lastRequestStarted || 0}`,
									);
								} else {
									const lateConfirmation = await waitForLateSessionConfirmation();
									if (lateConfirmation) {
										completion = lateConfirmation;
									} else if (!sessionBindingSucceeded) {
										if (shouldForceRebindChat) {
											this.hooksOutput.appendLine(`[chat-start] session confirmation timeout for prompt=${prompt.id}; new chat session was not confirmed after rebind request`);
										} else {
											this.hooksOutput.appendLine(`[chat-start] session confirmation timeout for prompt=${prompt.id}; chat message was dispatched but session was not detected yet`);
										}
										notifySessionConfirmationTimeout();
									}
								}
							}
						}

						completion = completion || await waitForCompletionSnapshot(
							180000,
							1000,
							'request-completion',
						);
						const shouldCaptureAgentFinalResponse = this.shouldCaptureAgentFinalResponse();
						const chatResponse = await this.tryReadChatMarkdownFromClipboard();
						const chatReportText = chatResponse.markdown;
						const chatReportHtml = chatResponse.html;
						const completionObserved = Number(completion.lastRequestEnded || 0) > Number(completion.lastRequestStarted || 0);
						const completionSessionId = String(completion.sessionId || '').trim();
						const shouldFinalizeTrackedChat = EditorPanelManager.shouldFinalizeTrackedChatCompletion({
							sessionBindingSucceeded,
							trackedSessionId,
							completionSessionId,
						});
						const shouldFinalizeTrackedCompletion = completion.ok && shouldFinalizeTrackedChat;
						this.hooksOutput.appendLine(
							`[chat-track] prompt=${prompt.id} trackedSessionId=${trackedSessionId || '-'} binding=${String(sessionBindingSucceeded)} completionOk=${completion.ok} observed=${String(completionObserved)} reason=${completion.reason || '-'} sessionId=${completion.sessionId || '-'} started=${completion.lastRequestStarted || 0} ended=${completion.lastRequestEnded || 0} responseState=${completion.lastResponseState ?? -1} requestModelState=${completion.requestModelState ?? -1} hasResult=${String(completion.hasRequestResult)} pendingEdits=${String(completion.hasPendingEdits)} markdown=${chatReportHtml ? 'yes' : 'no'} finalize=${String(shouldFinalizeTrackedCompletion)}`
						);
						if (shouldFinalizeTrackedCompletion) {
							const promptToComplete = await this.storageService.getPrompt(prompt.id);
							if (promptToComplete?.chatTarget === 'claude' || promptToComplete?.chatTarget === 'opencode-cli') {
								return;
							}
							if (promptToComplete) {
								const shouldFreezeDerivedTime = EditorPanelManager.shouldFreezeDerivedTime(promptToComplete.status);
								const startedAt = Number(completion.lastRequestStarted || requestStartTimestamp);
								const endedAt = Number(completion.lastRequestEnded || Date.now());
								const implementingDelta = Math.max(0, endedAt - startedAt);
								if (!shouldFreezeDerivedTime && implementingDelta > 0
									&& promptToComplete.claudeChat?.copilotAccountedMs === undefined) {
									promptToComplete.timeSpentImplementing = (promptToComplete.timeSpentImplementing || 0) + implementingDelta;
								} else if (shouldFreezeDerivedTime && implementingDelta > 0) {
									this.hooksOutput.appendLine(
										`[chat-track] completion skipped implementing increment for closed prompt=${promptToComplete.id} delta=${implementingDelta}`,
									);
								}

								const sessionId = String(completion.sessionId || '').trim();
								if (sessionId) {
									promptToComplete.chatSessionIds = [
										sessionId,
										...(promptToComplete.chatSessionIds || []).filter(id => id !== sessionId),
									];
								}
								if (shouldCaptureAgentFinalResponse && chatReportHtml) {
									promptToComplete.report = chatReportHtml;
								}
								const completionStatus = this.resolveTerminalStatusFromHooks(
									prompt?.hooks || [],
									'afterChatCompleted',
								) || 'completed';
								if (!shouldFreezeDerivedTime && promptToComplete.status !== completionStatus) {
									promptToComplete.status = completionStatus;
								}
								await this.storageService.savePrompt(promptToComplete);
								if (currentPrompt.id === promptToComplete.id) {
									Object.assign(currentPrompt, promptToComplete);
									postMessage({ type: 'prompt', prompt: promptToComplete, reason: 'sync' });
								}
								this._onDidSave.fire(promptToComplete.id);
								await this.scheduleChatSessionRename(
									String(completion.sessionId || trackedSessionId || promptToComplete.chatSessionIds?.[0] || ''),
									promptToComplete,
								);
								this.scheduleTrackedChatStateRefresh(
									promptToComplete.id,
									currentPrompt,
									postMessage,
									'afterChatCompleted',
									[3000],
								);
							}

							this.hooksOutput.appendLine(`[chat-track] afterChatCompleted fired for prompt=${prompt.id}`);
							await this.runConfiguredHooks(prompt?.hooks || [], {
								event: 'afterChatCompleted',
								...hookPayloadBase,
								status: promptToComplete?.status || prompt.status,
								report: shouldCaptureAgentFinalResponse ? (promptToComplete?.report || '') : '',
								reportText: shouldCaptureAgentFinalResponse
									? (chatReportText || this.reportHtmlToText(promptToComplete?.report || ''))
									: '',
								chatSessionId: trackedSessionId || '',
								timeSpentImplementing: promptToComplete?.timeSpentImplementing || 0,
							}, 'afterChatCompleted');
							try {
								await (await this.getChatMemoryInstructionService?.())?.completeChatSession(
									prompt.promptUuid,
									'afterChatCompleted',
									trackedSessionId || undefined,
								);
							} catch (error) {
								this.hooksOutput.appendLine(`[chat-memory] completeChatSession failed for prompt=${prompt.id}: ${error instanceof Error ? error.message : String(error)}`);
							}
							return;
						}

						if (completion.ok && !shouldFinalizeTrackedChat) {
							this.hooksOutput.appendLine(`[chat-track] skip auto-complete for prompt=${prompt.id}: chat completion observed before session binding was confirmed`);
						}

						if (chatReportHtml) {
							const promptForTiming = await this.storageService.getPrompt(prompt.id);
							if (promptForTiming?.chatTarget === 'claude' || promptForTiming?.chatTarget === 'opencode-cli') {
								return;
							}
							if (promptForTiming) {
								const shouldFreezeDerivedTime = EditorPanelManager.shouldFreezeDerivedTime(promptForTiming.status);
								const startedAt = Number(completion.lastRequestStarted || requestStartTimestamp);
								const endedAt = Number(completion.lastRequestEnded || Date.now());
								const implementingDelta = Math.max(0, endedAt - startedAt);
								if (!shouldFreezeDerivedTime && implementingDelta > 0
									&& promptForTiming.claudeChat?.copilotAccountedMs === undefined) {
									promptForTiming.timeSpentImplementing = (promptForTiming.timeSpentImplementing || 0) + implementingDelta;
								} else if (shouldFreezeDerivedTime && implementingDelta > 0) {
									this.hooksOutput.appendLine(
										`[chat-track] fallback skipped implementing increment for closed prompt=${promptForTiming.id} delta=${implementingDelta}`,
									);
								}
								if (shouldCaptureAgentFinalResponse) {
									promptForTiming.report = chatReportHtml;
								}
								await this.storageService.savePrompt(promptForTiming);
								if (currentPrompt.id === promptForTiming.id) {
									Object.assign(currentPrompt, promptForTiming);
									postMessage({ type: 'prompt', prompt: promptForTiming, reason: 'sync' });
								}
								this._onDidSave.fire(promptForTiming.id);
								this.scheduleTrackedChatStateRefresh(
									promptForTiming.id,
									currentPrompt,
									postMessage,
									'afterChatCompleted-fallback',
								);
							}

							await this.scheduleChatSessionRename(
								String(completion.sessionId || trackedSessionId || promptForTiming?.chatSessionIds?.[0] || ''),
								promptForTiming || prompt,
								' (fallback)',
							);

							this.hooksOutput.appendLine(`[chat-track] afterChatCompleted fired via markdown fallback for prompt=${prompt.id}`);
							await this.runConfiguredHooks(prompt?.hooks || [], {
								event: 'afterChatCompleted',
								...hookPayloadBase,
								status: promptForTiming?.status || prompt.status,
								report: shouldCaptureAgentFinalResponse ? (promptForTiming?.report || '') : '',
								reportText: shouldCaptureAgentFinalResponse
									? (chatReportText || this.reportHtmlToText(promptForTiming?.report || ''))
									: '',
								chatSessionId: trackedSessionId || '',
								timeSpentImplementing: promptForTiming?.timeSpentImplementing || 0,
							}, 'afterChatCompleted');
							try {
								await (await this.getChatMemoryInstructionService?.())?.completeChatSession(
									prompt.promptUuid,
									'afterChatCompleted',
									trackedSessionId || undefined,
								);
							} catch (error) {
								this.hooksOutput.appendLine(`[chat-memory] completeChatSession fallback failed for prompt=${prompt.id}: ${error instanceof Error ? error.message : String(error)}`);
							}
							return;
						}

						// Старый Copilot tracker не меняет задачу внешнего чата и не запускает её error hooks.
						if (['claude', 'opencode-cli'].includes((await this.storageService.getPrompt(prompt.id))?.chatTarget || '')) {
							return;
						}
						let chatErrorStatus = prompt?.status || 'in-progress';
						const terminalErrorStatus = this.resolveTerminalStatusFromHooks(
							prompt?.hooks || [],
							'chatError',
						);
						if (terminalErrorStatus && prompt?.id) {
							const promptToStop = await this.storageService.getPrompt(prompt.id);
							if (promptToStop?.chatTarget === 'claude' || promptToStop?.chatTarget === 'opencode-cli') {
								return;
							}
							if (promptToStop) {
								chatErrorStatus = promptToStop.status;
								if (promptToStop.status !== terminalErrorStatus) {
									promptToStop.status = terminalErrorStatus;
									const savedStoppedPrompt = await this.storageService.savePrompt(promptToStop, {
										historyReason: 'status-change',
									});
									chatErrorStatus = savedStoppedPrompt.status;
									try {
										await (await this.getChatMemoryInstructionService?.())?.handlePromptStatusChange(savedStoppedPrompt);
									} catch (error) {
										this.hooksOutput.appendLine(`[chat-memory] chatError status cleanup failed for prompt=${savedStoppedPrompt.id}: ${error instanceof Error ? error.message : String(error)}`);
									}
									if (currentPrompt.id === savedStoppedPrompt.id) {
										Object.assign(currentPrompt, savedStoppedPrompt);
										postMessage({ type: 'prompt', prompt: savedStoppedPrompt, reason: 'sync' });
									}
									this._onDidSave.fire(savedStoppedPrompt.id);
									Object.assign(prompt, savedStoppedPrompt);
								}
							}
						}

						await this.runConfiguredHooks(prompt?.hooks || [], {
							event: 'chatError',
							error: `Chat completion not detected (${completion.reason || 'unknown'})`,
							chatCompletion: completion,
							...hookPayloadBase,
							status: chatErrorStatus,
						}, 'chatError');
						try {
							await (await this.getChatMemoryInstructionService?.())?.noteChatError(
								prompt.promptUuid,
								`Chat completion not detected (${completion.reason || 'unknown'})`,
								trackedSessionId || undefined,
							);
						} catch (error) {
							this.hooksOutput.appendLine(`[chat-memory] noteChatError completion failed for prompt=${prompt.id}: ${error instanceof Error ? error.message : String(error)}`);
						}
						if (prompt?.id) {
							this.scheduleTrackedChatStateRefresh(
								prompt.id,
								currentPrompt,
								postMessage,
								'chatError-catch-up',
							);
						}
						this.hooksOutput.appendLine(`[chat-track] chatError fired for prompt=${prompt.id}: completion not detected`);
					})();
				} catch (error) {
					await reportStartChatFailure(formatStartChatErrorMessage(error));
				} finally {
					if (ownsCodexLaunch) this.preparingCopilotCodexChat = false;
					if (ownsOpenCodeLaunch && prompt) this.openCodeCliLaunches.delete(prompt.promptUuid);
				}
				break;
			}

			case 'openChat': {
				const targetPrompt = await this.storageService.getPrompt(msg.id || currentPrompt.id) || currentPrompt;
				if (targetPrompt.chatTarget === 'opencode-cli') {
					this.openOpenCodeCliChat(targetPrompt, postMessage);
					break;
				}
				if (targetPrompt.chatTarget === 'claude') {
					try {
						await this.openBoundClaudeChat(targetPrompt, postMessage, currentPrompt);
					} catch (error) {
						postMessage({ type: 'error', message: error instanceof Error ? error.message : 'Claude Code недоступен.' });
					}
					break;
				}
				let sessionIdToOpen = String(msg.sessionId || '').trim();
				let hadBoundSessionRequest = Boolean(sessionIdToOpen);
				const promptIdToOpen = String(msg.id || currentPrompt.id || '').trim();
				if (msg.id) {
					const promptFromStorage = await this.storageService.getPrompt(msg.id);
					if (promptFromStorage) {
						const chatTarget = this.normalizeChatTarget(promptFromStorage.chatTarget);
						if (chatTarget !== 'copilot') {
							if (promptFromStorage.status !== 'in-progress') {
								promptFromStorage.status = 'in-progress';
								markPromptChatAutoCompleteAfter(promptFromStorage);
								await this.storageService.savePrompt(promptFromStorage, { historyReason: 'status-change' });
								if (currentPrompt.id === promptFromStorage.id) {
									Object.assign(currentPrompt, promptFromStorage);
									postMessage({ type: 'prompt', prompt: promptFromStorage, reason: 'sync' });
								}
								this._onDidSave.fire(promptFromStorage.id);
							}
							const openedExternal = await this.openExternalChatTarget(chatTarget);
							if (openedExternal) {
								postMessage({ type: 'chatOpened', promptId: promptIdToOpen || currentPrompt.id });
							} else {
								postMessage({ type: 'error', message: chatTarget === 'kilo' ? 'Kilo Code не установлен или недоступен.' : 'OpenAI Codex не установлен или недоступен.' });
							}
							break;
						}
						hadBoundSessionRequest = hadBoundSessionRequest || (promptFromStorage.chatSessionIds || []).length > 0;
						// --- Branch mismatch check ---
						if (promptFromStorage.projects.length > 0) {
							const paths = this.workspaceService.getWorkspaceFolderPaths();
							const allowedBranches = this.getAllowedBranchesSetting();
							const mismatches = await this.gitService.getBranchMismatches(paths, promptFromStorage.projects, promptFromStorage.branch, allowedBranches);
							if (mismatches.length > 0) {
								const details = mismatches.map(m => `Ветка проекта ${m.project} переключена на ${m.currentBranch}`).join('\n');
								const answer = await vscode.window.showWarningMessage(
									details,
									{ modal: true },
									'Продолжить',
								);
								if (answer !== 'Продолжить') {
									break;
								}
							}
						}

						const existingSessionIds: string[] = [];
						for (const sessionId of promptFromStorage.chatSessionIds || []) {
							if (await this.stateService.hasChatSession(sessionId)) {
								existingSessionIds.push(sessionId);
							}
						}
						if (existingSessionIds.length !== (promptFromStorage.chatSessionIds || []).length) {
							promptFromStorage.chatSessionIds = existingSessionIds;
							await this.storageService.savePrompt(promptFromStorage);
							if (currentPrompt.id === promptFromStorage.id) {
								Object.assign(currentPrompt, promptFromStorage);
								postMessage({ type: 'prompt', prompt: promptFromStorage, reason: 'sync' });
							}
							this._onDidSave.fire(promptFromStorage.id);
						}
						sessionIdToOpen = resolveBoundChatSessionToOpen(msg.sessionId, existingSessionIds);

						if (promptFromStorage.status !== 'in-progress') {
							promptFromStorage.status = 'in-progress';
							markPromptChatAutoCompleteAfter(promptFromStorage);
							await this.storageService.savePrompt(promptFromStorage, { historyReason: 'status-change' });
							if (currentPrompt.id === promptFromStorage.id) {
								Object.assign(currentPrompt, promptFromStorage);
								postMessage({ type: 'prompt', prompt: promptFromStorage, reason: 'sync' });
							}
							this._onDidSave.fire(promptFromStorage.id);
						}
					}
				}
				this.hooksOutput.appendLine(
					`[chat-open] prompt=${promptIdToOpen || '-'} requested=${String(msg.sessionId || '').trim() || '-'} resolved=${sessionIdToOpen || '-'} bound=${String(hadBoundSessionRequest)}`,
				);

				const openedBoundSession = sessionIdToOpen
					? await this.openBoundChatSession(sessionIdToOpen)
					: false;
				if (openedBoundSession) {
					postMessage({ type: 'chatOpened', promptId: promptIdToOpen || currentPrompt.id });
					break;
				}
				this.hooksOutput.appendLine(
					`[chat-open] open failed for prompt=${promptIdToOpen || '-'} resolved=${sessionIdToOpen || '-'} bound=${String(hadBoundSessionRequest)}`,
				);
				if (!openedBoundSession) {
					if (hadBoundSessionRequest) {
						postMessage({ type: 'error', message: 'Не удалось открыть привязанный чат. Возможно, он удалён или недоступен.' });
					} else {
						try {
							await vscode.commands.executeCommand('workbench.action.chat.openAgent');
							postMessage({ type: 'chatOpened', promptId: promptIdToOpen || currentPrompt.id });
						} catch {
							await vscode.commands.executeCommand('workbench.action.chat.open');
							postMessage({ type: 'chatOpened', promptId: promptIdToOpen || currentPrompt.id });
						}
					}
				}
				break;
			}

			case 'openChatPanel': {
				if (currentPrompt.chatTarget === 'opencode-cli') {
					this.openOpenCodeCliChat(currentPrompt, postMessage);
					break;
				}
				if (currentPrompt.chatTarget === 'claude') {
					try {
						await this.openBoundClaudeChat(currentPrompt, postMessage, currentPrompt);
					} catch (error) {
						postMessage({ type: 'error', message: error instanceof Error ? error.message : 'Claude Code недоступен.' });
					}
					break;
				}
				const chatTarget = this.normalizeChatTarget(currentPrompt.chatTarget);
				if (currentPrompt.id && currentPrompt.status !== 'in-progress') {
					const promptFromStorage = await this.storageService.getPrompt(currentPrompt.id);
					if (promptFromStorage && promptFromStorage.status !== 'in-progress') {
						promptFromStorage.status = 'in-progress';
						markPromptChatAutoCompleteAfter(promptFromStorage);
						await this.storageService.savePrompt(promptFromStorage, { historyReason: 'status-change' });
						Object.assign(currentPrompt, promptFromStorage);
						postMessage({ type: 'prompt', prompt: promptFromStorage, reason: 'sync' });
						this._onDidSave.fire(promptFromStorage.id);
					}
				}
				if (chatTarget !== 'copilot') {
					const openedExternal = await this.openExternalChatTarget(chatTarget);
					if (openedExternal) {
						postMessage({ type: 'chatOpened', promptId: currentPrompt.id });
					} else {
						postMessage({ type: 'error', message: chatTarget === 'kilo' ? 'Kilo Code не установлен или недоступен.' : 'OpenAI Codex не установлен или недоступен.' });
					}
					break;
				}
				try {
					await vscode.commands.executeCommand('workbench.action.chat.openAgent');
					postMessage({ type: 'chatOpened', promptId: currentPrompt.id });
				} catch {
					try {
						await vscode.commands.executeCommand('workbench.action.chat.open');
						postMessage({ type: 'chatOpened', promptId: currentPrompt.id });
					} catch {
						// ignore
					}
				}
				break;
			}

			case 'stopChat': {
				const targetPrompt = await this.storageService.getPrompt(msg.id || currentPrompt.id) || currentPrompt;
				if (targetPrompt.chatTarget === 'opencode-cli') {
					postMessage({ type: 'info', message: 'Остановите запрос в терминале OpenCode CLI. Статус промпта не останавливает выполнение.' });
					break;
				}
				if (targetPrompt.chatTarget === 'claude') {
					postMessage({ type: 'info', message: vscode.env.language.startsWith('ru')
						? 'Остановите запрос кнопкой Stop в Claude Code. Изменение статуса промпта не останавливает запрос.'
						: 'Stop the request inside Claude Code. Changing the prompt status does not stop the request.' });
					break;
				}
				const stopChatCommands = await this.getAvailableStopChatCommands();
				let sessionIdToStop = '';
				let hadBoundSessionRequest = false;
				const promptIdToStop = String(msg.id || currentPrompt.id || '').trim();

				if (promptIdToStop) {
					const promptFromStorage = await this.storageService.getPrompt(promptIdToStop);
					if (promptFromStorage) {
						hadBoundSessionRequest = (promptFromStorage.chatSessionIds || []).length > 0;
						const existingSessionIds: string[] = [];
						for (const sessionId of promptFromStorage.chatSessionIds || []) {
							if (await this.stateService.hasChatSession(sessionId)) {
								existingSessionIds.push(sessionId);
							}
						}

						if (existingSessionIds.length !== (promptFromStorage.chatSessionIds || []).length) {
							promptFromStorage.chatSessionIds = existingSessionIds;
							await this.storageService.savePrompt(promptFromStorage);
							this._onDidSave.fire(promptFromStorage.id);
						}

						sessionIdToStop = resolveBoundChatSessionToOpen('', existingSessionIds);
					}
				}

				this.hooksOutput.appendLine(
					`[chat-stop] prompt=${promptIdToStop || '-'} resolved=${sessionIdToStop || '-'} bound=${String(hadBoundSessionRequest)}`,
				);

				const stopped = sessionIdToStop
					? await this.stopBoundChatSession(sessionIdToStop, stopChatCommands)
					: await this.executeStopChatCommands(stopChatCommands);

				if (!stopped) {
					this.hooksOutput.appendLine(
						`[chat-stop] stop failed for prompt=${promptIdToStop || '-'} resolved=${sessionIdToStop || '-'} bound=${String(hadBoundSessionRequest)}`,
					);
				}
				break;
			}

			case 'checkBranchStatus': {
				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const status = await this.gitService.checkBranchStatus(paths, msg.projects, msg.branch);
				postMessage({ type: 'branchStatus', hasChanges: status.hasChanges, details: status.details });
				break;
			}

			case 'switchBranch': {
				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const allowedBranches = this.getAllowedBranchesSetting();
				// Check for uncommitted changes first
				const status = await this.gitService.checkBranchStatus(paths, msg.projects, msg.branch);
				if (status.hasChanges) {
					const answer = await vscode.window.showWarningMessage(
						'Есть несохранённые изменения. Переключить ветку?',
						{ modal: true, detail: status.details },
						'Переключить',
						'Отмена'
					);
					if (answer !== 'Переключить') {
						return;
					}
				}
				const result = await this.gitService.switchBranch(paths, msg.projects, msg.branch, allowedBranches);
				if (result.success) {
					postMessage({ type: 'info', message: `Ветка "${msg.branch}" активирована.` });
					const branches = await this.gitService.getBranches(paths, msg.projects);
					postMessage({ type: 'branches', branches });
				} else {
					postMessage({ type: 'error', message: `Ошибки: ${result.errors.join(', ')}` });
				}
				break;
			}

			case 'getBranches': {
				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const branches = await this.gitService.getBranches(paths, msg.projects);
				postMessage({ type: 'branches', branches });
				break;
			}

			case 'getPromptDashboardSnapshot': {
				const dashboardPrompt = this.resolveDashboardPromptRequest(currentPrompt, msg.prompt);
				const collapsedWidgets = this.getCollapsedPromptDashboardWidgets();
				this.syncPromptDashboardCollapsedState();
				const snapshot = this.promptDashboardService.getSnapshot(
					dashboardPrompt,
					(message) => postMessage(message as ExtensionToWebviewMessage),
					msg.requestId,
					msg.forceRefresh === true,
					{ collapsedWidgets },
				);
				postMessage({ type: 'promptDashboardSnapshot', snapshot, requestId: msg.requestId });
				break;
			}

			case 'refreshPromptDashboard': {
				const dashboardPrompt = msg.prompt || currentPrompt;
				const collapsedWidgets = this.getCollapsedPromptDashboardWidgets();
				this.syncPromptDashboardCollapsedState();
				this.logReportDebug('promptDashboard.refresh.received', {
					panelKey,
					requestId: msg.requestId || '',
					promptId: dashboardPrompt.id || currentPrompt.id || '',
					promptUuid: dashboardPrompt.promptUuid || currentPrompt.promptUuid || '',
					collapsedSections: this.getPromptDashboardCollapsedSections(),
					collapsedWidgets,
				});
				const snapshot = await this.promptDashboardService.refreshPromptSnapshot(
					dashboardPrompt,
					(message) => postMessage(message as ExtensionToWebviewMessage),
					msg.requestId,
					{ collapsedWidgets },
				);
				postMessage({ type: 'promptDashboardSnapshot', snapshot, requestId: msg.requestId });
				if (!collapsedWidgets.includes('aiAnalysis')) {
					this.logReportDebug('promptDashboard.refresh.analysis-dispatched', {
						panelKey,
						requestId: msg.requestId || '',
						promptId: dashboardPrompt.id || currentPrompt.id || '',
					});
					void this.promptDashboardService.analyzeParallelReview(
						dashboardPrompt,
						(message) => postMessage(message as ExtensionToWebviewMessage),
						msg.requestId,
					);
				}
				break;
			}

			case 'refreshPromptDashboardWidget': {
				const dashboardPrompt = msg.prompt || currentPrompt;
				this.syncPromptDashboardCollapsedState();
				this.logReportDebug('promptDashboard.refreshWidget.received', {
					panelKey,
					requestId: msg.requestId || '',
					widget: msg.widget,
					section: msg.section || '',
					promptId: dashboardPrompt.id || currentPrompt.id || '',
					promptUuid: dashboardPrompt.promptUuid || currentPrompt.promptUuid || '',
					collapsedSections: this.getPromptDashboardCollapsedSections(),
					collapsed: this.isPromptDashboardWidgetCollapsed(msg.widget),
				});
				if (this.isPromptDashboardWidgetCollapsed(msg.widget)) {
					this.logReportDebug('promptDashboard.refreshWidget.skipped-collapsed', {
						panelKey,
						requestId: msg.requestId || '',
						widget: msg.widget,
						collapsedSections: this.getPromptDashboardCollapsedSections(),
					});
					postMessage({
						type: 'promptDashboardRequestCompleted',
						requestId: msg.requestId || '',
						target: msg.widget,
					});
					break;
				}
				if (msg.widget === 'aiAnalysis') {
					this.logReportDebug('promptDashboard.refreshWidget.analysis-dispatched', {
						panelKey,
						requestId: msg.requestId || '',
						widget: msg.widget,
						promptId: dashboardPrompt.id || currentPrompt.id || '',
					});
					void this.promptDashboardService.analyzeParallelReview(
						dashboardPrompt,
						(message) => postMessage(message as ExtensionToWebviewMessage),
						msg.requestId,
					);
					break;
				}

				this.logReportDebug('promptDashboard.refreshWidget.dispatched', {
					panelKey,
					requestId: msg.requestId || '',
					widget: msg.widget,
					promptId: dashboardPrompt.id || currentPrompt.id || '',
				});
				await this.promptDashboardService.refreshWidgetSnapshot(
					dashboardPrompt,
					msg.widget,
					(message) => postMessage(message as ExtensionToWebviewMessage),
					msg.requestId,
					msg.section,
				);
				break;
			}

			case 'hydratePromptDashboardProjectsDetails': {
				const dashboardPrompt = msg.prompt || currentPrompt;
				if (this.isPromptDashboardWidgetCollapsed('projects')) {
					postMessage({
						type: 'promptDashboardRequestCompleted',
						requestId: msg.requestId || '',
						target: 'projects',
					});
					break;
				}
				await this.promptDashboardService.refreshProjectsWidget(
					dashboardPrompt,
					(message) => postMessage(message as ExtensionToWebviewMessage),
					msg.requestId,
					msg.reason === 'dirty-files' ? 'dirty-details' : 'details',
					msg.projects,
				);
				break;
			}

			case 'promptDashboardSwitchBranch': {
				const dashboardPrompt = msg.prompt || currentPrompt;
				const result = await this.promptDashboardService.switchProjectBranch(dashboardPrompt, msg.project, msg.branch);
				const refreshProjects = !this.isPromptDashboardWidgetCollapsed('projects');
				if (result.success) {
					postMessage({ type: 'info', message: `Ветка "${msg.branch}" активирована.`, requestId: msg.requestId, retainPromptDashboardBusy: refreshProjects });
				} else {
					postMessage({ type: 'error', message: `Ошибки: ${result.errors.join(', ')}`, requestId: msg.requestId, retainPromptDashboardBusy: refreshProjects });
				}
				// Узкий repaint сохраняет тяжёлые секции кеша до фонового обновления review.
				if (refreshProjects) {
					await this.promptDashboardService.refreshProjectsWidget(
						dashboardPrompt,
						(message) => postMessage(message as ExtensionToWebviewMessage),
						msg.requestId,
						'reactive-branches',
						[msg.project],
					);
				}
				if (!this.isPromptDashboardWidgetCollapsed('aiAnalysis')) {
					void this.promptDashboardService.analyzeParallelReview(
						dashboardPrompt,
						(message) => postMessage(message as ExtensionToWebviewMessage),
						msg.requestId,
						{ projectNames: [msg.project], skipProjectsRefresh: true },
					);
				}
				break;
			}

			case 'promptDashboardPullProject': {
				const dashboardPrompt = msg.prompt || currentPrompt;
				const result = await this.promptDashboardService.pullProject(dashboardPrompt, msg.project);
				const refreshProjects = !this.isPromptDashboardWidgetCollapsed('projects');
				if (result.success) {
					postMessage({ type: 'info', message: `Изменения для "${msg.project}" получены.`, requestId: msg.requestId, retainPromptDashboardBusy: refreshProjects });
				} else {
					postMessage({ type: 'error', message: `Ошибки: ${result.errors.join(', ')}`, requestId: msg.requestId, retainPromptDashboardBusy: refreshProjects });
				}
				if (refreshProjects) {
					await this.promptDashboardService.refreshProjectsWidget(
						dashboardPrompt,
						(message) => postMessage(message as ExtensionToWebviewMessage),
						msg.requestId,
						'reactive-branches',
						[msg.project],
					);
				}
				if (!this.isPromptDashboardWidgetCollapsed('aiAnalysis')) {
					void this.promptDashboardService.analyzeParallelReview(
						dashboardPrompt,
						(message) => postMessage(message as ExtensionToWebviewMessage),
						msg.requestId,
						{ projectNames: [msg.project], skipProjectsRefresh: true },
					);
				}
				break;
			}

			case 'promptDashboardSwitchBranches': {
				const dashboardPrompt = msg.prompt || currentPrompt;
				const result = await this.promptDashboardService.switchProjectBranches(dashboardPrompt, msg.branchesByProject);
				const refreshProjects = !this.isPromptDashboardWidgetCollapsed('projects');
				if (result.success) {
					postMessage({ type: 'info', message: 'Ветки проектов активированы.', requestId: msg.requestId, retainPromptDashboardBusy: refreshProjects });
				} else {
					postMessage({ type: 'error', message: `Ошибки: ${result.errors.join(', ')}`, requestId: msg.requestId, retainPromptDashboardBusy: refreshProjects });
				}
				// Узкий repaint сохраняет тяжёлые секции кеша до фонового обновления review.
				if (refreshProjects) {
					await this.promptDashboardService.refreshProjectsWidget(
						dashboardPrompt,
						(message) => postMessage(message as ExtensionToWebviewMessage),
						msg.requestId,
						'reactive-branches',
						Object.keys(msg.branchesByProject || {}),
					);
				}
				if (!this.isPromptDashboardWidgetCollapsed('aiAnalysis')) {
					void this.promptDashboardService.analyzeParallelReview(
						dashboardPrompt,
						(message) => postMessage(message as ExtensionToWebviewMessage),
						msg.requestId,
						{ projectNames: Object.keys(msg.branchesByProject || {}), skipProjectsRefresh: true },
					);
				}
				break;
			}

			case 'promptDashboardDockerAction': {
				const dashboardPrompt = msg.prompt || currentPrompt;
				try {
					const container = await this.dockerContainersService.getWorkspaceContainer(msg.containerId);
					if (!container) {
						postMessage({ type: 'error', message: 'Контейнер не относится к compose-файлам текущей рабочей области.', requestId: msg.requestId });
						break;
					}
					if (msg.action === 'remove' && container.status !== 'stopped') {
						postMessage({ type: 'error', message: 'Можно удалить только остановленный контейнер.', requestId: msg.requestId });
						break;
					}
					if (msg.action === 'start' && isDockerActiveLifecycleStatus(container.status)) {
						postMessage({ type: 'error', message: 'Контейнер уже запущен.', requestId: msg.requestId });
						break;
					}
					if (msg.action === 'remove' && this.dockerContainersService.shouldConfirmRemove()) {
						const answer = await vscode.window.showWarningMessage(
							`Удалить контейнер "${container.name}"?`,
							{ modal: true, detail: 'Будет удалён только остановленный контейнер Docker. Данные в volumes не удаляются.' },
							'Удалить',
							'Отмена',
						);
						if (answer !== 'Удалить') {
							break;
						}
					}
					await this.dockerContainersService.runContainerAction(container.id, msg.action);
					const actionText = msg.action === 'start' ? 'запущен' : msg.action === 'restart' ? 'перезапущен' : msg.action === 'stop' ? 'остановлен' : 'удалён';
					postMessage({
						type: 'info',
						message: `Контейнер "${container.name}" ${actionText}.`,
						requestId: msg.requestId,
						retainPromptDashboardBusy: true,
					});
					if (!this.isPromptDashboardWidgetCollapsed('docker')) {
						await this.promptDashboardService.refreshWidgetSnapshot(
							dashboardPrompt,
							'docker',
							(message) => postMessage(message as ExtensionToWebviewMessage),
							msg.requestId,
							'dockerContainers',
						);
					}
				} catch (error) {
					postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error), requestId: msg.requestId });
				}
				break;
			}

			case 'promptDashboardQuickCommandPreview': {
				if (typeof msg.requestId !== 'string' || !msg.requestId) break;
				let result: QuickCommandTemplateResult;
				try {
					result = this.resolveDashboardQuickCommandText(msg, currentPrompt);
				} catch {
					result = { error: 'Не удалось получить значения переменных для предпросмотра.' };
				}
				await postMessage({ type: 'promptDashboardQuickCommandPreviewResult', requestId: msg.requestId, result });
				break;
			}

			case 'promptDashboardQuickCommandPrepare': {
				if (typeof msg.requestId !== 'string' || !msg.requestId) break;
				await postMessage({ type: 'promptDashboardQuickCommandReady', requestId: msg.requestId, hostTime: performance.now() });
				break;
			}

			case 'promptDashboardQuickCommandInsert': {
				// Срок привязан к часам этого хоста, даже если рабочая область открыта через Tunnel.
				const remainingMs = msg.hostDeadline - performance.now();
				if (!Number.isFinite(msg.hostDeadline) || remainingMs < 1 || remainingMs > DASHBOARD_QUICK_COMMAND_REPLY_TIMEOUT_MS) {
					await postMessage({ type: 'promptDashboardQuickCommandFinished', requestId: msg.requestId, expired: true });
					break;
				}
				const canStart = !this.dashboardQuickCommandInProgress;
				try {
					if (!isDashboardQuickCommandTarget(msg.target)) {
						void vscode.window.showErrorMessage('Некорректная быстрая команда или целевой агент.');
					} else if (canStart) {
						this.dashboardQuickCommandInProgress = true;
						const text = this.getDashboardQuickCommandText(msg, currentPrompt);
						if (text === undefined) break;
						await this.runDashboardQuickCommand(msg.target, currentPrompt.promptUuid, text,
								Math.min(remainingMs, DASHBOARD_QUICK_COMMAND_TIMEOUT_MS), panel);
					} else {
						void vscode.window.showErrorMessage('Дождитесь завершения предыдущего действия с командой.');
					}
				} catch {
					void vscode.window.showErrorMessage('Не удалось вставить команду в поле чата.');
				} finally {
					if (canStart) this.dashboardQuickCommandInProgress = false;
					await postMessage({ type: 'promptDashboardQuickCommandFinished', requestId: msg.requestId });
				}
				break;
			}

			case 'promptDashboardQuickCommandCopy': {
				if (this.dashboardQuickCommandInProgress) {
					void vscode.window.showErrorMessage('Дождитесь завершения предыдущего действия с командой.');
					break;
				}
				this.dashboardQuickCommandInProgress = true;
				try {
					const text = this.getDashboardQuickCommandText(msg, currentPrompt);
					if (text === undefined) break;
					if (await this.writeClipboardTextWithTimeout(text, CHAT_CLIPBOARD_TIMEOUT_MS)) {
						void vscode.window.showInformationMessage('Команда скопирована.');
					} else {
						void vscode.window.showErrorMessage('Не удалось скопировать команду.');
					}
				} catch {
					void vscode.window.showErrorMessage('Не удалось скопировать команду.');
				} finally {
					this.dashboardQuickCommandInProgress = false;
				}
				break;
			}

			case 'bashScriptsRequest':
				await this.bashScriptsController?.handleMessage(msg, postMessage);
				break;
			case 'quickNotesRequestState':
			case 'quickNotesApply':
			case 'quickNotesAttach':
			case 'quickNotesUploadChunk':
			case 'quickNotesCancelUpload':
			case 'quickNotesDiscardDraft':
			case 'quickNotesRemoveDraftFile':
			case 'quickNotesOpenFile':
			case 'quickNotesOpenStorageFile':
			case 'quickNotesCreatePrompt':
			case 'quickNotesOpenPrompt':
			case 'quickNotesSuggestItem':
			case 'quickNotesOpenBoard':
			case 'quickNotesRequestPreferences':
			case 'quickNotesSavePreferences':
			case 'quickNotesSetDescriptionHeight':
				await this.quickNotesController?.handleMessage(msg, { webview: panel.webview, post: postMessage });
				break;

			case 'promptDashboardOpenTodoMarker': {
				try {
					await this.openPromptDashboardTodoMarker(msg.project, msg.filePath, msg.line, msg.column);
				} catch (error) {
					postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error), requestId: msg.requestId });
				}
				break;
			}

			case 'promptDashboardDockerWorkspaceAction': {
				const dashboardPrompt = msg.prompt || currentPrompt;
				try {
					const result = await this.dockerContainersService.runWorkspaceAction(msg.action);
					const failedNames = result.failedContainers.map(container => container.name).filter(Boolean);
					if (msg.action === 'startPrevious') {
						if (result.rememberedCount === 0) {
							postMessage({ type: 'info', message: 'Нет сохранённых предыдущих контейнеров для запуска.', requestId: msg.requestId });
							break;
						}
						if (result.requestedCount === 0 && result.failedContainers.length === 0) {
							postMessage({ type: 'info', message: 'Сохранённые предыдущие контейнеры уже запущены или недоступны.', requestId: msg.requestId });
							break;
						}
						postMessage({
							type: result.failedContainers.length > 0 ? 'error' : 'info',
							message: result.failedContainers.length > 0
								? `Запуск предыдущих контейнеров завершился с ошибками: ${failedNames.join(', ')}.`
								: `Запущены предыдущие контейнеры: ${result.completedCount}.`,
							requestId: msg.requestId,
							retainPromptDashboardBusy: true,
						});
					} else if (msg.action === 'restartAll') {
						if (result.requestedCount === 0) {
							postMessage({ type: 'info', message: 'В рабочей области нет запущенных контейнеров для перезапуска.', requestId: msg.requestId });
							break;
						}
						postMessage({
							type: result.failedContainers.length > 0 ? 'error' : 'info',
							message: result.failedContainers.length > 0
								? `Перезапуск контейнеров рабочей области завершился с ошибками: ${failedNames.join(', ')}.`
								: `Перезапущены все запущенные контейнеры рабочей области: ${result.completedCount}.`,
							requestId: msg.requestId,
							retainPromptDashboardBusy: true,
						});
					} else {
						if (result.requestedCount === 0) {
							postMessage({ type: 'info', message: 'В рабочей области нет запущенных контейнеров для остановки.', requestId: msg.requestId });
							break;
						}
						postMessage({
							type: result.failedContainers.length > 0 ? 'error' : 'info',
							message: result.failedContainers.length > 0
								? `Остановка контейнеров рабочей области завершилась с ошибками: ${failedNames.join(', ')}.`
								: `Остановлены все запущенные контейнеры рабочей области: ${result.completedCount}. Список сохранён для повторного запуска.`,
							requestId: msg.requestId,
							retainPromptDashboardBusy: true,
						});
					}
					if ((result.completedCount > 0 || result.failedContainers.length > 0) && !this.isPromptDashboardWidgetCollapsed('docker')) {
						await this.promptDashboardService.refreshWidgetSnapshot(
							dashboardPrompt,
							'docker',
							(message) => postMessage(message as ExtensionToWebviewMessage),
							msg.requestId,
							'dockerContainers',
						);
					}
				} catch (error) {
					postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error), requestId: msg.requestId });
				}
				break;
			}

			case 'promptDashboardDockerComposeAction': {
				const dashboardPrompt = msg.prompt || currentPrompt;
				let shouldRefreshDockerWidget = false;
				try {
					const target = await this.dockerContainersService.getWorkspaceComposeFile(msg.projectPath, msg.composeFilePath);
					if (!target) {
						throw new Error('Compose-файл не найден среди compose-файлов текущей рабочей области.');
					}
					const composeFileName = path.basename(target.composeFile.filePath);
					await this.dockerContainersService.runComposeFileAction(target.project, target.composeFile, msg.action);
					shouldRefreshDockerWidget = true;
					postMessage({
						type: 'info',
						message: `Команда docker compose ${msg.action} выполнена для "${composeFileName}".`,
						requestId: msg.requestId,
						retainPromptDashboardBusy: true,
					});
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					this.dockerContainersService.setComposeActionError({
						projectPath: msg.projectPath,
						composeFilePath: msg.composeFilePath,
						action: msg.action,
						message,
					});
					shouldRefreshDockerWidget = true;
					postMessage({ type: 'error', message, requestId: msg.requestId, retainPromptDashboardBusy: true });
				}
				if (shouldRefreshDockerWidget && !this.isPromptDashboardWidgetCollapsed('docker')) {
					await this.promptDashboardService.refreshWidgetSnapshot(
						dashboardPrompt,
						'docker',
						(message) => postMessage(message as ExtensionToWebviewMessage),
						msg.requestId,
						'dockerContainers',
					);
				}
				break;
			}

			case 'promptDashboardOpenDockerComposeFile': {
				try {
					const target = await this.dockerContainersService.getWorkspaceComposeFile(msg.projectPath, msg.composeFilePath);
					if (!target) {
						postMessage({ type: 'error', message: 'Compose-файл не найден среди compose-файлов текущей рабочей области.', requestId: msg.requestId });
						break;
					}
					const document = await vscode.workspace.openTextDocument(vscode.Uri.file(target.composeFile.filePath));
					await vscode.window.showTextDocument(document, { preview: false });
				} catch (error) {
					postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error), requestId: msg.requestId });
				}
				break;
			}

			case 'promptDashboardOpenDockerLogs': {
				try {
					const container = await this.dockerContainersService.getWorkspaceContainer(msg.containerId);
					if (!container) {
						postMessage({ type: 'error', message: 'Контейнер не относится к compose-файлам текущей рабочей области.', requestId: msg.requestId });
						break;
					}
					const terminal = vscode.window.createTerminal({
						name: `Docker logs: ${container.service || container.name}`,
						cwd: container.composeWorkingDir || undefined,
					});
					terminal.show();
					terminal.sendText(this.dockerContainersService.buildContainerLogsTerminalCommand(container.id));
				} catch (error) {
					postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error), requestId: msg.requestId });
				}
				break;
			}

			case 'promptDashboardOpenDockerTerminal': {
				try {
					const container = await this.dockerContainersService.getWorkspaceContainer(msg.containerId);
					if (!container) {
						postMessage({ type: 'error', message: 'Контейнер не относится к compose-файлам текущей рабочей области.', requestId: msg.requestId });
						break;
					}
					if (container.status !== 'running') {
						postMessage({ type: 'error', message: 'Терминал можно открыть только в запущенном контейнере.', requestId: msg.requestId });
						break;
					}
					const terminal = vscode.window.createTerminal({
						name: `Docker: ${container.service || container.name}`,
						cwd: container.composeWorkingDir || undefined,
					});
					terminal.show();
					terminal.sendText(this.dockerContainersService.buildContainerTerminalCommand(container.id));
				} catch (error) {
					postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error), requestId: msg.requestId });
				}
				break;
			}

			case 'promptDashboardOpenFilePatch': {
				try {
					await this.openPromptDashboardFilePatch({
						project: msg.project,
						filePath: msg.filePath,
						previousPath: msg.previousPath,
						mode: msg.mode,
						ref: msg.ref,
						baseRef: msg.baseRef,
					});
				} catch (error) {
					postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
				}
				break;
			}

			case 'analyzePromptDashboardReview': {
				const dashboardPrompt = msg.prompt || currentPrompt;
				if (this.isPromptDashboardWidgetCollapsed('aiAnalysis')) {
					break;
				}
				void this.promptDashboardService.analyzeParallelReview(
					dashboardPrompt,
					(message) => postMessage(message as ExtensionToWebviewMessage),
					msg.requestId,
				);
				break;
			}

			case 'openGitOverlay': {
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				await this.setGitOverlaySessionVisibility(
					panelKey,
					postMessage,
					currentPrompt,
					promptBranch,
					msg.projects,
					true,
				);
				await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, msg.projects, {
					metricSource: 'open',
					detailLevel: 'summary',
					skipOtherProjects: true,
				});
				this.scheduleGitOverlayOpenHydration(
					postMessage,
					currentPrompt,
					promptBranch,
					msg.projects,
				);
				break;
			}

			case 'gitOverlayVisibility': {
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				await this.setGitOverlaySessionVisibility(
					panelKey,
					postMessage,
					currentPrompt,
					promptBranch,
					msg.projects,
					msg.open,
				);
				break;
			}

			case 'refreshGitOverlay': {
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				const projects = this.resolveGitOverlayProjects(msg.projects, currentPrompt);
				await this.setGitOverlaySessionVisibility(
					panelKey,
					postMessage,
					currentPrompt,
					promptBranch,
					projects,
					true,
				);
				await this.runGitOverlayRefresh(
					panelKey,
					postMessage,
					currentPrompt,
					promptBranch,
					projects,
					msg.mode || 'local',
					false,
				);
				break;
			}

			case 'gitOverlayHydrateProjectDetails': {
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				void this.postGitOverlayProjectSnapshot(
					postMessage,
					currentPrompt,
					promptBranch,
					msg.projects,
					msg.project,
					msg.snapshotGeneratedAt,
				);
				break;
			}

			case 'gitOverlaySwitchBranch': {
				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const projects = this.resolveGitOverlayProjects(msg.projects, currentPrompt);
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				const trackedBranchSelections = this.resolveGitOverlayTrackedBranchSelections(
					projects,
					msg.trackedBranchesByProject,
					msg.branch || '',
				);
				const singleTrackedBranch = this.resolveGitOverlaySingleTrackedBranch(trackedBranchSelections);
				const branchLabel = singleTrackedBranch || (msg.branch || '').trim();
				this.logReportDebug('gitOverlay.switchBranch.received', {
					promptId: currentPrompt.id,
					branch: branchLabel || null,
					branchSelections: trackedBranchSelections,
					promptBranch,
					projects,
				});
				if (!branchLabel && Object.keys(trackedBranchSelections).length === 0) {
					postMessage({ type: 'error', message: 'Не выбрана tracked-ветка.' });
					await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
					break;
				}
				try {
					const status = await this.gitService.checkBranchStatus(paths, projects, branchLabel);
					this.logReportDebug('gitOverlay.switchBranch.status', {
						branch: branchLabel || null,
						hasChanges: status.hasChanges,
						details: this.reportDebugPreview(status.details, 600),
					});
					if (status.hasChanges) {
						const answer = await vscode.window.showWarningMessage(
							'Есть незакоммиченные изменения. Переключить ветку?',
							{ modal: true, detail: status.details },
							'Переключить',
							'Отмена',
						);
						this.logReportDebug('gitOverlay.switchBranch.confirmation', {
							branch: branchLabel || null,
							answer: answer || null,
						});
						if (answer !== 'Переключить') {
							this.logReportDebug('gitOverlay.switchBranch.cancelled', {
								branch: branchLabel || null,
								projects,
							});
							await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
							this.logReportDebug('gitOverlay.switchBranch.cancelled.snapshotPosted', {
								branch: branchLabel || null,
							});
							break;
						}
					}

					this.logReportDebug('gitOverlay.switchBranch.git.start', {
						branch: branchLabel || null,
						branchSelections: trackedBranchSelections,
						projects,
					});
					const result = Object.keys(trackedBranchSelections).length > 0
						? await this.gitService.switchBranchesByProject(
							paths,
							projects,
							msg.branch || '',
							trackedBranchSelections,
							this.getAllowedBranchesSetting(),
						)
						: await this.gitService.switchBranch(paths, projects, branchLabel, this.getAllowedBranchesSetting());
					this.logReportDebug('gitOverlay.switchBranch.git.result', {
						branch: branchLabel || null,
						success: result.success,
						errors: result.errors,
					});
					postMessage({
						type: result.errors.length > 0 ? 'error' : 'info',
						message: this.describeGitMultiProjectResult(
							result,
							branchLabel
								? `Ветка "${branchLabel}" активирована`
								: 'Выбранные tracked-ветки активированы',
						),
					});
					this.logReportDebug('gitOverlay.switchBranch.snapshot.start', {
						branch: branchLabel || null,
					});
					await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
					this.logReportDebug('gitOverlay.switchBranch.snapshot.done', {
						branch: branchLabel || null,
					});
				} catch (error) {
					const message = error instanceof Error ? (error.stack || error.message) : String(error);
					this.logReportDebug('gitOverlay.switchBranch.exception', {
						branch: branchLabel || null,
						message: this.reportDebugPreview(message, 1000),
					});
					postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
					try {
						await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
						this.logReportDebug('gitOverlay.switchBranch.exception.snapshotPosted', {
							branch: branchLabel || null,
						});
					} catch (snapshotError) {
						this.logReportDebug('gitOverlay.switchBranch.exception.snapshotFailed', {
							branch: branchLabel || null,
							message: this.reportDebugPreview(snapshotError instanceof Error ? (snapshotError.stack || snapshotError.message) : String(snapshotError), 1000),
						});
					}
				}
				break;
			}

			case 'gitOverlayEnsurePromptBranch': {
				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const projects = this.resolveGitOverlayProjects(msg.projects, currentPrompt);
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				const trackedBranchSelections = this.resolveGitOverlayTrackedBranchSelections(
					projects,
					msg.trackedBranchesByProject,
					msg.trackedBranch || '',
				);
				const singleTrackedBranch = this.resolveGitOverlaySingleTrackedBranch(trackedBranchSelections);
				if (!promptBranch) {
					postMessage({ type: 'error', message: 'Сначала укажите ветку промпта.' });
					break;
				}
				if (Object.keys(trackedBranchSelections).length === 0) {
					postMessage({ type: 'error', message: 'Не выбрана tracked-ветка.' });
					await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
					break;
				}

				const result = await this.gitService.ensurePromptBranchFromTracked(
					paths,
					projects,
					promptBranch,
					msg.trackedBranch || '',
					trackedBranchSelections,
				);
				postMessage({
					type: result.errors.length > 0 ? 'error' : 'info',
					message: this.describeGitMultiProjectResult(
						result,
						singleTrackedBranch
							? `Ветка промпта "${promptBranch}" готова от "${singleTrackedBranch}"`
							: `Ветка промпта "${promptBranch}" готова для выбранных tracked-веток`,
					),
				});
				await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
				break;
			}

			case 'gitOverlayApplyBranchTargets': {
				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const projects = this.resolveGitOverlayProjects(msg.projects, currentPrompt);
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				const sourceBranchesByProject = this.resolveGitOverlayTrackedBranchSelections(
					projects,
					msg.sourceBranchesByProject,
					'',
				);
				const targetBranchesByProject = this.normalizeGitOverlayTrackedBranchesByProject(msg.targetBranchesByProject);

				if (Object.keys(targetBranchesByProject).length === 0) {
					postMessage({ type: 'error', message: 'Не выбраны ожидаемые ветки для переключения.' });
					await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
					break;
				}

				const result = await this.gitService.applyBranchTargetsByProject(
					paths,
					projects,
					promptBranch,
					sourceBranchesByProject,
					targetBranchesByProject,
					this.getAllowedBranchesSetting(),
				);

				postMessage({
					type: result.errors.length > 0 ? 'error' : 'info',
					message: this.describeGitMultiProjectResult(result, 'Выбранные ветки применены'),
				});
				await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
				break;
			}

			case 'gitOverlayMergePromptBranch': {
				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const projects = this.resolveGitOverlayProjects(msg.projects, currentPrompt);
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				const trackedBranchSelections = this.resolveGitOverlayTrackedBranchSelections(
					projects,
					msg.trackedBranchesByProject,
					msg.trackedBranch || '',
				);
				const singleTrackedBranch = this.resolveGitOverlaySingleTrackedBranch(trackedBranchSelections);
				if (!promptBranch) {
					postMessage({ type: 'error', message: 'Сначала укажите ветку промпта.' });
					break;
				}
				if (Object.keys(trackedBranchSelections).length === 0) {
					postMessage({ type: 'error', message: 'Не выбрана tracked-ветка для merge.' });
					await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
					break;
				}

				const answer = await vscode.window.showWarningMessage(
					singleTrackedBranch
						? `Выполнить merge ветки "${promptBranch}" в "${singleTrackedBranch}"?`
						: `Выполнить merge ветки "${promptBranch}" в выбранные tracked-ветки по проектам?`,
					{
						modal: true,
						detail: this.describeGitOverlayTrackedBranchSelections(trackedBranchSelections) || undefined,
					},
					'Merge',
					'Отмена',
				);
				if (answer !== 'Merge') {
					await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
					break;
				}

				const result = await this.gitService.mergePromptBranchIntoTracked(
					paths,
					projects,
					promptBranch,
					msg.trackedBranch || '',
					trackedBranchSelections,
					msg.stayOnTrackedBranch !== false,
				);
				if (result.conflicts.length > 0) {
					const conflictDetails = result.conflicts
						.map(item => `${item.project}: ${item.files.join(', ')}`)
						.join('\n');
					postMessage({
						type: 'error',
						message: `Merge завершился с конфликтами. ${conflictDetails}`,
					});
				} else {
					postMessage({
						type: result.errors.length > 0 ? 'error' : 'info',
						message: this.describeGitMultiProjectResult(
							result,
							singleTrackedBranch
								? `Merge ветки "${promptBranch}" в "${singleTrackedBranch}" выполнен`
								: `Merge ветки "${promptBranch}" в выбранные tracked-ветки выполнен`,
						),
					});
				}
				await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
				if (result.errors.length === 0) {
					postMessage({ type: 'gitOverlayActionCompleted', action: 'merge' });
				}
				break;
			}

			case 'gitOverlayDeleteBranch': {
				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const projects = this.resolveGitOverlayProjects(msg.projects, currentPrompt);
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				const answer = await vscode.window.showWarningMessage(
					`Удалить локальную ветку "${msg.branch}"?`,
					{ modal: true },
					'Удалить',
					'Отмена',
				);
				if (answer !== 'Удалить') {
					await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
					break;
				}

				const result = await this.gitService.deleteLocalBranch(paths, projects, msg.branch, promptBranch, this.getTrackedBranchesSetting());
				postMessage({
					type: result.errors.length > 0 ? 'error' : 'info',
					message: this.describeGitMultiProjectResult(result, `Ветка "${msg.branch}" удалена`),
				});
				await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
				break;
			}

			case 'gitOverlayPush': {
				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const projects = this.resolveGitOverlayProjects(msg.projects, currentPrompt);
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				const result = await this.gitService.pushBranch(paths, projects, msg.branch);
				postMessage({
					type: result.errors.length > 0 ? 'error' : 'info',
					message: this.describeGitMultiProjectResult(result, `Push ветки ${msg.branch || 'текущей'} выполнен`),
				});
				// Webview держит индикатор push до snapshot, пришедшего после gitOverlayActionCompleted.
				// Push меняет только refs/remotes, которые watcher игнорирует, поэтому другого snapshot не будет.
				if (result.errors.length === 0) {
					postMessage({ type: 'gitOverlayActionCompleted', action: 'push' });
				}
				await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
				break;
			}

			case 'gitOverlayStageAll': {
				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const projects = this.resolveGitOverlayProjects(msg.projects, currentPrompt);
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				const result = await this.gitService.stageAll(paths, projects, msg.trackedOnly === true, msg.project);
				if (result.changedProjects.length > 0 || result.skippedProjects.length > 0 || result.errors.length > 0) {
					postMessage({
						type: result.errors.length > 0 ? 'error' : 'info',
						message: this.describeGitMultiProjectResult(result, msg.trackedOnly === true ? 'Отслеживаемые изменения staged' : 'Изменения staged'),
					});
				}
				await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
				break;
			}

			case 'gitOverlayUnstageAll': {
				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const projects = this.resolveGitOverlayProjects(msg.projects, currentPrompt);
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				const result = await this.gitService.unstageAll(paths, projects, msg.project);
				if (result.changedProjects.length > 0 || result.skippedProjects.length > 0 || result.errors.length > 0) {
					postMessage({
						type: result.errors.length > 0 ? 'error' : 'info',
						message: this.describeGitMultiProjectResult(result, 'Staged изменения сняты'),
					});
				}
				await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
				break;
			}

			case 'gitOverlayStageFile': {
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				const result = await this.gitService.stageFile(this.workspaceService.getWorkspaceFolderPaths(), msg.project, msg.filePath);
				if (result.errors.length > 0) {
					postMessage({ type: 'error', message: this.describeGitMultiProjectResult(result, `Не удалось добавить ${msg.filePath} в staged`) });
				}
				await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, msg.projects);
				break;
			}

			case 'gitOverlayUnstageFile': {
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				const result = await this.gitService.unstageFile(this.workspaceService.getWorkspaceFolderPaths(), msg.project, msg.filePath);
				if (result.errors.length > 0) {
					postMessage({ type: 'error', message: this.describeGitMultiProjectResult(result, `Не удалось снять ${msg.filePath} со staged`) });
				}
				await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, msg.projects);
				break;
			}

			case 'gitOverlayDiscardFile': {
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				const result = await this.gitService.discardFile(
					this.workspaceService.getWorkspaceFolderPaths(),
					msg.project,
					msg.filePath,
					msg.group,
					msg.previousPath,
				);
				if (result.errors.length > 0) {
					postMessage({ type: 'error', message: this.describeGitMultiProjectResult(result, `Не удалось отменить изменения в ${msg.filePath}`) });
				}
				await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, msg.projects);
				break;
			}

			case 'gitOverlayDiscardProjectChanges': {
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
				const result = await this.gitService.discardProjectChanges(
					this.workspaceService.getWorkspaceFolderPaths(),
					msg.project,
					msg.changes,
				);
				if (result.errors.length > 0) {
					postMessage({ type: 'error', message: this.describeGitMultiProjectResult(result, `Не удалось отменить изменения в проекте ${msg.project}`) });
				}
				await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, msg.projects);
				break;
			}

			case 'gitOverlayLoadFileHistory': {
				const history = await this.gitService.getFileHistoryPayload(this.workspaceService.getWorkspaceFolderPaths(), msg.project, msg.filePath);
				postMessage({ type: 'gitOverlayFileHistory', history });
				break;
			}

			case 'gitOverlayOpenFile': {
				try {
					await this.openGitOverlayFile(msg.project, msg.filePath, false);
				} catch (error) {
					postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
				}
				break;
			}

			case 'gitOverlayOpenDiff': {
				try {
					await this.openGitOverlayDiff(msg.project, msg.filePath, msg.change);
				} catch (error) {
					postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
				}
				break;
			}

			case 'gitOverlayOpenMergeEditor': {
				try {
					await this.openGitOverlayFile(msg.project, msg.filePath, true);
				} catch (error) {
					postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
				}
				break;
			}

			case 'gitOverlayOpenReviewRequest': {
				try {
					await this.openGitOverlayReviewRequest(msg.url);
				} catch (error) {
					postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
				}
				break;
			}

			case 'gitOverlaySetupReviewCli': {
				this.logReportDebug('gitOverlay.reviewCliSetup.received', {
					promptId: currentPrompt.id,
					panelKey,
					project: msg.request.project,
					cliCommand: msg.request.cliCommand,
					host: msg.request.host,
					action: msg.request.action,
				});
				try {
					const message = await this.setupGitOverlayReviewCli({
						...msg.request,
						panelKey,
					});
					this.logReportDebug('gitOverlay.reviewCliSetup.accepted', {
						promptId: currentPrompt.id,
						panelKey,
						project: msg.request.project,
						host: msg.request.host,
					});
					postMessage({ type: 'info', message });
				} catch (error) {
					this.logReportDebug('gitOverlay.reviewCliSetup.error', {
						promptId: currentPrompt.id,
						panelKey,
						project: msg.request.project,
						host: msg.request.host,
						message: this.reportDebugPreview(error instanceof Error ? (error.stack || error.message) : String(error), 1000),
					});
					postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
				}
				break;
			}

			case 'gitOverlayAssignReviewProvider': {
				try {
					await this.assignGitOverlayReviewProvider(msg.host, msg.provider);
					const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch, currentPrompt);
					const projects = this.resolveGitOverlayProjects(msg.projects, currentPrompt);
					await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects);
				} catch (error) {
					postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
				}
				break;
			}

			case 'gitOverlayGenerateCommitMessage': {
				const requestId = (msg.requestId || '').trim();
				// Замеры включают всю команду Copilot, а не только запрос модели; содержимое не журналируется.
				const generationStartedAt = Date.now();
				const measure = async <T>(stage: string, action: () => Promise<T>, project?: string): Promise<T> => {
					const startedAt = Date.now();
					let outcome = 'failed';
					try {
						const result = await action();
						outcome = typeof result === 'string' && !result.trim() ? 'empty' : 'completed';
						return result;
					} finally {
						this.logReportDebug('gitOverlay.commitMessage.timing', {
							requestId, project, stage, outcome, durationMs: Date.now() - startedAt,
							elapsedMs: Date.now() - generationStartedAt,
						});
					}
				};
				if (this.isStalePromptMessage(currentPrompt, msg.prompt, msg.prompt?.id)) {
					this.logReportDebug('gitOverlay.commitMessage.stale', {
						requestId,
						currentPromptId: currentPrompt.id,
						incomingPromptId: msg.prompt?.id || '',
					});
					await postMessage({
						type: 'gitOverlayCommitMessagesGenerated',
						messages: [],
						requestId: requestId || undefined,
					});
					break;
				}

				try {
					const promptSnapshot = msg.prompt;
					// Фиксируем правило до await: поздний результат не должен использовать другую задачу или настройку.
					const taskNumber = promptSnapshot.taskNumber;
					const trackedBranches = this.getTrackedBranchesSetting();
					const paths = this.workspaceService.getWorkspaceFolderPaths();
					const projects = this.resolveGitOverlayProjects(promptSnapshot.projects || [], currentPrompt);
					const generationProjects = Array.isArray(msg.projects) && msg.projects.length > 0
						? msg.projects.map(project => (project || '').trim()).filter(Boolean)
						: msg.project ? [msg.project] : projects;
					const promptBranch = this.resolveGitOverlayPromptBranch(promptSnapshot.branch, currentPrompt);
					if (msg.includeAllChanges === true) {
						const stagedAll = await measure('stageAll', () => this.gitService.stageAll(paths, generationProjects, false));
						if (stagedAll.errors.length > 0) {
							postMessage({
								type: 'error',
								message: this.describeGitMultiProjectResult(stagedAll, 'Не удалось подготовить все изменения к генерации commit message'),
								requestId: requestId || undefined,
							});
							await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects, { requestId });
							break;
						}
					}
					const stagedProjects = await measure('stagedCheck', () => (
						this.gitService.getStagedCommitProjects(paths, generationProjects)
					));
					if (stagedProjects.length === 0) {
						postMessage({ type: 'error', message: 'Нет staged-изменений для генерации commit message.', requestId: requestId || undefined });
						await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects, { requestId });
						break;
					}

					// Все проекты стартуют вместе; GitService сериализует SCM только внутри одного репозитория.
					// allSettled сохраняет порядок и успех соседей при ошибке; проверки — editorPanelManager.test.ts.
					const generationResults = await Promise.allSettled(stagedProjects.map(async projectData => {
						// Источник результата определяет, требуется ли очищать SCM после доставки.
						let generatedMessage = '';
						let generatedViaScm = false;
						try {
							generatedMessage = await measure('kilo', () => (
								this.gitService.generateCommitMessageViaKilo(projectData.projectPath)
							), projectData.project);
							generatedViaScm = Boolean(generatedMessage.trim());
						} catch (error) {
							this.logReportDebug('gitOverlay.commitMessage.kilo.failed', {
								project: projectData.project,
								message: error instanceof Error ? error.message : String(error),
							});
						}

						if (!generatedMessage.trim() && areInternalAiFeaturesEnabled()) {
							// Наш контекст и инструкции применяются до штатной команды; выключенный AI пропускается целиком.
							const context = await measure('internalContext', () => this.gitService.getStagedCommitProjectData(
								paths, [projectData.project],
							), projectData.project);
							// После исключения всех файлов запрос без контекста не должен придумывать описание изменений.
							if (context.length === 0) {
								throw new Error('No staged files eligible for commit message generation');
							}
							// Ошибки обязательных инструкций завершают проект; отказы LM сервис возвращает пустой строкой.
							generatedMessage = await measure('internal', async () => this.aiService.generateCommitMessage({
								projectName: projectData.project,
								projectPath: projectData.projectPath,
								taskNumber,
								currentBranch: !taskNumber?.trim()
									? await this.gitService.getCurrentBranch(projectData.projectPath) : undefined,
								stagedChangesSummary: this.buildPreparedCommitContext(context),
							}), projectData.project);
						}
						if (!generatedMessage.trim()) {
							// Штатный Copilot — резерв при выключенном внутреннем AI или отсутствии ответа модели.
							try {
								generatedMessage = await measure('copilot', () => (
									this.gitService.generateCommitMessageViaCopilot(projectData.projectPath)
								), projectData.project);
								generatedViaScm = Boolean(generatedMessage.trim());
							} catch (error) {
								this.logReportDebug('gitOverlay.commitMessage.copilot.failed', {
									project: projectData.project,
									message: error instanceof Error ? error.message : String(error),
								});
							}
						}
						if (!generatedMessage.trim()) {
							throw new Error('No commit message generator returned a result');
						}
						return { projectData, generatedMessage, generatedViaScm };
					}));

					// TTL начинается перед доставкой; raw SCM-ответ остаётся связан со своим проектом.
					const generatedMessages: Array<{ project: string; message: string; scmCleanupToken?: string }> = [];
					const failedProjects: string[] = [];
					for (const [index, result] of generationResults.entries()) {
						if (result.status === 'rejected') {
							failedProjects.push(stagedProjects[index].project);
							this.logReportDebug('gitOverlay.commitMessage.project.failed', {
								requestId, project: stagedProjects[index].project,
								message: result.reason instanceof Error ? result.reason.message : String(result.reason),
							});
							continue;
						}
						const { projectData, generatedMessage, generatedViaScm } = result.value;
						generatedMessages.push({
							project: projectData.project,
							message: replaceGeneratedCommitMessageTrackedBranch(
								generatedMessage, taskNumber, promptBranch, trackedBranches,
							),
							...(generatedViaScm ? { scmCleanupToken: this.gitService.createGeneratedCommitMessageCleanupToken(
								projectData.projectPath, generatedMessage,
							) } : {}),
						});
					}
					if (failedProjects.length) {
						// Ошибка приходит до terminal response, пока webview ещё отслеживает этот requestId.
						const safeMessage = vscode.env.language.toLowerCase().startsWith('ru')
							? `Не удалось сгенерировать сообщения для проектов: ${failedProjects.join(', ')}. Повторите попытку.`
							: `Failed to generate commit messages for projects: ${failedProjects.join(', ')}. Try again.`;
						await postMessage({ type: 'error', message: safeMessage, requestId: requestId || undefined });
					}
					// Webview подтвердит применение token отдельным сообщением перед очисткой SCM input.
					await measure('postMessage', () => postMessage({
						type: 'gitOverlayCommitMessagesGenerated',
						messages: generatedMessages,
						requestId: requestId || undefined,
					}));
					if (msg.includeAllChanges === true) {
						await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects, { requestId });
					}
				} catch (error) {
					const debugMessage = error instanceof Error ? (error.stack || error.message) : String(error);
					this.logReportDebug('gitOverlay.commitMessage.host.failed', {
						requestId,
						message: debugMessage,
					});
					// В интерфейс передаем только локализованное безопасное сообщение без внутренних деталей.
					const safeMessage = vscode.env.language.toLowerCase().startsWith('ru')
						? 'Не удалось сгенерировать сообщения коммитов. Повторите попытку.'
						: 'Failed to generate commit messages. Try again.';
					await postMessage({ type: 'error', message: safeMessage, requestId: requestId || undefined });
					// Штатная обработка завершения удаляет tracked request и очищает его loader.
					await postMessage({
						type: 'gitOverlayCommitMessagesGenerated',
						messages: [],
						requestId: requestId || undefined,
					});
				}
				break;
			}

			case 'gitOverlayCommitMessagesApplied': {
				// Одноразовые tokens очищают только exact SCM inputs, подтвержденные React state.
				for (const cleanupToken of new Set(msg.cleanupTokens.filter(Boolean))) {
					this.gitService.clearGeneratedCommitMessageInput(cleanupToken);
				}
				break;
			}

			case 'gitOverlayCommitStaged': {
				if (this.isStalePromptMessage(currentPrompt, msg.prompt, msg.prompt?.id)) {
					break;
				}

				const promptSnapshot = msg.prompt;
				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const projects = this.resolveGitOverlayProjects(promptSnapshot.projects || [], currentPrompt);
				const commitProjects = Array.from(new Set((msg.messages || []).map(item => (item.project || '').trim()).filter(Boolean)));
				const promptBranch = this.resolveGitOverlayPromptBranch(promptSnapshot.branch, currentPrompt);
				const requestId = (msg.requestId || '').trim();
				if (commitProjects.length === 0) {
					postMessage({ type: 'error', message: 'Не выбраны проекты для коммита.', requestId: requestId || undefined });
					break;
				}
				if (msg.includeAllChanges === true) {
					const stagedAll = await this.gitService.stageAll(paths, commitProjects, false);
					if (stagedAll.errors.length > 0) {
						const commitErrorsByProject = this.mapGitOverlayProjectErrors(stagedAll.errors);
						postMessage({
							type: 'error',
							message: this.describeGitMultiProjectResult(stagedAll, 'Не удалось подготовить все изменения к коммиту'),
							requestId: requestId || undefined,
						});
						await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects, { commitErrorsByProject, requestId });
						break;
					}
				}
				const result = await this.gitService.commitStagedChanges(paths, msg.messages);
				const commitErrorsByProject = this.mapGitOverlayProjectErrors(result.errors);
				postMessage({
					type: result.errors.length > 0 ? 'error' : 'info',
					message: this.describeGitMultiProjectResult(result, 'Коммит создан'),
					requestId: requestId || undefined,
				});
				await this.postGitOverlaySnapshot(postMessage, currentPrompt, promptBranch, projects, { commitErrorsByProject, requestId });
				break;
			}

			case 'gitOverlayCreateReviewRequest': {
				if (this.isStalePromptMessage(currentPrompt, msg.prompt, msg.prompt?.id)) {
					break;
				}

				const promptSnapshot = msg.prompt;
				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const projects = this.resolveGitOverlayProjects(msg.projects || promptSnapshot.projects || [], promptSnapshot);
				const promptBranch = this.resolveGitOverlayPromptBranch(msg.promptBranch || promptSnapshot.branch, promptSnapshot);
				if (!promptBranch) {
					postMessage({ type: 'error', message: 'Сначала укажите ветку промпта.', requestId: msg.requestId });
					break;
				}

				let result: Awaited<ReturnType<GitService['createReviewRequests']>>;
				try {
					result = await this.gitService.createReviewRequests(paths, promptSnapshot, msg.requests);
				} catch (error) {
					postMessage({
						type: 'error',
						message: error instanceof Error ? error.message : String(error),
						requestId: msg.requestId,
					});
					this.postGitOverlayReviewRequestFallbackSnapshot(postMessage, msg.requestId);
					break;
				}
				postMessage({
					type: result.errors.length > 0 ? 'error' : 'info',
					message: this.describeGitMultiProjectResult(result, 'MR/PR обработан'),
					requestId: msg.requestId,
				});
				try {
					await this.postGitOverlaySnapshot(postMessage, promptSnapshot, promptBranch, projects, {
						requestId: msg.requestId,
						optimisticReviewRequestsByProject: result.reviewRequestsByProject,
					});
				} catch (error) {
					const fallbackPosted = this.postGitOverlayReviewRequestFallbackSnapshot(
						postMessage,
						msg.requestId,
						result.reviewRequestsByProject,
					);
					if (!fallbackPosted) {
						postMessage({
							type: 'error',
							message: error instanceof Error ? error.message : String(error),
							requestId: msg.requestId,
						});
					}
				}
				if (result.errors.length === 0) {
					postMessage({ type: 'gitOverlayActionCompleted', action: 'review-request' });
				}
				break;
			}

			case 'getNextTaskNumber': {
				const allPrompts = await this.storageService.listPrompts();
				const taskNumbers = allPrompts
					.map(p => p.taskNumber?.trim())
					.filter((v): v is string => Boolean(v));

				if (taskNumbers.length === 0) {
					postMessage({ type: 'nextTaskNumber', taskNumber: '1' });
					break;
				}

				// Extract prefix + numeric suffix from each task number
				const parsed = taskNumbers.map(tn => {
					const match = tn.match(/^(.*?)(\d+)$/);
					if (match) {
						return { prefix: match[1], num: parseInt(match[2], 10) };
					}
					return null;
				}).filter((v): v is { prefix: string; num: number } => v !== null);

				if (parsed.length === 0) {
					postMessage({ type: 'nextTaskNumber', taskNumber: '1' });
					break;
				}

				const prefixed = parsed.filter(item => item.prefix.length > 0);
				const candidates = prefixed.length > 0 ? prefixed : parsed;

				// Prefer real prefixes when they exist; otherwise keep numeric-only numbering.
				const prefixCounts = new Map<string, number>();
				for (const { prefix } of candidates) {
					prefixCounts.set(prefix, (prefixCounts.get(prefix) || 0) + 1);
				}
				let bestPrefix = '';
				let bestCount = 0;
				for (const [prefix, count] of prefixCounts) {
					if (count > bestCount) {
						bestPrefix = prefix;
						bestCount = count;
					}
				}

				// Find max number among entries with the best prefix
				const maxNum = Math.max(...candidates
					.filter(p => p.prefix === bestPrefix)
					.map(p => p.num));

				postMessage({ type: 'nextTaskNumber', taskNumber: `${bestPrefix}${maxNum + 1}` });
				break;
			}

			case 'pickFile': {
				const uris = await vscode.window.showOpenDialog({
					canSelectFiles: true,
					canSelectFolders: false,
					canSelectMany: true,
					openLabel: 'Добавить файл контекста',
				});
				if (uris && uris.length > 0) {
					const files = dedupeContextFileReferences(uris.map(uri => this.toStoredContextFileReference(uri.fsPath)));
					postMessage({ type: 'pickedFiles', files });
				}
				break;
			}

			case 'pickHttpExamplesFile': {
				const uris = await vscode.window.showOpenDialog({
					canSelectFiles: true,
					canSelectFolders: false,
					canSelectMany: false,
					openLabel: 'Выбрать HTTP файл',
				});
				if (uris && uris.length > 0) {
					postMessage({ type: 'pickedHttpExamplesFile', file: uris[0].fsPath });
				}
				break;
			}

			case 'pasteClipboardImages': {
				const savedFiles = await this.persistClipboardImages(msg.promptId, msg.images || []);
				if (savedFiles.length > 0) {
					postMessage({ type: 'pickedFiles', files: savedFiles });
					postMessage({ type: 'info', message: `Из буфера добавлено изображений: ${savedFiles.length}.` });
				} else {
					postMessage({ type: 'error', message: 'Не удалось сохранить изображение из буфера обмена.' });
				}
				break;
			}

			case 'pasteFiles': {
				const { accepted, skipped } = await this.collectExistingContextFiles(msg.files || []);
				if (accepted.length > 0) {
					postMessage({ type: 'pickedFiles', files: accepted });
				}
				if (accepted.length === 0) {
					postMessage({ type: 'info', message: 'Не удалось распознать существующие файлы в переданном списке.' });
				} else if (skipped.length > 0) {
					postMessage({ type: 'info', message: `Добавлено файлов: ${accepted.length}. Пропущено: ${skipped.length}.` });
				}
				break;
			}

			case 'pasteFilesFromClipboard': {
				try {
					const clipboardText = await vscode.env.clipboard.readText();
					if (!clipboardText.trim()) {
						postMessage({ type: 'info', message: 'Буфер обмена пуст или не содержит путей к файлам.' });
						break;
					}

					const clipboardFiles = extractContextFilePathsFromClipboardText(clipboardText);
					if (clipboardFiles.length === 0) {
						postMessage({ type: 'info', message: 'В буфере обмена не найдены пути к файлам.' });
						break;
					}

					const { accepted, skipped } = await this.collectExistingContextFiles(clipboardFiles);
					if (accepted.length > 0) {
						postMessage({ type: 'pickedFiles', files: accepted });
					}
					if (accepted.length === 0) {
						postMessage({ type: 'error', message: 'Не удалось добавить файлы из буфера обмена. Проверьте, что пути существуют и доступны.' });
					} else if (skipped.length > 0) {
						postMessage({ type: 'info', message: `Из буфера добавлено файлов: ${accepted.length}. Пропущено: ${skipped.length}.` });
					}
				} catch {
					postMessage({ type: 'error', message: 'Не удалось прочитать буфер обмена из VS Code.' });
				}
				break;
			}

			case 'requestContextFileCards': {
				this.updateEditorWebviewOptions(panel, msg.files || []);
				const files = await this.buildContextFileCards(msg.files || [], panel.webview);
				postMessage({ type: 'contextFileCards', files, requestId: msg.requestId });
				break;
			}

			case 'openFile': {
				const file = (msg.file || '').trim();
				if (!file) {
					vscode.window.showWarningMessage('Не указан файл для открытия.');
					break;
				}
				const fileUri = this.resolveContextFileUri(file);
				if (!fileUri) {
					vscode.window.showErrorMessage(`Не удалось определить путь к файлу: ${file}`);
					break;
				}
				try {
					await vscode.commands.executeCommand('vscode.open', fileUri, {
						viewColumn: vscode.ViewColumn.Beside,
						preview: false,
						preserveFocus: false,
					});
				} catch {
					vscode.window.showErrorMessage(`Не удалось открыть файл: ${file}`);
				}
				break;
			}

			case 'getGlobalContext': {
				postMessage(this.buildGlobalContextMessage());
				break;
			}

			case 'getProjectInstructions': {
				postMessage(await this.buildProjectInstructionsMessage());
				break;
			}

			case 'saveGlobalContext': {
				await this.persistGlobalAgentContext(msg.context);
				this.broadcastGlobalContextState(panel);
				break;
			}

			case 'saveProjectInstructions': {
				await this.persistProjectInstructions(msg.content);
				break;
			}

			case 'loadRemoteGlobalContext': {
				try {
					const context = await this.loadAndPersistRemoteGlobalAgentContext();
					postMessage({
						type: 'globalContextLoaded',
						context,
						canLoadRemote: this.canLoadRemoteGlobalContext(),
						autoLoadEnabled: this.isRemoteGlobalContextAutoLoadEnabled(),
						source: this.stateService.getGlobalAgentContextSource(),
					});
					this.broadcastGlobalContextState(panel);
				} catch (error) {
					const message = error instanceof Error && error.message.trim()
						? error.message.trim()
						: 'Не удалось загрузить общую инструкцию.';
					postMessage({
						type: 'globalContextLoadFailed',
						message: `Не удалось загрузить общую инструкцию: ${message}`,
					});
				}
				break;
			}

			case 'openProjectInstructionsInEditor': {
				await this.openProjectInstructionsInEditor();
				break;
			}

			case 'saveGitOverlayTrackedBranchPreference': {
				await this.stateService.saveGitOverlayTrackedBranchPreference(msg.branch, msg.branchesByProject);
				break;
			}

			case 'createBranch': {
				const paths = this.workspaceService.getWorkspaceFolderPaths();
				const allowedBranches = this.getAllowedBranchesSetting();
				const result = await this.gitService.createBranch(paths, msg.projects, msg.branch, allowedBranches);
				if (result.success) {
					postMessage({ type: 'info', message: `Ветка "${msg.branch}" активирована.` });
					const branches = await this.gitService.getBranches(paths, msg.projects);
					postMessage({ type: 'branches', branches });
				} else {
					const details = result.errors.join('\n');
					void vscode.window.showWarningMessage(
						'Не удалось переключить/создать ветку для всех выбранных проектов.',
						{ modal: true, detail: details }
					);
					postMessage({ type: 'error', message: `Ошибки: ${result.errors.join(', ')}` });
				}
				break;
			}

			case 'updateTimeSpent': {
				const prompt = await this.storageService.getPrompt(msg.id);
				if (prompt) {
					prompt[msg.field] += msg.delta;
					await this.storageService.savePrompt(prompt);
				}
				break;
			}

			case 'recalcImplementingTime': {
				const isSilentRecalc = msg.silent === true;
				const prompt = await this.storageService.getPrompt(msg.id);
				if (!prompt) {
					if (isSilentRecalc) {
						postMessage({ type: 'implementingTimeRecalculated', id: msg.id, timeMs: 0, sessionsCount: 0 });
					} else {
						postMessage({ type: 'error', message: 'Промпт не найден.' });
					}
					break;
				}
				const sessionIds = prompt.chatTarget === 'opencode-cli' ? [] : prompt.chatTarget === 'claude'
					? prompt.claudeChat?.sessions.map(session => session.sessionId) || []
					: prompt.chatSessionIds || [];
				if (sessionIds.length === 0) {
					if (isSilentRecalc) {
						postMessage({
							type: 'implementingTimeRecalculated',
							id: prompt.id,
							timeMs: prompt.timeSpentImplementing || 0,
							sessionsCount: 0,
						});
					} else {
						postMessage({ type: 'error', message: 'У промпта нет привязанных чат-сессий.' });
					}
					break;
				}
				try {
					const refreshResult = await this.refreshPromptFromTrackedChatSessions(
						prompt.id,
						currentPrompt,
						postMessage,
						isSilentRecalc ? 'silent-recalc' : 'manual-recalc',
					);
					if (refreshResult.totalMs <= 0) {
						if (isSilentRecalc) {
							this.hooksOutput.appendLine(`[chat-track] silent recalc skipped for prompt=${prompt.id}: no session timing files available yet`);
							postMessage({
								type: 'implementingTimeRecalculated',
								id: prompt.id,
								timeMs: prompt.timeSpentImplementing || 0,
								sessionsCount: sessionIds.length,
							});
						} else {
							postMessage({ type: 'error', message: 'Не удалось извлечь тайминги из истории чата. Файлы сессий могут быть недоступны.' });
						}
						break;
					}
					postMessage({
						type: 'implementingTimeRecalculated',
						id: prompt.id,
						timeMs: refreshResult.totalMs,
						sessionsCount: refreshResult.sessionsCount,
					});
				} catch (err: any) {
					if (isSilentRecalc) {
						this.hooksOutput.appendLine(`[chat-track] silent recalc error for prompt=${prompt.id}: ${err?.message || err}`);
						postMessage({
							type: 'implementingTimeRecalculated',
							id: prompt.id,
							timeMs: prompt.timeSpentImplementing || 0,
							sessionsCount: sessionIds.length,
						});
					} else {
						postMessage({ type: 'error', message: `Ошибка при пересчёте: ${err?.message || err}` });
					}
				}
				break;
			}

			case 'requestSuggestion': {
				try {
					if (!areInternalAiFeaturesEnabled()) {
						postMessage({ type: 'inlineSuggestion', suggestion: '' });
						break;
					}

					const cancellation = new (await import('vscode')).CancellationTokenSource();
					// Timeout after 10 seconds
					const timeout = setTimeout(() => cancellation.cancel(), 10000);
					const globalContext = typeof msg.globalContext === 'string'
						? msg.globalContext
						: this.stateService.getGlobalAgentContext();
					const suggestions = await this.aiService.generateSuggestionVariants(msg.textBefore, 3, globalContext);
					clearTimeout(timeout);
					if (suggestions.length > 0) {
						postMessage({ type: 'inlineSuggestions', suggestions });
					} else {
						postMessage({ type: 'inlineSuggestion', suggestion: '' });
					}
				} catch {
					postMessage({ type: 'inlineSuggestion', suggestion: '' });
				}
				break;
			}

			default:
				break;
		}
	}

	/** Close all open panels */
	disposeAll(): void {
		for (const tracking of this.claudeChatTracking.values()) {
			tracking.dispose();
		}
		this.claudeChatTracking.clear();
		this.claudeChatRefreshAgain.clear();
		this.claudeChatRenamedTitles.clear();
		this.claudeChatService?.dispose();
		this.codexChatTitles?.dispose();
		this.openCodeCliService?.dispose();
		this.openCodeCliLaunchGenerations.clear();
		this.claudeChatService = undefined;
		this.clearGlobalAgentContextSyncTimer();
		if (this.promptEditorTabCleanupTimer) {
			clearTimeout(this.promptEditorTabCleanupTimer);
			this.promptEditorTabCleanupTimer = null;
		}
		if (this.agentProgressSyncTimer) {
			clearTimeout(this.agentProgressSyncTimer);
			this.agentProgressSyncTimer = null;
		}
		if (this.promptDashboardActivityRefreshTimer) {
			clearTimeout(this.promptDashboardActivityRefreshTimer);
			this.promptDashboardActivityRefreshTimer = null;
		}
		this.pendingGlobalAgentContextSync = null;
		this.isGlobalAgentContextSyncInProgress = false;
		for (const d of this.contentSyncDisposables) {
			d.dispose();
		}
		this.contentSyncDisposables = [];
		for (const d of this.chatTrackingDisposables.values()) {
			d.dispose();
		}
		this.chatTrackingDisposables.clear();
		for (const timer of this.promptDashboardReactiveRefreshTimers.values()) {
			clearTimeout(timer);
		}
		this.promptDashboardReactiveRefreshTimers.clear();
		this.promptDashboardReactiveRefreshInFlight.clear();
		this.promptDashboardReactiveRefreshStartedAt.clear();
		this.promptDashboardReactiveProjectsByPanel.clear();
		this.promptDashboardReactiveFileRefreshByPanel.clear();
		this.promptDashboardReactiveGitRefreshByPanel.clear();
		this.promptDashboardPendingRefreshOnReveal.clear();
		this.promptDashboardVisibleRefreshGraceUntilByPanel.clear();
		this.disposeGitOverlayReactiveSources();
		const editorPanelsToDispose = new Set([...openPanels.values(), ...this.promptEditorPanels]);
		for (const panel of editorPanelsToDispose) {
			panel.dispose();
		}
		openPanels.clear();
		this.promptEditorPanels.clear();
		this.draftClosed.dispose();
		this.panelDirtySetters.clear();
		this.panelPromptRefs.clear();
		this.silentClosePanels.clear();
		this.contentEditorByPanelKey.clear();
		this.panelKeyByContentEditorUri.clear();
		this.contentEditorLastActivityByPanelKey.clear();
		this.reportEditorByPanelKey.clear();
		this.panelKeyByReportEditorUri.clear();
		for (const panel of this.reportEditorPanels.values()) {
			panel.dispose();
		}
		this.reportEditorPanels.clear();
	}

	/** Close prompt panel silently (without unsaved confirmation) */
	closePromptSilently(promptId: string, expectedUuid?: string, archived?: boolean): void {
		const panel = openPanels.get(SINGLE_EDITOR_PANEL_KEY);
		if (!panel) {
			return;
		}
		const currentPrompt = this.panelPromptRefs.get(SINGLE_EDITOR_PANEL_KEY);
		if (expectedUuid && (currentPrompt?.promptUuid !== expectedUuid
			|| (archived !== undefined && Boolean(currentPrompt.archived) !== archived))) { return; }
		if (currentPrompt?.id && currentPrompt.id !== promptId) {
			return;
		}

		this.panelDirtySetters.get(SINGLE_EDITOR_PANEL_KEY)?.(false);
		this.silentClosePanels.add(panel);
		panel.dispose();
	}

	/** Build detailed instruction-file entries for the last chat memory snapshot. */
	private async buildInstructionFileSummaries(
		instructionReferences: string[],
	): Promise<ChatMemoryInstructionFile[]> {
		const isRu = vscode.env.language.toLowerCase().startsWith('ru');
		const files: ChatMemoryInstructionFile[] = [];

		for (const reference of instructionReferences) {
			const filePath = reference.replace(/^#file:/, '');
			const fileUri = filePath ? vscode.Uri.file(filePath) : null;
			const baseName = filePath.split(/[\\/]/).pop() || filePath;
			const attachmentDetails = await this.resolveFileAttachmentDetails(fileUri);
			const descriptor = this.describeInstructionFile(baseName, isRu);

			files.push({
				label: descriptor.label,
				fileName: baseName,
				sourceKind: descriptor.sourceKind,
				description: descriptor.description,
				exists: attachmentDetails.exists,
				sizeBytes: attachmentDetails.sizeBytes,
				sizeLabel: attachmentDetails.exists ? formatContextFileSize(attachmentDetails.sizeBytes) : '-',
				modifiedAt: attachmentDetails.modifiedAt,
			});
		}

		return files;
	}

	/** Summarize prompt context files included for the last chat start. */
	private buildChatMemoryContextFilesSummary(
		files: PromptContextFileCard[],
	): ChatMemoryContextFilesSummary {
		const isRu = vscode.env.language.toLowerCase().startsWith('ru');
		const existingFiles = files.filter(file => file.exists);
		const totalSizeBytes = existingFiles.reduce((sum, file) => sum + (file.sizeBytes || 0), 0);
		const kindBreakdownMap = new Map<PromptContextFileKind, number>();

		for (const file of existingFiles) {
			kindBreakdownMap.set(file.kind, (kindBreakdownMap.get(file.kind) || 0) + 1);
		}

		const kindBreakdown = Array.from(kindBreakdownMap.entries())
			.map(([kind, count]) => ({
				kind,
				label: this.labelForContextFileKind(kind, isRu),
				count,
			}))
			.sort((left, right) => right.count - left.count || left.label.localeCompare(right.label));

		return {
			files,
			totalCount: files.length,
			existingCount: existingFiles.length,
			missingCount: Math.max(0, files.length - existingFiles.length),
			totalSizeBytes,
			totalSizeLabel: formatContextFileSize(totalSizeBytes),
			kindBreakdown,
		};
	}

	/** Summarize top-level file and codemap counters for the detailed memory block. */
	private buildChatMemoryTotals(
		instructionFiles: ChatMemoryInstructionFile[],
		contextFiles: ChatMemoryContextFilesSummary,
		codemap: ChatMemoryCodemapSummary | null,
	) {
		const instructionSizeBytes = instructionFiles.reduce((sum, file) => sum + (file.sizeBytes || 0), 0);
		const instructionFilesCount = instructionFiles.filter(file => file.exists).length;
		return {
			attachedFilesCount: instructionFilesCount + contextFiles.existingCount,
			instructionFilesCount,
			contextFilesCount: contextFiles.totalCount,
			contextExistingCount: contextFiles.existingCount,
			totalSizeBytes: instructionSizeBytes + contextFiles.totalSizeBytes,
			instructionSizeBytes,
			contextSizeBytes: contextFiles.totalSizeBytes,
			describedFilesCount: codemap?.describedFilesCount || 0,
			describedSymbolsCount: codemap?.describedSymbolsCount || 0,
			describedMethodLikeCount: codemap?.describedMethodLikeCount || 0,
		};
	}

	/** Build a compact ChatMemorySummary from data available after chat context generation */
	private async buildChatMemorySummary(
		sessionRecord: ChatMemorySessionRecord | null,
		contextFiles: { instructionReferences: string[]; promptContextReferences: string[]; allAbsolutePaths: string[] },
		prompt: Prompt,
		webview: vscode.Webview,
		codemap: ChatMemoryCodemapSummary | null,
	): Promise<ChatMemorySummary> {
		const instructionFiles = await this.buildInstructionFileSummaries(contextFiles.instructionReferences);
		const contextFileCards = await this.buildContextFileCards(prompt.contextFiles || [], webview);
		const contextFilesSummary = this.buildChatMemoryContextFilesSummary(contextFileCards);
		const totals = this.buildChatMemoryTotals(instructionFiles, contextFilesSummary, codemap);

		const stats = sessionRecord?.contextStats;
		return {
			totalChars: stats?.totalChars ?? 0,
			shortTermCommits: stats?.shortTermCommits ?? 0,
			longTermSummaries: stats?.longTermSummaries ?? 0,
			hasProjectMap: stats?.hasProjectMap ?? false,
			uncommittedProjects: stats?.uncommittedProjects ?? 0,
			instructionFiles,
			contextFilesCount: contextFilesSummary.totalCount,
			generatedAt: new Date().toISOString(),
			contextFiles: contextFilesSummary,
			codemap,
			totals,
		};
	}

	/** Map instruction file name to a localized descriptor used by the memory summary. */
	private describeInstructionFile(baseName: string, isRu: boolean): {
		label: string;
		sourceKind: ChatMemoryInstructionSourceKind;
		description: string;
	} {
		if (baseName === 'prompt-manager.instructions.md') {
			return {
				label: isRu ? 'Глобальные инструкции агента' : 'Global agent instructions',
				sourceKind: 'global',
				description: isRu
					? 'Общие правила агента и рабочие ограничения для всех задач.'
					: 'Shared agent rules and working constraints for every task.',
			};
		}
		if (baseName === 'project.instructions.md') {
			return {
				label: isRu ? 'Проектные инструкции' : 'Project instructions',
				sourceKind: 'project',
				description: isRu
					? 'Общие инструкции рабочей области, разделяемые между промптами.'
					: 'Workspace-level instructions shared across prompts.',
			};
		}
		if (baseName === 'codemap.instructions.md') {
			return {
				label: isRu ? 'Карта кода' : 'Code map',
				sourceKind: 'codemap',
				description: isRu
					? 'Материализованная codemap-сводка по выбранным репозиториям и веткам.'
					: 'Materialized codemap summary for the selected repositories and branches.',
			};
		}
		if (baseName.startsWith('session-') && baseName.endsWith('.instructions.md')) {
			return {
				label: isRu ? 'Память сессии' : 'Session memory',
				sourceKind: 'session',
				description: isRu
					? 'Сгенерированный snapshot памяти по текущему промпту и релевантной истории.'
					: 'Generated snapshot of memory for the current prompt and relevant history.',
			};
		}
		return {
			label: baseName,
			sourceKind: 'unknown',
			description: isRu ? 'Дополнительный источник инструкций.' : 'Additional instruction source.',
		};
	}

	/** Map a context-file kind to a short localized label for metric chips. */
	private labelForContextFileKind(kind: PromptContextFileKind, isRu: boolean): string {
		switch (kind) {
			case 'code':
				return isRu ? 'Код' : 'Code';
			case 'text':
				return isRu ? 'Текст' : 'Text';
			case 'image':
				return isRu ? 'Изображения' : 'Images';
			case 'video':
				return isRu ? 'Видео' : 'Video';
			case 'audio':
				return isRu ? 'Аудио' : 'Audio';
			case 'pdf':
				return isRu ? 'PDF' : 'PDF';
			case 'archive':
				return isRu ? 'Архивы' : 'Archives';
			case 'document':
				return isRu ? 'Документы' : 'Documents';
			case 'sheet':
				return isRu ? 'Таблицы' : 'Sheets';
			case 'slides':
				return isRu ? 'Презентации' : 'Slides';
			default:
				return isRu ? 'Другое' : 'Other';
		}
	}
}
