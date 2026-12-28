import test from 'node:test';
import assert from 'node:assert/strict';
import {
	buildCodexRequestFileContent, buildCodexTitlePrefix, codexSidebarTitles, CODEX_REQUEST_FILE_NAME,
} from '../src/utils/codexRequestFile.js';

/** До границы клиента показывается только полная шапка. Длинное имя сохраняет префикс и исходные пробелы. */
test('Codex title keeps the exact first line at the 60 character boundary', () => {
	const prefix = 'DEMO-STORE | LAB-007 | ';
	const title = prefix + 'я'.repeat(60 - prefix.length);
	assert.equal(codexSidebarTitles(title), undefined);
	assert.equal(codexSidebarTitles('BOX | QA-813 | Проверить бланк отчёта'), undefined);
	const long = title + 'я';
	const variants = codexSidebarTitles(long);
	assert.ok(variants);
	assert.equal(variants.clipped, long.slice(0, 59) + '…');
	assert.equal(variants.hint, long.slice(0, 35) + '…');
	const spaced = long.replace(' | ', '   |  ');
	assert.deepEqual(codexSidebarTitles(spaced), variants);
	assert.equal(buildCodexTitlePrefix(spaced, 'ru').split('\n')[0], spaced);
});

/** Номер берётся из отдельного поля даже при разделителях внутри имени области или названия. */
test('Codex title сохраняет номер на границе 36 символов и сокращает только область', () => {
	const workspace = 'DEMO-SUBSCRIPTIONS-SERVICE';
	for (const taskNumber of ['DEM-857', 'DEM-858']) {
		for (const [workspaceName, expected] of [
			[workspace.slice(0, -1), workspace.slice(0, -1) + ' | ' + taskNumber + '…'],
			[workspace, workspace + ' | ' + taskNumber],
			[workspace + '-WEB', workspace.slice(0, -1) + '… | ' + taskNumber],
			['DEMO | ' + 'X'.repeat(17) + '👩‍💻-TEAM', 'DEMO | ' + 'X'.repeat(17) + '… | ' + taskNumber],
		]) {
			const full = workspaceName + ' | ' + taskNumber + ' | Виджет | ' + 'я'.repeat(50);
			const parts = { workspaceName, taskNumber };
			assert.equal(codexSidebarTitles(full, parts)?.hint, expected);
			assert.ok(expected.length <= 36);
			assert.equal(buildCodexTitlePrefix(full, 'ru', parts).split('\n')[0], full);
		}
	}
});

/** Когда отдельно взятый номер не помещается, генератор получает только полное имя. */
test('Codex title не предлагает обрезанный номер даже без места для рабочей области', () => {
	for (const length of [35, 36, 37]) {
		const taskNumber = '0'.repeat(length - 1) + '7';
		const parts = { workspaceName: 'demo', taskNumber };
		const full = 'DEMO | ' + taskNumber + ' | ' + 'я'.repeat(50);
		const variants = codexSidebarTitles(full, parts);
		assert.equal(variants?.hint, length <= 36 ? taskNumber : undefined);
		assert.equal(variants?.clipped, full.slice(0, 59) + '…');
		assert.equal(buildCodexTitlePrefix(full, 'ru', parts).includes('короткая подпись'), length <= 36);
	}
});

/** Подсказка не обрывает составной эмодзи и не интерпретирует служебные символы замены. */
test('Codex title keeps graphemes and literal characters in the short label', () => {
	const prefix = 'EXT | 007 | $&';
	const start = prefix + 'a'.repeat(34 - prefix.length);
	const long = start + '👩‍💻' + 'а'.repeat(40);
	assert.equal(codexSidebarTitles(long)?.hint, start + '…');
	assert.ok(buildCodexTitlePrefix(long, 'en').includes('“' + start + '…”'));
});

/** Имя файла фиксировано: по нему пользователь узнаёт вложение в панели Codex. */
test('Codex request file has a stable Markdown name', () => {
	assert.equal(CODEX_REQUEST_FILE_NAME, 'task.md');
});

/** Текст задачи попадает в файл без изменений, включая пробелы, переводы строк и символы Unicode. */
test('Codex request file keeps the full request text unchanged after the explanation', () => {
	for (const text of ['', 'Короткий запрос', '  # Заголовок\r\n\r\n**MD** <tag> & + % # 😀\n\n', 'я'.repeat(30000)]) {
		const content = buildCodexRequestFileContent(text, 'ru');
		assert.ok(content.endsWith(`\n\n---\n\n${text}`));
		assert.match(content.split('\n')[0], /полный текст запроса пользователя/);
	}
});

/** Пояснение для модели следует языку интерфейса; неизвестный язык получает английский текст. */
test('Codex request file explanation follows the interface language', () => {
	const russian = buildCodexRequestFileContent('Task', 'ru-RU').split('\n')[0];
	const english = buildCodexRequestFileContent('Task', 'en').split('\n')[0];
	assert.match(russian, /Выполни изложенный ниже запрос/);
	assert.match(english, /Carry out the request below/);
	assert.equal(buildCodexRequestFileContent('Task', 'de').split('\n')[0], english);
});
