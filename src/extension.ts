/**
 * Prompt Manager — VS Code Extension Entry Point
 */

import * as vscode from 'vscode';
import * as os from 'os';
import * as path from 'path';
import { CopilotCodexSessionService } from './services/copilotCodexSessionService.js';
import { StorageService, AiService, WorkspaceService, GitService, StateService, CopilotUsageService, PromptVoiceService, CustomGroupsService, PromptDashboardService, DockerContainersService, TodoScannerService } from './services/index.js';
import {
	MemoryDatabaseService,
	MemoryCleanupService,
	MemoryHttpServerService,
	MemoryGitHookService,
	MemoryAnalyzerService,
	MemoryEmbeddingService,
	MemoryContextService,
	MemoryNotificationService,
	ChatMemoryInstructionComposer,
	ChatMemoryInstructionService,
	CodeMapDatabaseService,
	CodeMapBranchResolverService,
	CodeMapInstructionService,
	CodeMapMaterializerService,
	CodeMapOrchestratorService,
	CodeMapChatInstructionService,
	CodeMapAdminService,
	getCodeMapSettings,
} from './services/index.js';
import { SidebarProvider, AboutPanelManager, EditorPanelManager, StatisticsPanelManager, TrackerPanelManager, CopilotUsagePanelManager, MemoryPanelManager } from './providers/index.js';
import { CodexAccountService } from './services/codexAccountService.js';
import { CodexRateLimitService, cleanupStaleCodexTempHomes } from './services/codexRateLimitService.js';
import { CodexAccountsStatusBarProvider } from './providers/codexAccountsStatusBarProvider.js';
import { ClaudeAccountService, findClaudeExecutable } from './services/claudeAccountService.js';
import { ClaudeUsageService } from './services/claudeUsageService.js';
import { accountQuotaCacheRoot } from './services/accountQuotaCache.js';
import { AccountsLimitDisplayService } from './services/accountsLimitDisplayService.js';
import { ClaudeStatusLineService } from './services/claudeStatusLineService.js';
import { ClaudeAccountsStatusBarProvider } from './providers/claudeAccountsStatusBarProvider.js';
import type { MemoryCommit, HookCommitPayload, MemoryAnalysisDepth } from './types/index.js';
import type { PromptOpenTarget } from './types/messages.js';
import { DEFAULT_COPILOT_MODEL_FAMILY } from './constants/ai.js';
import {
	appendPromptManagerLog,
	disposePromptManagerOutputChannel,
	getPromptManagerOutputChannel,
	installPromptManagerConsoleInterceptor,
	showPromptManagerOutputChannel,
} from './utils/promptManagerOutput.js';
import { clearPromptAiLogIfDateChanged } from './utils/promptAiLogger.js';
import type { ExternalPromptConfigChange } from './services/storageService.js';
import { QuickNotesService } from './services/quickNotesService.js';
import { QuickNotesHostController } from './providers/quickNotesHostController.js';
import { BashScriptsHostController } from './providers/bashScriptsHostController.js';
import { QuickNotesBoardPanelManager } from './providers/quickNotesBoardPanelManager.js';
import { StartupExtensions } from './services/startupExtensions.js';
import * as fs from 'fs';

export function activate(context: vscode.ExtensionContext) {
	getPromptManagerOutputChannel();
	const consoleInterceptor = installPromptManagerConsoleInterceptor();
	const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
	if (!workspaceRoot) {
		vscode.window.showWarningMessage('Prompt Manager: откройте рабочую область для использования расширения.');
		consoleInterceptor.dispose();
		disposePromptManagerOutputChannel();
		return;
	}
	const startup = new StartupExtensions(vscode.extensions, appendPromptManagerLog, context.extension.id);
	context.subscriptions.push(startup);
	// Local storage and chat context can initialize independently of the account providers.
	const copilotProviderIds = ['github.copilot-chat', 'github.copilot', 'vscode.github-authentication'];
	const whenCopilotReady = startup.forProviders(...copilotProviderIds);
	const isCopilotStarting = () => startup.startingProviders(copilotProviderIds).length > 0;
	const whenClaudeReady = startup.forProviders('anthropic.claude-code');
	const whenCodexReady = startup.forProviders('openai.chatgpt');
	const whenGitReady = startup.forProviders('vscode.git');
	const whenAccountsReady = async () => (await Promise.all([
		whenCopilotReady(), whenClaudeReady(), whenCodexReady(),
	])).every(Boolean);
	let chatMemoryReady: Promise<ChatMemoryInstructionService | undefined> | undefined;
	let codeMapReady: Promise<CodeMapChatInstructionService | undefined> | undefined;
	// Ранний старт чата ожидает восстановление инструкций только для включённых подсистем.
	const getChatMemory = async () => {
		const service = await chatMemoryReady;
		return startup.isDisposed ? undefined : service;
	};
	const getCodeMap = async () => {
		const service = await codeMapReady;
		return startup.isDisposed ? undefined : service;
	};
	void startup.run(() => clearPromptAiLogIfDateChanged({ workspaceRoot }));

	const extensionSettingsQuery = '@ext:alek-fiend.copilot-prompt-manager';

	// Initialize services
	const storageService = new StorageService(workspaceRoot);
	const customGroupsService = new CustomGroupsService(workspaceRoot);
	const aiService = new AiService(context, whenCopilotReady);
	const workspaceService = new WorkspaceService();
	const gitService = new GitService();
	const stateService = new StateService(context);
	const promptVoiceService = new PromptVoiceService(context.globalStorageUri.fsPath);
	const dockerContainersService = new DockerContainersService();
	const todoScannerService = new TodoScannerService();
	const promptDashboardService = new PromptDashboardService(storageService, workspaceService, gitService, aiService,
		dockerContainersService, todoScannerService, startup.whenReady);
	const extensionPackage = context.extension.packageJSON as { description?: string; version?: string };
	const extensionVersion = String(extensionPackage.version || '0.0.0');

	void startup.run(() => workspaceService.syncGlobalAgentInstructionsFile(stateService.getGlobalAgentContext())).catch(() => {
		// keep activation resilient if project instruction file sync fails
	});

	// Initialize providers
	const sidebarProvider = new SidebarProvider(
		context.extensionUri,
		storageService,
		aiService,
		workspaceService,
		gitService,
		stateService,
		getChatMemory,
		customGroupsService,
	);

	// Быстрые заметки: рабочая область — рядом с промптами, глобальные — в ~/.vscode/prompt-manager.
	const quickNotesGlobalDir = path.join(os.homedir(), '.vscode', 'prompt-manager');
	// Папка создаётся заранее: наблюдатель вне рабочей области надёжно работает только для существующего каталога.
	try {
		fs.mkdirSync(quickNotesGlobalDir, { recursive: true });
	} catch (error) {
		appendPromptManagerLog(`[quick-notes] global folder unavailable: ${error instanceof Error ? error.message : 'unknown error'}`);
	}
	const quickNotesService = new QuickNotesService({
		workspaceStorageDir: storageService.getStorageDirectoryPath(),
		globalStorageDir: quickNotesGlobalDir,
		createWatcher: (directory, fileName, onChange) => {
			const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(directory), fileName));
			const subscriptions = [watcher, watcher.onDidCreate(onChange), watcher.onDidChange(onChange), watcher.onDidDelete(onChange)];
			return { dispose: () => subscriptions.forEach(subscription => subscription.dispose()) };
		},
		log: appendPromptManagerLog,
	});
	context.subscriptions.push({ dispose: () => quickNotesService.dispose() });
	// Брошенные копии черновиков окна заметки удаляются в фоне и не задерживают активацию.
	void startup.run(() => quickNotesService.cleanupStalePending()).catch(error => {
		appendPromptManagerLog(`[quick-notes] cleanup failed: ${error instanceof Error ? error.message : 'unknown error'}`);
	});
	const editorPanelManager = new EditorPanelManager(
		context.extensionUri,
		storageService,
		aiService,
		workspaceService,
		gitService,
		stateService,
		promptVoiceService,
		promptDashboardService,
		dockerContainersService,
		getChatMemory,
		getCodeMap,
		customGroupsService,
		// Discovery учитывает реальный пользовательский каталог текущего extension host.
		new CopilotCodexSessionService(context.globalStorageUri.fsPath),
		startup.whenReady,
		whenGitReady,
	);
	// Наблюдение Claude восстанавливается в фоне и не блокирует активацию интерфейса.
	void whenClaudeReady().then(async ready => {
		if (ready && !startup.isDisposed) await editorPanelManager.restoreClaudeChatTracking();
	}).catch(error => {
		appendPromptManagerLog(`[claude-chat] restore failed: ${error instanceof Error ? error.message : 'unknown error'}`);
	});
	context.subscriptions.push(
		// Rebind restored prompt editor panels so startup restore reuses the live singleton webview.
		vscode.window.registerWebviewPanelSerializer('promptManager.editor', {
			async deserializeWebviewPanel(webviewPanel, state) {
				await editorPanelManager.revivePromptEditorPanel(webviewPanel, state);
			},
		}),
	);
	context.subscriptions.push(new vscode.Disposable(() => {
		void promptVoiceService.dispose();
	}));
	context.subscriptions.push(dockerContainersService);
	context.subscriptions.push(promptDashboardService);

	const statisticsPanelManager = new StatisticsPanelManager(
		context.extensionUri,
		storageService,
		stateService,
	);

	const aboutPanelManager = new AboutPanelManager(
		context.extensionUri,
		extensionVersion,
		String(extensionPackage.description || ''),
	);

	const trackerPanelManager = new TrackerPanelManager(
		context.extensionUri,
		storageService,
		stateService,
		getChatMemory,
	);
	let memoryDb: MemoryDatabaseService | undefined;
	let memoryCleanup: MemoryCleanupService | undefined;
	let memoryHttpServer: MemoryHttpServerService | undefined;
	let memoryGitHook: MemoryGitHookService | undefined;
	let memoryAnalyzer: MemoryAnalyzerService | undefined;
	let memoryEmbedding: MemoryEmbeddingService | undefined;
	let memoryContext: MemoryContextService | undefined;
	let memoryNotification: MemoryNotificationService | undefined;
	let memoryPanelManager: MemoryPanelManager | undefined;
	let chatMemoryInstructionService: ChatMemoryInstructionService | undefined;
	let codeMapDb: CodeMapDatabaseService | undefined;
	let codeMapOrchestratorService: CodeMapOrchestratorService | undefined;
	let codeMapChatInstructionService: CodeMapChatInstructionService | undefined;
	let codeMapAdminService: CodeMapAdminService | undefined;
	let codeMapRealtimeWatcherRegistered = false;

	// Общий каталог загружается в фоне; позднее завершение обновляет уже открытые списки моделей.
	context.subscriptions.push(aiService);
	aiService.initializeModelCatalog(() => {
		editorPanelManager.refreshAvailableModels();
		memoryPanelManager?.refreshAvailableModels();
	});

	// All extension hosts for the current OS user share the quota directory.
	const quotaCacheRoot = accountQuotaCacheRoot();
	const copilotUsageService = new CopilotUsageService(context, quotaCacheRoot);
	// Refresh AI-model pickers after VS Code finishes rebinding the Copilot account catalog.
	const refreshAiModelsAfterCopilotAccountSwitch = async (accountLabel: string): Promise<void> => {
		appendPromptManagerLog(
			`[${new Date().toISOString()}] [copilot-models] rebroadcasting AI models after account switch: ${accountLabel}`,
		);
		aiService.clearCopilotModelCaches();
	};
	const codexAccountsService = new CodexAccountService(context);
	// Брошенные после аварийного завершения временные CODEX_HOME с копиями auth.json удаляются в фоне.
	void startup.run(() => cleanupStaleCodexTempHomes().then(removed => {
		if (removed > 0) appendPromptManagerLog('[Accounts] Removed stale Codex temporary homes: ' + removed);
	})).catch(() => undefined);
	// Общий кэш лимитов окон и возврат токенов, обновлённых временным процессом Codex при запросе лимитов.
	const codexRateLimitService = new CodexRateLimitService({
		sharedCacheDir: quotaCacheRoot,
		legacyCacheDir: context.globalStorageUri.fsPath,
		storeRefreshedAuth: (original, refreshed) => codexAccountsService.storeRefreshedAuth(original, refreshed),
	});
	const accountsLimitDisplayService = new AccountsLimitDisplayService();
	const claudeAccountsService = new ClaudeAccountService(context);
	// Путь к Claude CLI вычисляется при каждой проверке: Claude Code могут установить или обновить после активации.
	const claudeUsageService = new ClaudeUsageService(context.globalStorageUri.fsPath, findClaudeExecutable, quotaCacheRoot);
	const claudeStatusLineService = new ClaudeStatusLineService(
		context, claudeAccountsService, message => appendPromptManagerLog(message), whenClaudeReady,
	);
	let claudeProfilesInitialized = false;
	const initializeClaudeIfInstalled = () => {
		if (claudeProfilesInitialized || !vscode.extensions.getExtension('anthropic.claude-code')) return;
		claudeProfilesInitialized = true;
		void claudeAccountsService.initialize().then(() => claudeStatusLineService.ensureConfigured()).catch(error => {
			claudeProfilesInitialized = false;
			appendPromptManagerLog('[Accounts] Claude initialization failed: ' + (error instanceof Error ? error.message : String(error)));
		});
	};
	// Профили Codex и копия auth.json в SecretStorage появляются только при установленном расширении Codex.
	let codexProfilesInitialized = false;
	const initializeCodexIfInstalled = () => {
		if (codexProfilesInitialized || !vscode.extensions.getExtension('openai.chatgpt')) return;
		codexProfilesInitialized = true;
		void codexAccountsService.initialize().catch(error => {
			codexProfilesInitialized = false;
			appendPromptManagerLog('[Accounts] Codex initialization failed: ' + (error instanceof Error ? error.message : String(error)));
		});
	};
	const copilotUsagePanelManager = new CopilotUsagePanelManager(
		context.extensionUri,
		copilotUsageService,
		codexAccountsService,
		codexRateLimitService,
		claudeAccountsService,
		claudeUsageService,
		refreshAiModelsAfterCopilotAccountSwitch,
		accountsLimitDisplayService,
		whenAccountsReady,
		isCopilotStarting,
	);
	void whenAccountsReady().then(ready => {
		if (!ready || startup.isDisposed) return;
		const initializeInstalledAccounts = () => {
			if (vscode.extensions.getExtension('github.copilot-chat') || vscode.extensions.getExtension('github.copilot')) {
				void copilotUsageService.checkAuthenticationBindingOnActivation();
			}
			initializeClaudeIfInstalled();
			initializeCodexIfInstalled();
		};
		initializeInstalledAccounts();
		context.subscriptions.push(
			vscode.extensions.onDidChange(initializeInstalledAccounts),
			new CodexAccountsStatusBarProvider(codexAccountsService, codexRateLimitService, accountsLimitDisplayService),
			new ClaudeAccountsStatusBarProvider(claudeAccountsService, claudeUsageService, accountsLimitDisplayService),
		);
	}).catch(error => console.error('[PromptManager] Account services failed to start:', error));

	// ---- Project Memory System ----
	const memoryEnabled = vscode.workspace.getConfiguration('promptManager').get<boolean>('memory.enabled', false);
	const codeMapSettings = getCodeMapSettings();
	appendPromptManagerLog(`[${new Date().toISOString()}] [codemap] enabled=${codeMapSettings.enabled} autoUpdate=${codeMapSettings.autoUpdate}`);

	if (codeMapSettings.enabled) {
		codeMapDb = new CodeMapDatabaseService(context.extensionUri);
		const codeMapBranchResolverService = new CodeMapBranchResolverService(gitService);
		const codeMapInstructionService = new CodeMapInstructionService(aiService, codeMapDb);
		const codeMapMaterializerService = new CodeMapMaterializerService();
		codeMapOrchestratorService = new CodeMapOrchestratorService(codeMapDb, codeMapInstructionService);
		codeMapChatInstructionService = new CodeMapChatInstructionService(
			storageService,
			workspaceService,
			gitService,
			codeMapDb,
			codeMapBranchResolverService,
			codeMapInstructionService,
			codeMapMaterializerService,
			codeMapOrchestratorService,
		);
		codeMapAdminService = new CodeMapAdminService(
			workspaceService,
			gitService,
			codeMapDb,
			codeMapBranchResolverService,
			codeMapOrchestratorService,
			codeMapChatInstructionService,
		);
		const registerCodeMapRealtimeWatcher = () => {
			if (codeMapRealtimeWatcherRegistered || !codeMapChatInstructionService) {
				return;
			}

			codeMapRealtimeWatcherRegistered = true;
			const watcher = vscode.workspace.createFileSystemWatcher('**/*');
			const handleRealtimeChange = (uri: vscode.Uri) => {
				codeMapChatInstructionService?.scheduleRealtimeRefreshForFile(uri);
			};
			watcher.onDidChange(handleRealtimeChange, null, context.subscriptions);
			watcher.onDidCreate(handleRealtimeChange, null, context.subscriptions);
			watcher.onDidDelete(handleRealtimeChange, null, context.subscriptions);
			context.subscriptions.push(watcher);
		};

		codeMapReady = startup.run(async () => {
			try {
				appendPromptManagerLog(`[${new Date().toISOString()}] [codemap] initializing DB...`);
				await codeMapDb!.initialize(workspaceRoot);
				if (startup.isDisposed) {
					codeMapDb!.close();
					return;
				}
				appendPromptManagerLog(`[${new Date().toISOString()}] [codemap] DB initialized, registering watcher`);
				registerCodeMapRealtimeWatcher();
				if (codeMapSettings.autoUpdate) {
					appendPromptManagerLog(`[${new Date().toISOString()}] [codemap] autoUpdate=true, scheduling workspace refresh in ${codeMapSettings.startupDelayMs}ms`);
					const refreshTimer = setTimeout(() => {
						codeMapChatInstructionService?.queueWorkspaceRefresh();
					}, codeMapSettings.startupDelayMs);
					context.subscriptions.push({ dispose: () => clearTimeout(refreshTimer) });
				} else {
					appendPromptManagerLog(`[${new Date().toISOString()}] [codemap] autoUpdate=false, skipping workspace refresh`);
				}
				return codeMapChatInstructionService;
			} catch (err) {
				const msg = err instanceof Error ? err.message : String(err);
				appendPromptManagerLog(`[${new Date().toISOString()}] [codemap] init FAILED: ${msg}`);
				console.error('[PromptManager] Code map init failed:', msg);
				return undefined;
			}
		});
	}

	memoryDb = new MemoryDatabaseService(context.extensionUri);
	memoryGitHook = new MemoryGitHookService();
	memoryAnalyzer = new MemoryAnalyzerService();
	memoryEmbedding = new MemoryEmbeddingService();
	memoryContext = new MemoryContextService(memoryDb, memoryEmbedding);
	memoryPanelManager = new MemoryPanelManager(
		context.extensionUri,
		memoryDb,
		memoryContext,
		memoryEmbedding,
		memoryAnalyzer,
		memoryGitHook,
		workspaceService,
		aiService,
		codeMapAdminService,
	);

	const memoryDbReady = startup.run(async () => {
		try {
			appendPromptManagerLog(`[${new Date().toISOString()}] [memory] initializing DB...`);
			await memoryDb!.initialize(workspaceRoot);
			if (startup.isDisposed) {
				memoryDb!.close();
				return;
			}
			appendPromptManagerLog(`[${new Date().toISOString()}] [memory] DB initialized OK`);
			return true;
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err);
			appendPromptManagerLog(`[${new Date().toISOString()}] [memory] DB init FAILED: ${msg}`);
			console.error('[PromptManager] Memory database init failed:', msg);
			return false;
		}
	});

	appendPromptManagerLog(`[${new Date().toISOString()}] [memory] enabled=${memoryEnabled}`);

	if (memoryEnabled) {
		memoryCleanup = new MemoryCleanupService(memoryDb);
		memoryHttpServer = new MemoryHttpServerService();
		memoryNotification = new MemoryNotificationService();
		const chatMemoryInstructionComposer = new ChatMemoryInstructionComposer();

		// Start memory subsystems only when Memory is enabled
		chatMemoryReady = startup.run(async () => {
			try {
				appendPromptManagerLog(`[${new Date().toISOString()}] [memory] waiting for DB ready...`);
				if (!await memoryDbReady || startup.isDisposed) { return; }
				appendPromptManagerLog(`[${new Date().toISOString()}] [memory] starting cleanup service`);
				memoryCleanup!.start();

				// Start HTTP server and install git hooks
				appendPromptManagerLog(`[${new Date().toISOString()}] [memory] starting HTTP server...`);
				const { port, token } = await memoryHttpServer!.start();
				if (startup.isDisposed) { return; }
				appendPromptManagerLog(`[${new Date().toISOString()}] [memory] HTTP server started on port=${port}`);
				const folders = Array.from(workspaceService.getWorkspaceFolderPaths().values());
				appendPromptManagerLog(`[${new Date().toISOString()}] [memory] installing git hooks for ${folders.length} folders`);
				await memoryGitHook!.installHooksForWorkspace(folders, port, token);
				if (startup.isDisposed) { return; }
				appendPromptManagerLog(`[${new Date().toISOString()}] [memory] git hooks installed`);

				// Initialize embedding model in background
				const embeddingsEnabled = vscode.workspace.getConfiguration('promptManager').get<boolean>('memory.embeddings.enabled', true);
				if (embeddingsEnabled) {
					const cacheDir = context.globalStorageUri.fsPath;
					void memoryEmbedding!.initialize(cacheDir);
				}

				appendPromptManagerLog(`[${new Date().toISOString()}] [memory] creating ChatMemoryInstructionService`);
				chatMemoryInstructionService = new ChatMemoryInstructionService(
					storageService,
					memoryContext!,
					chatMemoryInstructionComposer,
					gitService,
					workspaceService,
				);
				await chatMemoryInstructionService.recoverSessionsOnStartup();
				if (startup.isDisposed) { return; }
				appendPromptManagerLog(`[${new Date().toISOString()}] [memory] ChatMemoryInstructionService ready`);

				// Wire up pipeline: HTTP server → analyze → store → embed
				memoryHttpServer!.onCommitReceived(async (payload: HookCommitPayload) => {
					try {
						if (workspaceService.getExcludedRepositoryNames().includes(payload.repository)) {
							appendPromptManagerLog(`[${new Date().toISOString()}] [memory] commit ${payload.sha.substring(0, 7)} SKIPPED — repository excluded (${payload.repository})`);
							return;
						}
						if (memoryDb!.hasCommit(payload.sha)) { return; }

						const config = vscode.workspace.getConfiguration('promptManager');
						const depth = config.get<MemoryAnalysisDepth>('memory.analysisDepth', 'standard');
						const diffLimit = config.get<number>('memory.diffLimit', 200000);
						const aiModel = aiService
							? await aiService.resolveAiRequestModelIdentifier(config.get<string>('memory.aiModel', DEFAULT_COPILOT_MODEL_FAMILY))
							: '';
						if (!aiModel) {
							appendPromptManagerLog(`[${new Date().toISOString()}] [memory] commit ${payload.sha.substring(0, 7)} SKIPPED — no AI model available`);
							return;
						}

						// Classify and store commit
						const commitType = memoryAnalyzer!.classifyCommitType(payload.message);
						const commit: MemoryCommit = {
							sha: payload.sha,
							author: payload.author,
							email: payload.email,
							date: payload.date,
							branch: payload.branch,
							repository: payload.repository,
							parentSha: payload.parentSha,
							commitType,
							message: payload.message,
						};
						memoryDb!.insertCommit(commit);

						// Run AI analysis
						memoryAnalyzer!.setModelFamily(aiModel);
						const result = await memoryAnalyzer!.analyzeCommit(payload, depth, diffLimit);
						memoryDb!.insertAnalysis(result.analysis);
						memoryDb!.insertFileChanges(result.fileChanges);
						if (result.knowledgeNodes.length > 0) {
							memoryDb!.insertKnowledgeNodes(result.knowledgeNodes);
						}
						if (result.bugRelation) {
							memoryDb!.insertBugRelation(result.bugRelation);
						}

						// Generate embedding if enabled
						if (embeddingsEnabled && memoryEmbedding!.isReady()) {
							const text = `${payload.message}\n${result.analysis.summary}\n${result.analysis.keyInsights.join('\n')}`;
							const vector = await memoryEmbedding!.generateEmbedding(text);
							if (vector) {
								memoryDb!.insertEmbedding({
									commitSha: payload.sha,
									vector,
									text,
									createdAt: new Date().toISOString(),
								});
							}
						}

						memoryNotification!.notifyCommitAnalysed(payload.sha.substring(0, 7), result.analysis.summary);

						// Periodically update project summary
						void memoryContext!.updateProjectSummary(payload.repository);
					} catch (err) {
						const msg = err instanceof Error ? err.message : String(err);
						memoryNotification!.notifyError(`Memory analysis failed: ${msg}`);
					}
				});

				memoryNotification!.updateStatusBar(memoryDb!.getCommitCount(), false);
				appendPromptManagerLog(`[${new Date().toISOString()}] [memory] system fully initialized, commits=${memoryDb!.getCommitCount()}`);
				return chatMemoryInstructionService;
			} catch (err) {
				const msg = err instanceof Error ? err.message : String(err);
				appendPromptManagerLog(`[${new Date().toISOString()}] [memory] system init FAILED: ${msg}`);
				console.error('[PromptManager] Memory system init failed:', msg);
				return undefined;
			}
		});
	} else {
		appendPromptManagerLog(`[${new Date().toISOString()}] [memory] DISABLED (promptManager.memory.enabled=false)`);
	}

	// Register sidebar webview provider
	context.subscriptions.push(
		vscode.window.registerWebviewViewProvider(
			SidebarProvider.viewType,
			sidebarProvider,
			{ webviewOptions: { retainContextWhenHidden: true } }
		)
	);

	const normalizePromptOpenTarget = (target: string | PromptOpenTarget): PromptOpenTarget => {
		const rawId = typeof target === 'string' ? target : target.id;
		const rawPromptUuid = typeof target === 'string' ? '' : target.promptUuid;
		const id = (rawId || '__new__').trim() || '__new__';
		const promptUuid = (rawPromptUuid || '').trim();

		return {
			id,
			...(promptUuid ? { promptUuid } : {}),
		};
	};

	const openPromptOutsideSidebar = async (target: string | PromptOpenTarget): Promise<void> => {
		const promptTarget = normalizePromptOpenTarget(target);
		const id = promptTarget.id;
		await sidebarProvider.syncSelectionAfterOpen(id, () => editorPanelManager.openPrompt(promptTarget));
	};

	// Страница доски и виджет редактора работают через общий контроллер заметок.
	const quickNotesBoardPanelManager = new QuickNotesBoardPanelManager(context.extensionUri, storageService.getStorageDirectoryPath());
	const quickNotesController = new QuickNotesHostController({
		service: quickNotesService,
		aiService,
		storageService,
		stateService,
		getChannels: () => [...editorPanelManager.getEditorChannels(), ...quickNotesBoardPanelManager.getChannels()],
		createPrompt: (content, options) => editorPanelManager.createQuickAddPrompt(content, options),
		openPrompt: target => openPromptOutsideSidebar(target),
		openBoard: () => quickNotesBoardPanelManager.show(),
		resolveFileReference: reference => editorPanelManager.resolveContextFileReference(reference),
	});
	context.subscriptions.push(storageService.onDidDeletePrompt(info => {
		void quickNotesController.handleDeletedPrompt(info).catch(error => {
			appendPromptManagerLog('[quick-notes] Failed to unlink deleted prompt: '
				+ (error instanceof Error ? error.message : String(error)));
		});
	}));
	editorPanelManager.setQuickNotesController(quickNotesController);
	const bashScripts = new BashScriptsHostController(context.asAbsolutePath('media/bash/widget-runner'), quickNotesGlobalDir, storageService.getStorageDirectoryPath(), () => {
		for (const channel of editorPanelManager.getEditorChannels()) {
			void channel.post({ type: 'bashScriptsChanged' }).catch(error => appendPromptManagerLog(String(error)));
		}
	}, () => gitService.getBuiltInGitApi(), context.workspaceState);
	editorPanelManager.setBashScriptsController(bashScripts);
	context.subscriptions.push(bashScripts);
	quickNotesBoardPanelManager.setController(quickNotesController);
	context.subscriptions.push(quickNotesController, quickNotesBoardPanelManager);

	const openPromptAndStartChatOutsideSidebar = async (id: string): Promise<void> => {
		await sidebarProvider.syncSelectionAfterOpen(id, () => editorPanelManager.openPromptAndStartChat(id));
	};

	// Open prompt when selected in sidebar
	sidebarProvider.onDidOpenPrompt(async (target) => {
		await editorPanelManager.openPrompt(target);
	});

	// Close prompt editor tab immediately when prompt is deleted from sidebar
	sidebarProvider.onDidDeletePrompt((target) => {
		editorPanelManager.closePromptSilently(target.id, target.promptUuid, target.archived);
	});
	context.subscriptions.push(editorPanelManager.onDidCloseDraft(promptUuid => {
		sidebarProvider.postMessage({ type: 'sidebarDraftClosed', promptUuid });
	}));

	// Refresh sidebar when prompt is saved in editor
	editorPanelManager.onDidSave(async () => {
		await sidebarProvider.refreshList();
		await trackerPanelManager.refresh();
	});

	trackerPanelManager.onDidSave(async () => {
		await sidebarProvider.refreshList();
	});

	sidebarProvider.onDidSave(async (changes) => {
		await editorPanelManager.handleExternalPromptConfigChanges(changes);
		await trackerPanelManager.refresh();
	});

	editorPanelManager.onDidSaveStateChange(({ id, promptUuid, saving }) => {
		sidebarProvider.postMessage({
			type: 'promptSaving',
			id,
			...(promptUuid ? { promptUuid } : {}),
			saving,
		});
	});

	editorPanelManager.onDidPromptAiEnrichmentStateChange(({ promptId, promptUuid, title, description }) => {
		sidebarProvider.postMessage({
			type: 'promptAiEnrichmentState',
			promptId,
			...(promptUuid ? { promptUuid } : {}),
			title,
			description,
		});
	});

	const pendingExternalPromptConfigChanges = new Map<string, ExternalPromptConfigChange>();
	let externalPromptConfigSyncTimer: NodeJS.Timeout | null = null;
	const scheduleExternalPromptConfigSync = (): void => {
		if (externalPromptConfigSyncTimer) {
			clearTimeout(externalPromptConfigSyncTimer);
		}

		externalPromptConfigSyncTimer = setTimeout(() => {
			externalPromptConfigSyncTimer = null;
			const changes = [...pendingExternalPromptConfigChanges.values()];
			pendingExternalPromptConfigChanges.clear();
			if (changes.length === 0) {
				return;
			}

			void (async () => {
				await editorPanelManager.handleExternalPromptConfigChanges(changes);
				await Promise.all([
					sidebarProvider.refreshList(),
					trackerPanelManager.refresh(),
				]);
			})();
		}, 140);
	};

	storageService.onDidExternalPromptConfigChange((changes) => {
		for (const change of changes) {
			const changeKey = `${change.archived ? 'archive' : 'active'}:${change.id}`;
			pendingExternalPromptConfigChanges.set(changeKey, change);
		}
		scheduleExternalPromptConfigSync();
	});
	context.subscriptions.push(new vscode.Disposable(() => {
		if (externalPromptConfigSyncTimer) {
			clearTimeout(externalPromptConfigSyncTimer);
			externalPromptConfigSyncTimer = null;
		}
		pendingExternalPromptConfigChanges.clear();
	}));

	trackerPanelManager.onDidOpenPrompt(async (id) => {
		await openPromptOutsideSidebar(id);
	});

	// Background cache refresh — detects manual file-system changes with low disk/CPU pressure
	void startup.run(() => {
		storageService.startBackgroundCacheRefresh(() => {
			void sidebarProvider.refreshList();
			void trackerPanelManager.refresh();
		});
	});

	// Register commands
	context.subscriptions.push(
		vscode.commands.registerCommand('promptManager.createPrompt', () => {
			const triggeredInSidebar = sidebarProvider.triggerCreatePromptUi();
			if (!triggeredInSidebar) {
				editorPanelManager.openPrompt('__new__');
			}
		}),

		vscode.commands.registerCommand('promptManager.quickAddPrompt', async () => {
			// Quick add: весь ввод трактуем как текст промпта, а title/description
			// заполняются тем же fallback + AI enrichment, что и в editor page.
			const rawPromptText = await vscode.window.showInputBox({
				prompt: 'Введите текст промпта (можно вставить многострочный текст)',
				placeHolder: 'Текст промпта или черновик задачи',
				ignoreFocusOut: true,
				validateInput: value => (value && value.trim().length > 0 ? null : 'Текст промпта не может быть пустым'),
			});
			if (!rawPromptText) {
				return;
			}
			const savedPrompt = await editorPanelManager.createQuickAddPrompt(rawPromptText);
			if (!savedPrompt) {
				return;
			}
			vscode.window.showInformationMessage('Черновик промпта добавлен. Название и описание заполнятся автоматически.');
		}),

		vscode.commands.registerCommand('promptManager.openPrompt', async () => {
			const prompts = await storageService.listPrompts();
			if (prompts.length === 0) {
				vscode.window.showInformationMessage('Нет промптов. Создайте новый.');
				return;
			}
			const items = prompts.map(p => ({
				label: p.title || p.id,
				description: p.description,
				detail: `Статус: ${p.status} | Обновлён: ${new Date(p.updatedAt).toLocaleDateString()}`,
				id: p.id,
				promptUuid: p.promptUuid,
			}));
			const selected = await vscode.window.showQuickPick(items, {
				placeHolder: 'Выберите промпт для открытия',
			});
			if (selected) {
				await openPromptOutsideSidebar({ id: selected.id, promptUuid: selected.promptUuid });
			}
		}),

		vscode.commands.registerCommand('promptManager.openRecoveryDraft', () => editorPanelManager.openRecoveryDraft()),

		vscode.commands.registerCommand('promptManager.deletePrompt', async () => {
			const prompts = await storageService.listPrompts({ verifyFolders: true });
			const items = prompts.map(p => ({ label: p.title || p.id, id: p.id, promptUuid: p.promptUuid, archived: p.archived }));
			const selected = await vscode.window.showQuickPick(items, {
				placeHolder: 'Выберите промпт для удаления',
			});
			if (selected) {
				const deleted = await storageService.deletePrompt(selected);
				if (deleted) { editorPanelManager.closePromptSilently(selected.id, selected.promptUuid, selected.archived); }
				await sidebarProvider.refreshList();
				if (!deleted) {
					void vscode.window.showWarningMessage('Выбранный промпт уже изменился или перемещён.');
					return;
				}
				vscode.window.showInformationMessage(`Промпт "${selected.label}" удалён.`);
			}
		}),

		vscode.commands.registerCommand('promptManager.duplicatePrompt', async () => {
			const prompts = await storageService.listPrompts();
			const items = prompts.map(p => ({ label: p.title || p.id, id: p.id }));
			const selected = await vscode.window.showQuickPick(items, {
				placeHolder: 'Выберите промпт для дублирования',
			});
			if (selected) {
				const newId = await storageService.uniqueId(`${selected.id}-copy`);
				await storageService.duplicatePrompt(selected.id, newId);
				await sidebarProvider.refreshList();
				await openPromptOutsideSidebar(newId);
			}
		}),

		vscode.commands.registerCommand('promptManager.importPrompt', async () => {
			const uris = await vscode.window.showOpenDialog({
				canSelectFolders: true,
				canSelectFiles: false,
				canSelectMany: false,
				openLabel: 'Импортировать промпт',
			});
			if (uris?.[0]) {
				const imported = await storageService.importPrompt(uris[0].fsPath);
				if (imported) {
					await sidebarProvider.refreshList();
					await openPromptOutsideSidebar(imported.id);
				}
			}
		}),

		vscode.commands.registerCommand('promptManager.showAbout', async () => {
			await aboutPanelManager.show();
		}),

		vscode.commands.registerCommand('promptManager.exportPrompt', async () => {
			const prompts = await storageService.listPrompts();
			const items = prompts.map(p => ({ label: p.title || p.id, id: p.id }));
			const selected = await vscode.window.showQuickPick(items, {
				placeHolder: 'Выберите промпт для экспорта',
			});
			if (selected) {
				const uris = await vscode.window.showOpenDialog({
					canSelectFolders: true,
					canSelectFiles: false,
					canSelectMany: false,
					openLabel: 'Экспортировать в папку',
				});
				if (uris?.[0]) {
					await storageService.exportPrompt(selected.id, uris[0].fsPath);
					vscode.window.showInformationMessage('Промпт экспортирован.');
				}
			}
		}),

		vscode.commands.registerCommand('promptManager.refreshList', async () => {
			// Кнопка в шапке сверяет список с папками, включая изменения из другого окна.
			await sidebarProvider.refreshList({ forceRefresh: true });
		}),

		vscode.commands.registerCommand('promptManager.startChat', async (promptId?: string) => {
			const targetId = (typeof promptId === 'string' ? promptId : stateService.getLastPromptId() || '').trim();
			if (!targetId) {
				vscode.window.showInformationMessage('Сначала выберите промпт.');
				return;
			}

			const prompt = await storageService.getPrompt(targetId);
			if (!prompt) {
				vscode.window.showErrorMessage(`Промпт "${targetId}" не найден.`);
				return;
			}

			if (!prompt.content.trim()) {
				vscode.window.showInformationMessage('У выбранного промпта нет текста для старта чата.');
				return;
			}

			void whenCopilotReady().then(async ready => {
				if (ready && !startup.isDisposed) await copilotUsageService.incrementUsage();
			});
			await openPromptAndStartChatOutsideSidebar(targetId);
		}),

		vscode.commands.registerCommand('promptManager.openChat', async () => {
			try {
				await vscode.commands.executeCommand('workbench.action.chat.openAgent');
			} catch {
				await vscode.commands.executeCommand('workbench.action.chat.open');
			}
		}),

		vscode.commands.registerCommand('promptManager.showStatistics', async () => {
			await statisticsPanelManager.show();
		}),

		vscode.commands.registerCommand('promptManager.showTracker', async () => {
			await trackerPanelManager.show();
		}),

		vscode.commands.registerCommand('promptManager.openMemory', async () => {
			await Promise.all([memoryDbReady, codeMapReady]);
			if (startup.isDisposed) { return; }
			await memoryPanelManager?.show();
		}),

		vscode.commands.registerCommand('promptManager.openSettings', async () => {
			await vscode.commands.executeCommand('workbench.action.openSettings', extensionSettingsQuery);
		}),

		vscode.commands.registerCommand('promptManager.copilotUsageDiagnostics', async () => {
			if (!await whenCopilotReady()) { return; }
			if (isCopilotStarting()) {
				vscode.window.showWarningMessage('GitHub Copilot ещё запускается. Повторите диагностику после активации.');
				return;
			}
			const report = await copilotUsageService.buildDiagnosticsReport();
			const output = getPromptManagerOutputChannel();
			output.appendLine('===== Copilot Usage Diagnostics =====');
			output.appendLine(report);
			output.appendLine('===== End Copilot Usage Diagnostics =====');
			showPromptManagerOutputChannel(false);
			await vscode.env.clipboard.writeText(report);
			vscode.window.showInformationMessage('Диагностика Copilot Usage скопирована в буфер и записана в Output: Prompt Manager.');
		}),
	);

	const startupConfig = vscode.workspace.getConfiguration('promptManager');
	const shouldOpenTrackerOnStartup = startupConfig.get<boolean>('startup.openTracker', false);
	const shouldRestoreLastOpenPromptOnStartup = startupConfig.get<boolean>('startup.restoreLastOpenPrompt', false);

	if (shouldOpenTrackerOnStartup || shouldRestoreLastOpenPromptOnStartup) {
		void (async () => {
			if (shouldOpenTrackerOnStartup) {
				await trackerPanelManager.show();
			}

			if (!shouldRestoreLastOpenPromptOnStartup) {
				return;
			}

			const { wasOpen, promptId } = stateService.getStartupEditorRestoreState();
			if (!wasOpen || !promptId) {
				return;
			}

			const prompt = await storageService.getPrompt(promptId);
			if (!prompt) {
				await stateService.saveStartupEditorRestoreState(false, null);
				return;
			}

			await openPromptOutsideSidebar(prompt.id);
		})();
	}

	// Cleanup
	context.subscriptions.push({
		dispose() {
			storageService.dispose();
			workspaceService.dispose();
			editorPanelManager.prepareForShutdown();
			editorPanelManager.disposeAll();
			statisticsPanelManager.dispose();
			trackerPanelManager.dispose();
			copilotUsagePanelManager.dispose();
			accountsLimitDisplayService.dispose();
			claudeStatusLineService.dispose();
			claudeAccountsService.dispose();
			codexAccountsService.dispose();
			copilotUsageService.dispose();

			// Memory system cleanup
			memoryCleanup?.dispose();
			memoryHttpServer?.dispose();
			memoryEmbedding?.dispose();
			memoryNotification?.dispose();
			chatMemoryInstructionService?.dispose();
			codeMapChatInstructionService?.dispose();
			codeMapOrchestratorService?.dispose();
			codeMapDb?.close();
			memoryDb?.close();
			consoleInterceptor.dispose();
			disposePromptManagerOutputChannel();
		},
	});

}

export function deactivate() {
}
