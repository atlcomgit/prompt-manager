import type { Prompt } from '../types/prompt.js';

/** При чтении JSON принимает и числовой номер, не преобразуя строку с ведущими нулями. См. promptConfig.test.ts. */
export function normalizePromptTaskNumber(value: unknown): string {
	if (typeof value === 'string') return value;
	return typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
}

/** Сохраняет пробелы, но исключает переносы и управляющие символы. См. copilotCodexSessionService.test.ts. */
export function normalizeChatTitle(title: string): string {
	return title.replace(/\r\n|[\x00-\x1f\x7f\u2028\u2029]/g, ' ').trim();
}

/**
 * Полный заголовок шапки и чата. Только имя рабочей области меняет регистр.
 * Пустые части и резервные подписи проверяют editorApp.test.tsx и chatMessageBuilder.test.ts.
 */
export function formatPromptHeaderTitle(
	prompt: Pick<Prompt, 'id' | 'taskNumber' | 'title'>,
	workspaceName: string | undefined,
	newPromptLabel = '',
): string {
	// При наличии номера пустое название не заменяем идентификатором папки.
	const label = [normalizePromptTaskNumber(prompt.taskNumber).trim(), prompt.title?.trim()].filter(Boolean).join(' | ')
		|| prompt.id?.trim() || newPromptLabel;
	if (!label) return '';

	// Импортированные значения и имена папок должны оставаться одной строкой в Markdown и /rename.
	return normalizeChatTitle([workspaceName?.trim().toUpperCase(), label].filter(Boolean).join(' | '));
}
