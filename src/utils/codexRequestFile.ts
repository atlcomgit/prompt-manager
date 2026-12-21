import { translate } from '../i18n/translations.js';

/**
 * Имя файла запроса в папке промпта. Файл заменяется при каждом запуске из браузерного клиента
 * и остаётся на диске, потому что Codex читает его по пути уже после отправки сообщения.
 */
export const CODEX_REQUEST_FILE_NAME = 'task.md';

/**
 * Начало запроса используется генератором подписи в списке Codex до сохранения имени через API.
 * Первая строка совпадает с шапкой, включая пробелы и разделители. См. chatMessageBuilder.test.ts.
 */
export function buildCodexTitlePrefix(title: string, locale: string): string {
	// Если название само открывает блок Markdown, закроем его на следующей строке, не меняя первую.
	const opening = /^(`{3,})[^`]*$|^(~{3,})/.exec(title);
	const closing = opening ? '\n' + (opening[1] || opening[2]) : '';
	return `${title}${closing}\n\n${translate(locale, 'chatMessage.codexTitleHint')}\n\n`;
}

/**
 * В Web оставляет заголовок перед пояснением к файлу. У произвольного текста сохраняет исходный порядок.
 * Проверки в codexRequestFile.test.ts и chatMessageBuilder.test.ts.
 */
export function buildCodexRequestFileContent(text: string, locale: string): string {
	const intro = `${translate(locale, 'chatMessage.codexRequestFileIntro')}\n\n---\n\n`;
	const end = text.indexOf('\n');
	if (end <= 0) return intro + text;
	// Переносим только собственное пояснение. Первая строка сама по себе не признак запроса Prompt Manager.
	const prefix = buildCodexTitlePrefix(text.slice(0, end), locale);
	return text.startsWith(prefix) ? prefix + intro + text.slice(prefix.length) : intro + text;
}
