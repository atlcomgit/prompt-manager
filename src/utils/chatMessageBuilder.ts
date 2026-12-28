/**
 * Утилита формирования структурированного Markdown-сообщения
 * для отправки в чат VS Code при нажатии "Начать чат".
 */

import { translate } from '../i18n/translations';
import type { Prompt } from '../types/prompt';
import { isKeepCurrentChatModel } from '../constants/ai';
import { formatPromptHeaderTitle, normalizeChatTitle, normalizePromptTaskNumber } from './promptTitle.js';
import { buildCodexTitlePrefix } from './codexRequestFile.js';

/** Метаданные контекста для формирования сообщения чата */
export interface ChatMessageContext {
	/** Короткое имя рабочей области из шапки редактора, независимо от выбранных проектов. */
	workspaceName: string;
	/** Одноразовая метка первого запроса отдельного расширения Codex. */
	codexLaunchMarker?: string;
	/** Абсолютный путь к папке промпта */
	promptDirectory: string;
	/** Абсолютный путь к файлу prompt.md */
	promptFilePath: string;
	/** Абсолютный путь к папке chat-memory */
	chatMemoryDirectory: string;
	/** Ссылки на контекстные файлы промпта (формат #file:/path) */
	promptContextReferences: string[];
	/** Ссылки на instruction-файлы (формат #file:/path) */
	instructionReferences: string[];
	/** Видимые проекты, которые реально должны попасть в секцию "Проекты" */
	effectiveProjectNames?: string[];
	/** Проекты, исключённые глобальной настройкой и доступные только в readonly-контексте */
	excludedProjectNames?: string[];
}

/**
 * Формирует стартовое сообщение с названием чата для всех целей и режимов. Тесты в chatMessageBuilder.test.ts.
 * Все заголовки секций локализуются через translate(locale, key).
 */
export function buildChatMessage(
	prompt: Prompt,
	context: ChatMessageContext,
	locale: string,
): string {
	/** Хелпер перевода */
	const t = (key: string): string => translate(locale, key);
	const effectiveProjectNames = normalizeChatMessageProjectNames(
		context.effectiveProjectNames !== undefined ? context.effectiveProjectNames : prompt.projects,
	);
	const excludedProjectNames = normalizeChatMessageProjectNames(context.excludedProjectNames || []);

	const lines: string[] = [];
	const chatTitle = formatPromptHeaderTitle(prompt, context.workspaceName, t('editor.newPrompt'));

	// Отдельный Codex формирует предварительное название боковой панели из начала запроса.
	const prefix = prompt.chatTarget === 'codex'
		? buildCodexTitlePrefix(chatTitle, locale, { workspaceName: context.workspaceName, taskNumber: prompt.taskNumber })
		: '';
	// В Web проверяются первые 64 КиБ task.md. Метка должна идти до повтора длинного названия задачи.
	if (prompt.chatTarget === 'codex' && context.codexLaunchMarker) {
		lines.push(context.codexLaunchMarker, '');
	}
	lines.push(buildTitle(prompt, t));
	lines.push('');

	// Отдельная строка кода сохраняет разделители и пробелы, даже если название содержит разметку.
	const fence = chatTitle.startsWith('```') ? '~~~' : '```';
	lines.push(`## ${t('chatMessage.chatTitle')}`, '', t('chatMessage.chatTitleInstruction'), '');
	// У нативных интеграций собственное переименование. Служебные файлы чата не являются частью задачи.
	if (prompt.chatTarget === 'claude' || prompt.chatTarget === 'codex') {
		lines.push(t('chatMessage.nativeTitleNote'), '');
	}
	lines.push(fence, chatTitle, fence, '');

	// --- Режим работы ---
	lines.push(`## ${t('chatMessage.workMode')}`);
	lines.push('');
	const modeKey = prompt.chatMode === 'plan'
		? 'chatMessage.workModePlan'
		: 'chatMessage.workModeAgent';
	lines.push(t(modeKey));
	lines.push('');

	// --- Проекты ---
	if (effectiveProjectNames.length > 0) {
		lines.push(`## ${t('chatMessage.projects')}`);
		lines.push('');
		for (const project of effectiveProjectNames) {
			lines.push(`- ${project}`);
		}
		lines.push('');
	}

	// --- Исключенные проекты ---
	if (excludedProjectNames.length > 0) {
		lines.push(`## ${t('chatMessage.excludedProjects')}`);
		lines.push('');
		lines.push(t('chatMessage.excludedProjectsNote'));
		lines.push('');
		for (const project of excludedProjectNames) {
			lines.push(`- ${project}`);
		}
		lines.push('');
	}

	// --- Описание задачи (content) ---
	lines.push(buildContentSection(prompt.content, t));
	lines.push('');

	// --- Разделитель ---
	lines.push('---');
	lines.push('');

	// --- Контекст ---
	const contextSections = buildContextSections(prompt, context, t);
	if (contextSections.length > 0) {
		lines.push(`## ${t('chatMessage.context')}`);
		lines.push('');
		lines.push(contextSections);
	}

	// --- Инструкции ---
	if (context.instructionReferences.length > 0) {
		lines.push(`## ${t('chatMessage.instructions')}`);
		lines.push('');
		lines.push(t('chatMessage.instructionsNote'));
		for (const ref of context.instructionReferences) {
			lines.push(`- ${ref}`);
		}
		lines.push('');
	}

	// --- Обязательное условие для всех типов чатов ---
	lines.push(`## ${t('chatMessage.mandatoryCondition')}`);
	lines.push('');
	lines.push(t('chatMessage.mandatoryInstructionsCondition'));
	lines.push('');

	return prefix + lines.join('\n').trimEnd();
}

/** Deduplicates project names while keeping the original order in chat sections. */
function normalizeChatMessageProjectNames(projectNames: string[]): string[] {
	return Array.from(new Set((projectNames || [])
		.map(project => project.trim())
		.filter(Boolean)));
}

/**
 * Формирует главный заголовок сообщения.
 * Всегда начинается с "# Задача".
 * Если есть taskNumber — "# Задача № N", иначе — "# Задача".
 * Строка названия не должна открывать блок кода перед инструкциями. См. chatMessageBuilder.test.ts.
 */
function buildTitle(prompt: Prompt, t: (key: string) => string): string {
	// Экранируем только начало ограды. В самом блоке с именем чата остаётся исходная строка.
	const titleText = normalizeChatTitle(prompt.title || '').replace(/^(`{3}|~{3})/, '\\$1');
	const taskNum = normalizeChatTitle(normalizePromptTaskNumber(prompt.taskNumber));

	/* Формируем заголовок первого уровня */
	const heading = taskNum
		? `# ${t('chatMessage.task')} № ${taskNum}`
		: `# ${t('chatMessage.task')}`;

	/* Title — отдельная строка под заголовком */
	if (titleText) {
		return `${heading}\n\n${titleText}`;
	}
	return heading;
}

/**
 * Формирует секцию содержимого промпта.
 * Если content начинается с markdown-заголовка (#) — вставляется как есть.
 * Иначе — оборачивается в секцию "## Описание задачи".
 */
function buildContentSection(
	content: string,
	t: (key: string) => string,
): string {
	const trimmed = (content || '').trim();
	if (!trimmed) {
		return '';
	}

	/* Если content уже начинается с markdown-заголовка — вставляем как есть */
	if (trimmed.startsWith('#')) {
		return trimmed;
	}

	return `## ${t('chatMessage.taskDescription')}\n\n${trimmed}`;
}

/**
 * Формирует подсекции контекста (###).
 * Пустые подсекции пропускаются.
 */
function buildContextSections(
	prompt: Prompt,
	context: ChatMessageContext,
	t: (key: string) => string,
): string {
	const sections: string[] = [];

	// ### Метаданные промпта
	const metadata: string[] = [];
	if (prompt.id) {
		metadata.push(`- **Prompt ID**: ${prompt.id}`);
	}
	// Многострочное название из файла не должно открывать блок Markdown посреди метаданных.
	const title = normalizeChatTitle(prompt.title || '');
	if (title) {
		metadata.push(`- **Prompt title**: ${title}`);
	}
	if (context.promptDirectory) {
		metadata.push(`- **Prompt directory**: ${context.promptDirectory}`);
	}
	if (context.promptFilePath) {
		metadata.push(`- **Prompt file**: ${context.promptFilePath}`);
	}
	if (context.promptDirectory) {
		metadata.push(`- **Report file**: ${context.promptDirectory}/report.txt`);
		metadata.push(`- **Plan file**: ${context.promptDirectory}/plan.md`);
	}
	if (metadata.length > 0) {
		sections.push(`### ${t('chatMessage.promptMetadata')}\n${metadata.join('\n')}`);
	}

	// ### Технологии
	const tech: string[] = [];
	if (prompt.languages.length > 0) {
		tech.push(`- **Languages**: ${prompt.languages.join(', ')}`);
	}
	if (prompt.frameworks.length > 0) {
		tech.push(`- **Frameworks**: ${prompt.frameworks.join(', ')}`);
	}
	if (tech.length > 0) {
		sections.push(`### ${t('chatMessage.technologies')}\n${tech.join('\n')}`);
	}

	// ### Инструменты
	const tools: string[] = [];
	if (prompt.skills.length > 0) {
		tools.push(`- **Skills**: ${prompt.skills.join(', ')}`);
	}
	if (prompt.mcpTools.length > 0) {
		tools.push(`- **MCP Tools**: ${prompt.mcpTools.join(', ')}`);
	}
	if (prompt.hooks.length > 0) {
		tools.push(`- **Hooks**: ${prompt.hooks.join(', ')}`);
	}
	if ((prompt.chatTarget || 'copilot') === 'copilot' && prompt.model && !isKeepCurrentChatModel(prompt.model)) {
		tools.push(`- **Preferred model**: ${prompt.model}`);
	}
	if (tools.length > 0) {
		// Add a mandatory tool-usage instruction before the actual tool list.
		sections.push(`### ${t('chatMessage.tools')}\n${t('chatMessage.toolsNote')}\n\n${tools.join('\n')}`);
	}

	// ### Задача и Git
	const taskGit: string[] = [];
	const taskNumber = normalizeChatTitle(normalizePromptTaskNumber(prompt.taskNumber));
	if (taskNumber) {
		taskGit.push(`- **Task**: ${taskNumber}`);
	}
	if (prompt.branch) {
		taskGit.push(`- **Branch**: ${prompt.branch}`);
	}
	if (taskGit.length > 0) {
		sections.push(`### ${t('chatMessage.taskAndGit')}\n${taskGit.join('\n')}`);
	}

	// ### Файлы контекста
	const files: string[] = [];
	if (context.promptContextReferences.length > 0) {
		files.push(`- **Context files**: ${context.promptContextReferences.join(' ')}`);
	}
	if (context.chatMemoryDirectory) {
		files.push(`- **Chat memory directory**: ${context.chatMemoryDirectory}`);
	}
	if (files.length > 0) {
		sections.push(`### ${t('chatMessage.contextFiles')}\n${files.join('\n')}`);
	}

	return sections.join('\n\n');
}
