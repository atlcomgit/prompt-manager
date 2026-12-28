import { translate } from '../i18n/translations.js';
import { normalizeChatTitle, normalizePromptTaskNumber } from './promptTitle.js';

/**
 * Имя файла запроса в папке промпта. Файл заменяется при каждом запуске из браузерного клиента
 * и остаётся на диске, потому что Codex читает его по пути уже после отправки сообщения.
 */
export const CODEX_REQUEST_FILE_NAME = 'task.md';

/** Генератор Codex ориентируется на 36 знаков, а сам клиент сокращает имена длиннее 60. */
const SIDEBAR_HINT_LIMIT = 36;
const CLIENT_TITLE_LIMIT = 60;

/** Исходные поля шапки. Разделитель может встречаться и в имени папки, и в названии задачи. */
export interface CodexTitleParts {
	workspaceName: string;
	taskNumber: string;
}

/** Возвращает начало строки в пределах лимита клиента, не разделяя составные символы. */
function fitPrefix(text: string, limit: number): string {
	let prefix = '';
	for (const { segment } of new Intl.Segmenter().segment(text)) {
		if (prefix.length + segment.length > limit) break;
		prefix += segment;
	}
	return prefix;
}

/** Сначала резервирует место под номер. Если даже он не помещается, остаётся только полное имя. */
function sidebarHint(text: string, parts?: CodexTitleParts): string | undefined {
	const task = normalizeChatTitle(normalizePromptTaskNumber(parts?.taskNumber)).replace(/\s+/g, ' ');
	if (task) {
		if (task.length > SIDEBAR_HINT_LIMIT) return undefined;
		const workspace = normalizeChatTitle(parts?.workspaceName?.toUpperCase() ?? '').replace(/\s+/g, ' ');
		const key = workspace ? workspace + ' | ' + task : task;
		if (key.length === SIDEBAR_HINT_LIMIT) return key;
		if (key.length > SIDEBAR_HINT_LIMIT) {
			const suffix = '… | ' + task;
			const start = fitPrefix(workspace, SIDEBAR_HINT_LIMIT - suffix.length).trimEnd();
			return start ? start + suffix : task;
		}
		// Оставляем номер целиком, когда за разделителем уже нет места для названия.
		if (key.length + 3 >= SIDEBAR_HINT_LIMIT - 1) return key + '…';
	}
	// Сохраняем целые слова, а для длинного первого слова оставляем его начало.
	let prefix = fitPrefix(text, SIDEBAR_HINT_LIMIT - 1);
	const endOfWord = prefix.lastIndexOf(' ');
	if (text[prefix.length] !== ' ' && endOfWord > prefix.lastIndexOf(' | ') + 2) {
		prefix = prefix.slice(0, endOfWord);
	}
	return prefix.trimEnd().replace(/ \|$/, '') + '…';
}

/**
 * Два точных варианта подписи для длинного имени. В API всегда передаётся полная шапка.
 * Проверки в chatMessageBuilder.test.ts, codexRequestFile.test.ts и codexChatTitle.test.ts.
 */
export function codexSidebarTitles(title: string, parts?: CodexTitleParts): { hint?: string; clipped: string } | undefined {
	const text = title.replace(/\s+/g, ' ').trim();
	if (text.length <= CLIENT_TITLE_LIMIT) return undefined;

	// Повторяем сокращение самого клиента вместе с защитой границы суррогатной пары.
	const clipped = text.slice(0, CLIENT_TITLE_LIMIT - 1).replace(/[\ud800-\udbff]$/, '').trimEnd() + '…';

	return { hint: sidebarHint(text, parts), clipped };
}

/**
 * Начало запроса используется генератором подписи в списке Codex до сохранения имени через API.
 * Первая строка совпадает с шапкой, включая пробелы и разделители. См. chatMessageBuilder.test.ts.
 */
export function buildCodexTitlePrefix(title: string, locale: string, parts?: CodexTitleParts): string {
	// Если название само открывает блок Markdown, закроем его на следующей строке, не меняя первую.
	const opening = /^(`{3,})[^`]*$|^(~{3,})/.exec(title);
	const closing = opening ? '\n' + (opening[1] || opening[2]) : '';
	// Короткое имя служит подсказкой только для списка, если полная строка не помещается у клиента.
	const shortTitle = codexSidebarTitles(title, parts)?.hint;
	const hint = shortTitle
		? translate(locale, 'chatMessage.codexLongTitleHint').replace('{shortTitle}', () => shortTitle)
		: translate(locale, 'chatMessage.codexTitleHint');
	return `${title}${closing}\n\n${hint}\n\n`;
}

/**
 * В Web оставляет заголовок перед пояснением к файлу. У произвольного текста сохраняет исходный порядок.
 * Проверки в codexRequestFile.test.ts и chatMessageBuilder.test.ts.
 */
export function buildCodexRequestFileContent(text: string, locale: string, parts?: CodexTitleParts): string {
	const intro = `${translate(locale, 'chatMessage.codexRequestFileIntro')}\n\n---\n\n`;
	const end = text.indexOf('\n');
	if (end <= 0) return intro + text;
	// Переносим только собственное пояснение. Первая строка сама по себе не признак запроса Prompt Manager.
	const prefix = buildCodexTitlePrefix(text.slice(0, end), locale, parts);
	return text.startsWith(prefix) ? prefix + intro + text.slice(prefix.length) : intro + text;
}
