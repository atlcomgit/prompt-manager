import type { PromptChatTarget, PromptConfig } from '../types/prompt.js';
import { createDefaultPrompt } from '../types/prompt.js';
import { normalizeClaudeChatState } from './claudeChat.js';
import { normalizePromptTaskNumber } from './promptTitle.js';

/** Возвращает поддерживаемый чат либо Copilot; варианты и fallback проверяет tests/promptConfig.test.ts. */
export function normalizeChatTarget(value: unknown): PromptChatTarget {
	return value === 'kilo' || value === 'codex' || value === 'claude' || value === 'copilot' || value === 'opencode-cli'
		? value
		: 'copilot';
}

export interface NormalizedStoredPromptConfigResult {
	config: PromptConfig;
	shouldBackfillPromptUuid: boolean;
}

function normalizeTrackedBranchesByProject(value: unknown): Record<string, string> {
	if (!value || typeof value !== 'object' || Array.isArray(value)) {
		return {};
	}

	const result: Record<string, string> = {};
	for (const [project, branch] of Object.entries(value as Record<string, unknown>)) {
		const normalizedProject = project.trim();
		const normalizedBranch = typeof branch === 'string' ? branch.trim() : '';
		if (!normalizedProject || !normalizedBranch) {
			continue;
		}
		result[normalizedProject] = normalizedBranch;
	}

	return result;
}

/** Нормализует сохранённую конфигурацию и восстанавливает обязательные поля. См. promptConfig.test.ts. */
export function normalizeStoredPromptConfig(
	id: string,
	parsed: Partial<PromptConfig>,
	createPromptUuid: () => string,
): NormalizedStoredPromptConfigResult {
	const defaults = createDefaultPrompt(id);
	const rawPromptUuid = typeof parsed.promptUuid === 'string' ? parsed.promptUuid : '';
	const normalizedPromptUuid = rawPromptUuid.trim();
	const promptUuid = normalizedPromptUuid || createPromptUuid();

	const config: PromptConfig = {
		...defaults,
		...parsed,
		id,
		promptUuid,
		taskNumber: normalizePromptTaskNumber(parsed.taskNumber),
		chatTarget: normalizeChatTarget(parsed.chatTarget),
		autoStartChat: parsed.autoStartChat !== false,
		autoStartChatWithXdotool: parsed.autoStartChatWithXdotool === true,
		autoStartOpenCodeChat: parsed.autoStartOpenCodeChat === true,
		trackedBranchesByProject: normalizeTrackedBranchesByProject(parsed.trackedBranchesByProject),
		timeSpentOnTask: typeof parsed.timeSpentOnTask === 'number' ? parsed.timeSpentOnTask : 0,
		timeSpentUntracked: typeof parsed.timeSpentUntracked === 'number' ? parsed.timeSpentUntracked : 0,
		customGroupIds: Array.isArray(parsed.customGroupIds)
			? Array.from(new Set(
				parsed.customGroupIds
					.filter((value): value is string => typeof value === 'string')
					.map(value => value.trim())
					.filter(value => value.length > 0),
			))
			: [],
	};

	// Старые конфигурации не получают undefined-поле: память и сериализованный кэш должны совпадать.
	const claudeChat = normalizeClaudeChatState(parsed.claudeChat);
	if (claudeChat) { config.claudeChat = claudeChat; }
	else { delete config.claudeChat; }

	const normalizedChatRequestAutoCompleteAfter = Number(parsed.chatRequestAutoCompleteAfter);
	if (Number.isFinite(normalizedChatRequestAutoCompleteAfter) && normalizedChatRequestAutoCompleteAfter > 0) {
		config.chatRequestAutoCompleteAfter = normalizedChatRequestAutoCompleteAfter;
	} else {
		delete config.chatRequestAutoCompleteAfter;
	}

	return {
		config,
		shouldBackfillPromptUuid: promptUuid !== rawPromptUuid,
	};
}
