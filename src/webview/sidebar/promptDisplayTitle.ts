import type { PromptConfig } from '../../types/prompt';

/** Для сохранённой формы без названия скрываем только автоматически выделенное имя папки. */
export function getSidebarPromptTitle(prompt: Pick<PromptConfig, 'id' | 'title'>, untitled: string): string {
	return prompt.title?.trim() || (/^untitled(?:-\d+)?$/.test(prompt.id) ? untitled : prompt.id);
}
