import test from 'node:test';
import assert from 'node:assert/strict';

import {
	buildStatisticsActualExportRows,
	buildStatisticsWordSection,
	buildStatisticsMarkdownWithReport,
	calculateStatisticsExportTargetHours,
	getStatisticsStatusPercent,
	summarizePromptReport,
} from '../src/utils/statisticsExport.js';
import {
	buildStatisticsExportHtmlDocument,
	buildStatisticsExportHtmlPreview,
	buildStatisticsExportMarkdownDocument,
} from '../src/utils/statisticsDocumentTemplate.js';

test('calculateStatisticsExportTargetHours uses fallback when period is not selected', () => {
	assert.equal(calculateStatisticsExportTargetHours({ dateFrom: null, dateTo: null }), 165);
});

test('calculateStatisticsExportTargetHours returns 165 for one full calendar month', () => {
	assert.equal(calculateStatisticsExportTargetHours({ dateFrom: '2026-03-01', dateTo: '2026-03-31' }), 165);
});

test('calculateStatisticsExportTargetHours multiplies 165 by count of full months in range', () => {
	assert.equal(calculateStatisticsExportTargetHours({ dateFrom: '2026-02-01', dateTo: '2026-03-31' }), 330);
});

test('calculateStatisticsExportTargetHours uses working days times eight for arbitrary range', () => {
	assert.equal(calculateStatisticsExportTargetHours({ dateFrom: '2026-03-02', dateTo: '2026-03-06' }), 40);
});

/** Verify that actual export rows preserve fractional tracked hours without scaling. */
test('buildStatisticsActualExportRows converts tracked milliseconds to fractional hours', () => {
	const rows = buildStatisticsActualExportRows([
		{
			taskNumber: '161',
			title: 'Фактические часы',
			totalTime: 90 * 60 * 1000,
			status: 'completed',
			reportSummary: 'Готово.',
		},
	]);

	assert.deepEqual(rows, [{
		taskNumber: '161',
		title: 'Фактические часы',
		hours: 1.5,
		status: 'completed',
		reportSummary: 'Готово.',
	}]);
});

test('summarizePromptReport strips html and limits output length', () => {
	const summary = summarizePromptReport('<p><strong>Сделано:</strong> Исправлен экспорт <br/> и добавлен чекбокс.</p>');
	assert.equal(summary, 'Исправлен экспорт и добавлен чекбокс.');
	assert.ok(summary.length <= 500);
});

test('summarizePromptReport extracts only the done section without repeating its title', () => {
	const summary = summarizePromptReport([
		'- **Что сделано**.',
		'  Добавлен GET /hello и обновлен экспорт.',
		'- **Как протестировать**.',
		'  Открыть страницу и проверить ответ.',
	].join('\n'));

	assert.equal(summary, 'Добавлен GET /hello и обновлен экспорт.');
	assert.ok(!summary.includes('Что сделано'));
	assert.ok(!summary.includes('Как протестировать'));
});

/** Проверяет, что из отчёта по единому шаблону `➡ **…**` берётся только раздел «Что сделано». */
test('summarizePromptReport extracts only the done section of the arrow report template', () => {
	const summary = summarizePromptReport([
		'➡ **Отчет**',
		'',
		'TASK-1. Добавлен общий переключатель уведомлений. Рассылка выключена.',
		'',
		'➡ **Проекты**',
		'',
		'`api`, `web`.',
		'',
		'➡ **Environment**',
		'',
		'`notifications_enabled` управляет отправкой писем. Значение по умолчанию — `false`.',
		'',
		'➡ **Что сделано**',
		'',
		'- На странице «Параметры» появился переключатель «Отправлять уведомления».',
		'- Выкладка завершилась успешно. [Журнал выкладки](https://example.com/jobs/1)',
		'',
		'➡ **Как протестировать**',
		'',
		'1. Откройте страницу параметров.',
		'',
		'➡ **Далее**',
		'',
		'Дополнительных действий по задаче нет.',
	].join('\n'));

	assert.equal(
		summary,
		'На странице «Параметры» появился переключатель «Отправлять уведомления». - '
			+ 'Выкладка завершилась успешно. Журнал выкладки',
	);
});

/** Проверяет английский шаблон и HTML-отчёт с теми же метками разделов. */
test('summarizePromptReport supports the English template and HTML report headings', () => {
	const englishSummary = summarizePromptReport([
		'➡ **Report**',
		'Result for TASK-2.',
		'➡ **What changed**',
		'Added a notification switch.',
		'➡ **How to test**',
		'Open the settings page.',
	].join('\n'));
	const htmlSummary = summarizePromptReport(
		'<p>➡ <strong>Проекты</strong></p><p>api</p>'
			+ '<p>➡ <strong>Что сделано</strong></p><ul><li>Добавлен переключатель.</li></ul>'
			+ '<p>➡ <strong>Как протестировать</strong></p><p>Открыть страницу.</p>',
	);

	assert.equal(englishSummary, 'Added a notification switch.');
	assert.equal(htmlSummary, 'Добавлен переключатель.');
});

/** Проверяет границы раздела для обычных и Markdown-заголовков без метки шаблона. */
test('summarizePromptReport stops the done section at the next report section only', () => {
	const plainSummary = summarizePromptReport([
		'Что сделано',
		'Примеры страниц обновлены.',
		'Сделано много правок в экспорте.',
		'Далее',
		'Дополнительных действий нет.',
	].join('\n'));
	const markdownSummary = summarizePromptReport([
		'## Что сделано',
		'### Backend',
		'Добавлен параметр.',
		'## Проверка',
		'Запустить тесты.',
	].join('\n'));

	assert.equal(plainSummary, 'Примеры страниц обновлены. Сделано много правок в экспорте.');
	assert.equal(markdownSummary, 'Backend Добавлен параметр.');
});

/** Проверяет заголовки «Что сделано» с уточнением по проектам и приоритет заголовка шаблона. */
test('summarizePromptReport keeps clarified done headings and prefers the template done section', () => {
	const projectSummary = summarizePromptReport([
		'Отчет по TASK-4.',
		'Что сделано в api:',
		'- Добавлен параметр.',
		'Что сделано в web:',
		'- Добавлен переключатель.',
		'Как протестировать в web:',
		'Открыть страницу.',
	].join('\n'));
	const templateSummary = summarizePromptReport([
		'➡ **Отчет**',
		'Сделано в рамках релиза:',
		'Выкладка на тестовый стенд.',
		'➡ **Что сделано**',
		'Проверен ответ сервиса.',
		'Сделано 20.11:',
		'- Добавлен расчёт комиссии.',
		'➡ **Далее**',
		'Действий нет.',
	].join('\n'));

	assert.equal(projectSummary, 'в api: - Добавлен параметр. Что сделано в web: - Добавлен переключатель.');
	assert.equal(templateSummary, 'Проверен ответ сервиса. Сделано 20.11: - Добавлен расчёт комиссии.');
});

/** Проверяет, что пустой раздел и шаблонный отчёт без раздела не подменяются остальными разделами. */
test('summarizePromptReport returns an empty summary for an empty done section', () => {
	const emptySectionSummary = summarizePromptReport([
		'➡ **Отчет**',
		'Результат работы по задаче TASK-3.',
		'➡ **Что сделано**',
		'➡ **Как протестировать**',
		'Открыть страницу.',
	].join('\n'));
	const missingSectionSummary = summarizePromptReport([
		'➡ **Отчет**',
		'Состояние на 24.10: функционал готов.',
		'➡ **Проекты**',
		'api',
	].join('\n'));

	assert.equal(emptySectionSummary, '');
	assert.equal(missingSectionSummary, '');
});

/** Проверяет, что строки, похожие на заголовки, не обрывают раздел «Что сделано». */
test('summarizePromptReport keeps heading-like content lines inside the done section', () => {
	const templateSummary = summarizePromptReport([
		'➡ **Что сделано**',
		'Добавлен экспорт.',
		'Далее, при открытии страницы:',
		'- выводится таблица.',
		'➡ **Далее**',
		'Действий нет.',
	].join('\n'));
	const numberedSummary = summarizePromptReport([
		'Что сделано',
		'Добавлен экспорт.',
		'1. Примеры:',
		'- запрос А.',
		'Как протестировать',
		'Открыть страницу.',
	].join('\n'));

	assert.equal(templateSummary, 'Добавлен экспорт. Далее, при открытии страницы: - выводится таблица.');
	assert.equal(numberedSummary, 'Добавлен экспорт. 1. Примеры: - запрос А.');
});

test('summarizePromptReport truncates long content with ellipsis', () => {
	const summary = summarizePromptReport('a'.repeat(560));
	assert.equal(summary.length, 500);
	assert.ok(summary.endsWith('…'));
});

test('getStatisticsStatusPercent maps prompt statuses to requested percentages', () => {
	assert.equal(getStatisticsStatusPercent('draft'), 10);
	assert.equal(getStatisticsStatusPercent('closed'), 100);
	assert.equal(getStatisticsStatusPercent('in-progress'), 50);
	assert.equal(getStatisticsStatusPercent('stopped'), 60);
	assert.equal(getStatisticsStatusPercent('cancelled'), 0);
	assert.equal(getStatisticsStatusPercent('completed'), 70);
	assert.equal(getStatisticsStatusPercent('report'), 80);
	assert.equal(getStatisticsStatusPercent('review'), 90);
});

test('buildStatisticsMarkdownWithReport renders task blocks with summary and status percent', () => {
	const markdown = buildStatisticsMarkdownWithReport([
		{
			taskNumber: '123',
			title: 'Исправить экспорт',
			hours: 15,
			reportSummary: 'Добавлен новый формат markdown.',
			status: 'review',
		},
		{
			taskNumber: '',
			title: 'Подготовить отчёт',
			hours: 5,
			reportSummary: '',
			status: 'cancelled',
		},
	], 165, 1743, 'ru');

	assert.match(markdown, /Номер задачи: 123/);
	assert.match(markdown, /Название: Исправить экспорт/);
	assert.match(markdown, /Часы: 15/);
	assert.match(markdown, /Сумма:/);
	assert.match(markdown, /Что сделано: Добавлен новый формат markdown\./);
	assert.match(markdown, /Статус: 90%/);
	assert.match(markdown, /Ставка часа:/);
	assert.match(markdown, /Итоговая сумма:/);
	assert.match(markdown, /## Word/);
	assert.match(markdown, /№\tНомер задачи: Название\tКоличество часов\tч\.\tСтоимость часа\tСумма/);
	assert.match(markdown, /Номер задачи: —/);
	assert.match(markdown, /Статус: 0%/);
	assert.ok(!markdown.includes('| № задачи |'));
});

test('buildStatisticsWordSection renders tab-separated rows for Word tables', () => {
	const section = buildStatisticsWordSection([
		{
			taskNumber: '52',
			title: 'Добавить часы и ставку в экспорт',
			hours: 12,
		},
		{
			taskNumber: '',
			title: 'Подготовить отчёт',
			hours: 5.5,
		},
	], 1743, 'ru');

	const lines = section.split('\n');
	assert.equal(lines[0], '## Word');
	assert.equal(lines[2], '№\tНомер задачи: Название\tКоличество часов\tч.\tСтоимость часа\tСумма');
	assert.equal(lines[3], '1\t52: Добавить часы и ставку в экспорт\t12\tч.\t1743\t20916');
	assert.equal(lines[4], '2\t—: Подготовить отчёт\t5,50\tч.\t1743\t9586,50');
});

test('buildStatisticsWordSection hides cost columns when hourly rate data should be omitted', () => {
	const section = buildStatisticsWordSection([
		{
			taskNumber: '52',
			title: 'Добавить часы без стоимости',
			hours: 12,
		},
	], 1743, 'ru', { showHours: true, showCost: false });

	const lines = section.split('\n');
	assert.equal(lines[2], '№\tНомер задачи: Название\tКоличество часов\tч.');
	assert.equal(lines[3], '1\t52: Добавить часы без стоимости\t12\tч.');
	assert.ok(!section.includes('Стоимость часа'));
	assert.ok(!section.includes('Сумма'));
});

test('buildStatisticsMarkdownWithReport omits hours and cost data when both are hidden', () => {
	const markdown = buildStatisticsMarkdownWithReport([
		{
			taskNumber: '123',
			title: 'Исправить экспорт',
			hours: 15,
			reportSummary: 'Добавлен новый формат markdown.',
			status: 'review',
		},
	], 0, 1743, 'ru', { showHours: false, showCost: false });

	assert.match(markdown, /Номер задачи: 123/);
	assert.match(markdown, /Название: Исправить экспорт/);
	assert.match(markdown, /Что сделано: Добавлен новый формат markdown\./);
	assert.match(markdown, /Статус: 90%/);
	assert.ok(!markdown.includes('Итого часов'));
	assert.ok(!markdown.includes('Ставка часа'));
	assert.ok(!markdown.includes('Итоговая сумма'));
	assert.ok(!markdown.includes('Часы:'));
	assert.ok(!markdown.includes('Сумма:'));
	assert.ok(!markdown.includes('Количество часов'));
	assert.ok(!markdown.includes('Стоимость часа'));
});

test('buildStatisticsExportHtmlDocument and preview share the same document shell', () => {
	const rows = [
		{
			taskNumber: '55',
			title: 'Выровнять превью документов',
			hours: 12,
			reportSummary: 'Сделан единый HTML-шаблон для preview и export.',
		},
	];

	const fullHtml = buildStatisticsExportHtmlDocument(rows, 12, 'ru', true, 1743);
	const previewHtml = buildStatisticsExportHtmlPreview(rows, 12, 'ru', true, 1743);

	assert.match(fullHtml, /pm-stats-export-page/);
	assert.match(fullHtml, /Отчёт по статистике/);
	assert.match(fullHtml, /Выровнять превью документов/);
	assert.match(fullHtml, /20.?916/);
	assert.match(previewHtml, /pm-stats-export-page/);
	assert.match(previewHtml, /pm-stats-export-table/);
	assert.match(previewHtml, /Prompt Manager/);
	assert.ok(previewHtml.includes('Сделан единый HTML-шаблон для preview и export.'));
	assert.ok(fullHtml.includes('<style>'));
	assert.ok(previewHtml.includes('<style>'));
});

test('buildStatisticsExportHtmlDocument hides money columns and summary when hourly rate is zero', () => {
	const html = buildStatisticsExportHtmlDocument([
		{
			taskNumber: '55',
			title: 'Выровнять превью документов',
			hours: 12,
			reportSummary: 'Сделан единый HTML-шаблон для preview и export.',
		},
	], 12, 'ru', true, 0);

	assert.match(html, /Итого часов/);
	assert.ok(!html.includes('Ставка часа'));
	assert.ok(!html.includes('Итоговая сумма'));
	assert.ok(!html.includes('<th class="pm-stats-export-col-amount-head">'));
	assert.ok(!html.includes('<td class="pm-stats-export-col-amount">'));
});

test('buildStatisticsExportMarkdownDocument renders compact markdown export without summaries', () => {
	const markdown = buildStatisticsExportMarkdownDocument([
		{
			taskNumber: '77',
			title: 'Подготовить шаблон таблиц',
			hours: 8,
		},
	], 8, 'ru', false, 1743);

	assert.match(markdown, /# Отчёт по статистике/);
	assert.match(markdown, /\| № задачи/);
	assert.match(markdown, /Подготовить шаблон таблиц/);
	assert.match(markdown, /## Word/);
	assert.match(markdown, /13944/);
	assert.ok(!markdown.includes('Что сделано:'));
	assert.ok(markdown.endsWith('\n'));
});

test('buildStatisticsExportMarkdownDocument hides hours and cost sections when total hours are zero', () => {
	const markdown = buildStatisticsExportMarkdownDocument([
		{
			taskNumber: '77',
			title: 'Подготовить шаблон таблиц',
			hours: 0,
		},
	], 0, 'ru', false, 1743);

	assert.match(markdown, /# Отчёт по статистике/);
	assert.match(markdown, /\|\s+№ задачи\s+\|\s+Название\s+\|/);
	assert.ok(!markdown.includes('Итого часов'));
	assert.ok(!markdown.includes('Ставка часа'));
	assert.ok(!markdown.includes('Итоговая сумма'));
	assert.ok(!markdown.includes('Количество часов'));
	assert.ok(!markdown.includes('Стоимость часа'));
	assert.ok(!markdown.includes('Подготовить шаблон таблиц |    0'));
	assert.ok(markdown.endsWith('\n'));
});

/** Verify actual-hour metadata and period text in compact Markdown exports. */
test('buildStatisticsExportMarkdownDocument shows selected period and actual hours subtitle', () => {
	const markdown = buildStatisticsExportMarkdownDocument([
		{
			taskNumber: '161',
			title: 'Проверить фактические часы',
			hours: 0.25,
		},
	], 0.25, 'ru', false, 1743, {
		showHours: true,
		showCost: false,
		hoursMode: 'actual',
		period: { dateFrom: '2026-07-01', dateTo: '2026-07-31' },
	});

	assert.match(markdown, /> Сводный отчёт за период .* по фактически учтённому времени: 0,25 часов\./);
	assert.match(markdown, /- Период: /);
	assert.match(markdown, /- Режим часов: фактические часы/);
	assert.match(markdown, /\| 161/);
	assert.match(markdown, /0,25/);
});

/** Verify period metadata remains visible when detailed report summaries are enabled. */
test('buildStatisticsMarkdownWithReport keeps period metadata when report summaries are included', () => {
	const markdown = buildStatisticsExportMarkdownDocument([
		{
			taskNumber: '161',
			title: 'Проверить Markdown с отчётом',
			hours: 8,
			reportSummary: 'Добавлена проверка периода.',
			status: 'review',
		},
	], 8, 'ru', true, 0, {
		showHours: true,
		showCost: false,
		hoursMode: 'scaled',
		period: { dateFrom: '2026-07-01', dateTo: '2026-07-02' },
	});

	assert.match(markdown, /> Сводный отчёт за период .* с пропорциональным распределением до 8 часов\./);
	assert.match(markdown, /- Период: /);
	assert.match(markdown, /- Режим часов: масштабирование/);
	assert.match(markdown, /Что сделано: Добавлена проверка периода\./);
});

/** Verify period metadata and HTML escaping in the shared browser preview. */
test('buildStatisticsExportHtmlPreview shows selected period and escapes row text', () => {
	const html = buildStatisticsExportHtmlPreview([
		{
			taskNumber: '161',
			title: '<script>alert(1)</script>',
			hours: 1.5,
			reportSummary: '<b>Готово</b>',
		},
	], 1.5, 'ru', true, 0, {
		showHours: true,
		showCost: false,
		hoursMode: 'actual',
		period: { dateFrom: '2026-07-01', dateTo: '2026-07-31' },
	});

	assert.match(html, /Период/);
	assert.match(html, /Фактические/);
	assert.match(html, /фактически учтённому времени: 1,50 часов/);
	assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
	assert.ok(html.includes('&lt;b&gt;Готово&lt;/b&gt;'));
	assert.ok(!html.includes('<script>alert(1)</script>'));
});

/** Verify that every HTML metadata card can shrink and wrap long localized values. */
test('buildStatisticsExportHtmlPreview keeps long metadata values inside cards', () => {
	const html = buildStatisticsExportHtmlPreview([
		{
			taskNumber: '161',
			title: 'Проверить карточки метаданных',
			hours: 123456789.25,
		},
	], 123456789.25, 'ru', false, 987654321.75, {
		showHours: true,
		showCost: true,
		hoursMode: 'scaled',
		period: { dateFrom: '2026-01-01', dateTo: '2026-12-31' },
	});

	assert.match(html, /grid-template-columns: repeat\(auto-fit, minmax\(min\(220px, 100%\), 1fr\)\)/);
	assert.match(html, /\.pm-stats-export-meta-card\s*\{[^}]*min-width: 0/s);
	assert.match(html, /\.pm-stats-export-meta-label\s*\{[^}]*overflow-wrap: anywhere/s);
	assert.match(html, /\.pm-stats-export-meta-value\s*\{[^}]*font-size: 19px/s);
	assert.match(html, /\.pm-stats-export-meta-value\s*\{[^}]*overflow-wrap: anywhere/s);
	assert.match(html, /\.pm-stats-export-meta-value\s*\{[^}]*word-break: break-word/s);
	assert.match(html, /Масштабирование/);
	assert.match(html, /Период/);
	assert.match(html, /Ставка часа/);
	assert.match(html, /Итоговая сумма/);
});
