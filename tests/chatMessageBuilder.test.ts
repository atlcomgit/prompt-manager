/**
 * Тесты для утилиты chatMessageBuilder — формирование Markdown-сообщения чата.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import MarkdownIt from 'markdown-it';
import { buildChatMessage } from '../src/utils/chatMessageBuilder.js';
import { buildCodexRequestFileContent } from '../src/utils/codexRequestFile.js';
import type { ChatMessageContext } from '../src/utils/chatMessageBuilder.js';
import type { Prompt } from '../src/types/prompt.js';
import { createDefaultPrompt } from '../src/types/prompt.js';

/** Создаёт минимальный контекст для тестов */
function makeContext(overrides?: Partial<ChatMessageContext>): ChatMessageContext {
	return {
		workspaceName: '',
		promptDirectory: '/workspace/.vscode/prompt-manager/test-prompt',
		promptFilePath: '/workspace/.vscode/prompt-manager/test-prompt/prompt.md',
		chatMemoryDirectory: '/workspace/.vscode/prompt-manager/chat-memory',
		promptContextReferences: [],
		instructionReferences: [],
		effectiveProjectNames: undefined,
		excludedProjectNames: [],
		...overrides,
	};
}

/** Создаёт промпт с нужными полями */
function makePrompt(overrides?: Partial<Prompt>): Prompt {
	return {
		...createDefaultPrompt(),
		id: 'test-prompt',
		title: 'Test prompt',
		content: 'Do something useful',
		...overrides,
	};
}

// ---- Тест: полный набор полей ----
test('buildChatMessage produces correct markdown with all fields populated', () => {
	const prompt = makePrompt({
		id: '71-template',
		title: 'Шаблон Markdown',
		taskNumber: '71',
		content: 'Реализуй шаблон',
		chatMode: 'agent',
		projects: ['prompt-manager'],
		languages: ['TypeScript'],
		frameworks: ['VS Code'],
		skills: ['grep-timeout'],
		mcpTools: ['mcp-server-1'],
		hooks: ['agent-finish-telegram'],
		model: 'copilot/claude-opus-4.6',
		branch: 'feature/chat-template',
	});
	const ctx = makeContext({
		promptContextReferences: ['#file:/workspace/README.md'],
		instructionReferences: ['#file:/workspace/.vscode/pm/chat-memory/pm.instructions.md'],
	});

	const result = buildChatMessage(prompt, ctx, 'ru');

	/* Заголовок */
	assert.ok(result.includes('# Задача № 71'), 'должен содержать заголовок с номером задачи');
	assert.ok(result.includes('\nШаблон Markdown\n'), 'title должен быть отдельной строкой под заголовком');

	/* Режим работы */
	assert.ok(result.includes('## Режим работы'), 'должна быть секция режима работы');
	assert.ok(result.includes('**Agent**'), 'должен указывать Agent');

	/* Проекты */
	assert.ok(result.includes('## Проекты'), 'должна быть секция проектов');
	assert.ok(result.includes('- prompt-manager'), 'должен перечислять проекты');

	/* Описание задачи (content plain text → обёрнут) */
	assert.ok(result.includes('## Описание задачи'), 'должна быть секция описания задачи');
	assert.ok(result.includes('Реализуй шаблон'), 'должен содержать текст промпта');

	/* Контекст */
	assert.ok(result.includes('## Контекст'), 'должна быть секция контекста');
	assert.ok(result.includes('### Метаданные промпта'), 'должна быть подсекция метаданных');
	assert.ok(result.includes('### Технологии'), 'должна быть подсекция технологий');
	assert.ok(result.includes('### Инструменты'), 'должна быть подсекция инструментов');
	assert.ok(
		result.includes('Считай их обязательными для этой задачи.'),
		'должна быть обязательная подсказка перед списком инструментов',
	);
	assert.ok(
		result.indexOf('Считай их обязательными для этой задачи.') < result.indexOf('- **Skills**: grep-timeout'),
		'обязательная подсказка должна идти перед списком инструментов',
	);
	assert.ok(result.includes('### Задача и Git'), 'должна быть подсекция задачи и git');
	assert.ok(result.includes('### Файлы контекста'), 'должна быть подсекция файлов контекста');

	/* Инструкции */
	assert.ok(result.includes('## Инструкции'), 'должна быть секция инструкций');
	assert.ok(
		result.includes('При реализации задачи учитывай инструкции из приложенных файлов:'),
		'должна быть пояснительная фраза',
	);
	assert.ok(result.includes('- #file:/workspace/.vscode/pm/chat-memory/pm.instructions.md'), 'должен перечислять файлы инструкций');
});

// ---- Тест: заголовок с taskNumber и без ----
test('buildChatMessage title with and without taskNumber', () => {
	const withTask = buildChatMessage(
		makePrompt({ title: 'My task', taskNumber: '42' }),
		makeContext(),
		'en',
	);
	assert.ok(withTask.startsWith('# Task № 42'), 'с taskNumber должен быть "Task № 42"');
	assert.ok(withTask.includes('\nMy task\n'), 'title отдельной строкой');

	const withoutTask = buildChatMessage(
		makePrompt({ title: 'My task', taskNumber: '' }),
		makeContext(),
		'en',
	);
	assert.ok(withoutTask.startsWith('# Task\n'), 'без taskNumber — "# Task"');
	assert.ok(withoutTask.includes('\nMy task\n'), 'title отдельной строкой');

	const taskOnly = buildChatMessage(
		makePrompt({ title: '', taskNumber: '99' }),
		makeContext(),
		'en',
	);
	assert.ok(taskOnly.startsWith('# Task № 99'), 'только taskNumber без title');
});

/** Для всех целей и режимов инструкция передаёт полную шапку, а метаданные сохраняют исходное название. */
test('buildChatMessage задаёт точное название чата для каждой цели в Agent и Plan', () => {
	// Выбранные проекты отличаются от имени окна. Разметка, регистр и пробелы входят в само название.
	const title = 'Исправить  `MyAPI` | **API** ' + 'я'.repeat(220);
	const ctx = makeContext({ workspaceName: ' My.App ', effectiveProjectNames: ['api', 'web'] });
	for (const chatTarget of ['copilot', 'codex', 'claude', 'kilo', 'opencode-cli'] as const) {
		for (const chatMode of ['agent', 'plan'] as const) {
			const prompt = makePrompt({ title, taskNumber: 'tRe-007', chatMode, chatTarget });
			const message = buildChatMessage(prompt, ctx, 'ru');
			// Только отдельный Codex использует первую строку запроса для подписи в списке чатов.
			const firstLine = chatTarget === 'codex' ? `MY.APP | tRe-007 | ${title}` : '# Задача № tRe-007';
			assert.equal(message.split('\n')[0], firstLine);
			assert.equal(message.split('## Название чата\n').length, 2);
			assert.match(message, /обязательно задай этому чату название/);
			assert.ok(message.includes(`\n\n\`\`\`\nMY.APP | tRe-007 | ${title}\n\`\`\`\n\n## Режим работы`));
			assert.ok(message.includes(`- **Prompt title**: ${title}\n`));
		}
	}
});

/** Первая строка совпадает в поле Codex и файле Web независимо от доступности локального App Server. */
test('buildChatMessage puts the exact Codex sidebar title before the task and service marker', () => {
	const markdown = new MarkdownIt();
	const marker = 'PMCODEX' + 'a'.repeat(32);
	for (const [workspaceName, taskNumber, title, expected] of [
		['ext', '001', 'Сохранить  API 🧪', 'EXT | 001 | Сохранить  API 🧪'],
		[' My.App ', '', 'Задача | API', 'MY.APP | Задача | API'],
		['', 'tRe-4', 'Название', 'tRe-4 | Название'],
		['', '', '~~~ts', '~~~ts'],
		['', '', '```', '```'],
		['', '', 'Первая\r\nвторая', 'Первая вторая'],
		['ext', '', '', 'EXT | test-prompt'],
	]) {
		for (const locale of ['ru', 'en']) {
			const prompt = makePrompt({ chatTarget: 'codex', title, taskNumber });
			const ctx = makeContext({ workspaceName, codexLaunchMarker: locale === 'ru' ? marker : undefined });
			const query = buildChatMessage(prompt, ctx, locale);
			const file = buildCodexRequestFileContent(query, locale);
			for (const text of [query, file]) {
				assert.equal(text.split('\n')[0], expected);
				assert.equal(text.split(marker).length - 1, ctx.codexLaunchMarker ? 1 : 0);
				assert.ok(text.includes(prompt.content));
				const tokens = markdown.parse(text, {});
				const sections = tokens.filter((_, index) => tokens[index - 1]?.type === 'heading_open').map(t => t.content);
				assert.ok(sections.includes(locale === 'ru' ? 'Название чата' : 'Chat title'));
				assert.ok(sections.includes(locale === 'ru' ? 'Режим работы' : 'Work mode'));
				assert.equal(sections.at(-1), locale === 'ru' ? 'Обязательное условие' : 'Mandatory condition');
			}
			assert.ok(file.includes(locale === 'ru' ? 'полный текст запроса пользователя' : 'full text of the user request'));
		}
	}
});

/** Подсказка для короткой подписи не заменяет первую строку, полное имя чата или метаданные задачи. */
test('buildChatMessage сохраняет проект и номер в краткой подписи только для длинного имени Codex', () => {
	const title = 'Проверить отправку уведомлений для транзакций';
	const full = 'DEMO-STORE | LAB-857 | ' + title;
	const short = 'DEMO-STORE | LAB-857 | Проверить…';
	const marker = 'PMCODEX' + 'a'.repeat(32);
	const ctx = makeContext({ workspaceName: 'Demo-Store', codexLaunchMarker: marker });
	for (const locale of ['ru', 'en']) {
		for (const chatMode of ['agent', 'plan'] as const) {
			const prompt = makePrompt({ title, taskNumber: 'LAB-857', chatMode, chatTarget: 'codex' });
			const query = buildChatMessage(prompt, ctx, locale);
			for (const text of [query, buildCodexRequestFileContent(query, locale)]) {
				assert.equal(text.split('\n')[0], full);
				assert.ok(text.indexOf(marker) > 0);
				assert.ok(text.slice(0, text.indexOf(marker)).includes(short));
				assert.equal(text.split(short).length, 2);
				assert.ok(text.includes('\n```\n' + full + '\n```\n'));
				assert.ok(text.includes('- **Prompt title**: ' + title + '\n'));
			}
			for (const chatTarget of ['copilot', 'kilo', 'claude', 'opencode-cli'] as const) {
				assert.ok(!buildChatMessage({ ...prompt, chatTarget }, ctx, locale).includes(short));
			}
		}
	}
});

/** Метка должна целиком помещаться в окно проверки файла даже при длинной первой строке. */
test('buildChatMessage помещает метку Codex перед повтором названия в Web', () => {
	const marker = 'PMCODEX' + 'a'.repeat(32);
	const ctx = makeContext({ workspaceName: 'demo-shop', codexLaunchMarker: marker });
	const prompt = makePrompt({ title: 'я'.repeat(16060), taskNumber: 'DEM-857', chatTarget: 'codex' });
	const query = buildChatMessage(prompt, ctx, 'ru');
	const file = buildCodexRequestFileContent(query, 'ru');
	assert.equal(file.split('\n')[0], 'DEMO-SHOP | DEM-857 | ' + prompt.title);
	assert.equal(file.split(marker).length, 2);
	assert.ok(Buffer.from(file).subarray(0, 64 * 1024).includes('\n' + marker + '\n'));
	assert.ok(file.indexOf(marker) < file.indexOf('# Задача'));
});

/** Проверяет структуру разобранного сообщения, включая названия, похожие на начало блока кода. */
test('buildChatMessage использует те же резервные подписи, что и шапка редактора', () => {
	// Текст внутри незакрытого блока тоже проходит проверку по подстроке, но не создаёт заголовков.
	const markdown = new MarkdownIt();
	for (const [workspaceName, taskNumber, title, id, expected] of [
		['ext', '', 'Без номера', 'old', 'EXT | Без номера'],
		['ext', '007', '', 'old', 'EXT | 007'],
		['ext', '', '', 'old', 'EXT | old'],
		['', '175', 'Название', 'old', '175 | Название'],
		['', '', '', '', 'New Prompt'],
		['', '', '```', '', '```'],
		['ext', '007', '```ts', 'old', 'EXT | 007 | ```ts'],
		['', '', '~~~~', 'old', '~~~~'],
		['ext', '', '  ~~~js', 'old', 'EXT | ~~~js'],
		['a\nb', '', 'First\r\n## Second', '', 'A B | First ## Second'],
		['ext', '', 'First\n~~~js', 'old', 'EXT | First ~~~js'],
		['ext', '007\n```', 'Example', 'old', 'EXT | 007 ``` | Example'],
	]) {
		const message = buildChatMessage(makePrompt({ id, title, taskNumber }), makeContext({ workspaceName }), 'en');
		assert.match(message, /## Chat title\n\nAt the start of the task, set the title of this chat/);
		const block = message.match(/\n(`{3}|~{3})\n([^\n]+)\n\1\n\n## Work mode/);
		assert.equal(block?.[2], expected);
		assert.notEqual(block?.[1], expected);
		const tokens = markdown.parse(message, {});
		const sections = tokens.filter((_, index) => tokens[index - 1]?.type === 'heading_open').map(t => t.content);
		assert.deepEqual(sections.slice(1, 3), ['Chat title', 'Work mode']);
		assert.equal(sections.at(-1), 'Mandatory condition');
		assert.deepEqual(tokens.filter(t => t.type === 'fence').map(t => t.content), [expected + '\n']);
	}
});

// ---- Тест: режим Agent vs Plan ----
test('buildChatMessage renders Agent and Plan mode sections correctly', () => {
	const agentResult = buildChatMessage(
		makePrompt({ chatMode: 'agent' }),
		makeContext(),
		'en',
	);
	assert.ok(agentResult.includes('## Work mode'), 'должна быть секция Work mode');
	assert.ok(agentResult.includes('**Agent**'), 'должен содержать Agent');
	assert.ok(
		agentResult.includes('Proceed with implementation immediately'),
		'должна быть директива Agent',
	);
	assert.ok(
		agentResult.endsWith('Follow all instructions from this message and all attached instruction files regardless of chat mode or chat target.'),
		'обязательное условие должно завершать Agent-сообщение',
	);

	const planResult = buildChatMessage(
		makePrompt({ chatMode: 'plan' }),
		makeContext(),
		'en',
	);
	assert.ok(planResult.includes('**Plan**'), 'должен содержать Plan');
	assert.ok(
		planResult.includes('Create a detailed implementation plan first'),
		'должна быть директива Plan',
	);
	assert.ok(
		planResult.endsWith('Follow all instructions from this message and all attached instruction files regardless of chat mode or chat target.'),
		'обязательное условие должно завершать Plan-сообщение',
	);
});

test('buildChatMessage renders excluded projects after visible projects with readonly guidance', () => {
	const result = buildChatMessage(
		makePrompt({
			projects: ['prompt-manager', 'legacy-admin'],
			content: 'Implement the dashboard changes',
		}),
		makeContext({
			effectiveProjectNames: ['prompt-manager'],
			excludedProjectNames: ['legacy-admin', 'ops-scripts'],
		}),
		'en',
	);

	assert.ok(result.includes('## Projects'), 'должна быть секция Projects');
	assert.ok(result.includes('## Excluded projects'), 'должна быть секция Excluded projects');
	assert.ok(result.includes('Use these projects as read-only context only.'), 'должна быть readonly-подсказка');
	assert.ok(result.indexOf('## Projects') < result.indexOf('## Excluded projects'), 'секция исключённых проектов должна идти после секции Projects');
	assert.ok(result.includes('- prompt-manager'), 'видимый проект должен остаться в Projects');
	assert.ok(result.includes('- legacy-admin'), 'исключённый проект должен попасть в отдельную секцию');
	assert.ok(result.includes('- ops-scripts'), 'все excluded projects должны перечисляться');
	assert.ok(!result.includes('## Excluded projects\n\n- prompt-manager'), 'видимый проект не должен дублироваться в excluded секции');
});

// ---- Тест: auto-detect markdown в content ----
test('buildChatMessage auto-detects markdown in content and skips wrapper', () => {
	const markdownContent = '# My custom heading\n\nSome detailed text';
	const result = buildChatMessage(
		makePrompt({ content: markdownContent }),
		makeContext(),
		'en',
	);
	/* Если content начинается с # — не оборачиваем в "## Task description" */
	assert.ok(!result.includes('## Task description'), 'не должна быть обёртка при markdown');
	assert.ok(result.includes('# My custom heading'), 'content должен быть вставлен как есть');
	assert.ok(result.includes('Some detailed text'), 'содержимое не должно быть потеряно');
});

test('buildChatMessage wraps plain text content in Task description section', () => {
	const plainContent = 'Implement feature X with condition Y';
	const result = buildChatMessage(
		makePrompt({ content: plainContent }),
		makeContext(),
		'en',
	);
	assert.ok(result.includes('## Task description'), 'plain text должен быть обёрнут');
	assert.ok(result.includes(plainContent), 'содержимое должно быть включено');
});

// ---- Тест: пустые поля пропускаются ----
test('buildChatMessage skips empty sections when data is missing', () => {
	const result = buildChatMessage(
		makePrompt({
			projects: [],
			languages: [],
			frameworks: [],
			skills: [],
			mcpTools: [],
			hooks: [],
			model: '',
			taskNumber: '',
			branch: '',
		}),
		makeContext({
			promptContextReferences: [],
			instructionReferences: [],
			chatMemoryDirectory: '',
		}),
		'en',
	);

	/* Пустые подсекции не должны отображаться */
	assert.ok(!result.includes('## Projects'), 'пустые проекты не отображаются');
	assert.ok(!result.includes('## Excluded projects'), 'пустая секция исключённых проектов не отображается');
	assert.ok(!result.includes('### Technologies'), 'пустые технологии не отображаются');
	assert.ok(!result.includes('### Tools'), 'пустые инструменты не отображаются');
	assert.ok(!result.includes('### Task and Git'), 'пустая задача/git не отображается');
	assert.ok(!result.includes('### Context files'), 'пустые файлы контекста не отображаются');
	assert.ok(!result.includes('## Instructions'), 'пустые инструкции не отображаются');
});

test('buildChatMessage skips preferred model for external chat targets', () => {
	const result = buildChatMessage(
		makePrompt({
			chatTarget: 'kilo',
			model: 'copilot/gpt-5.4',
		}),
		makeContext(),
		'en',
	);

	assert.ok(!result.includes('Preferred model'), 'внешние чаты не должны получать скрытую Copilot-модель');
	assert.ok(!result.includes('copilot/gpt-5.4'), 'значение модели не должно попадать во внешний чат');
});

test('buildChatMessage skips preferred model when the prompt keeps the current chat model', () => {
	const result = buildChatMessage(
		makePrompt({
			chatTarget: 'copilot',
			model: 'keep-current-model',
		}),
		makeContext(),
		'en',
	);

	assert.ok(!result.includes('Preferred model'), '«Не изменять» не должно добавлять Preferred model');
	assert.ok(!result.includes('keep-current-model'), 'sentinel-значение не должно попадать в сообщение чата');
});

// ---- Тест: отсутствие лишних секций при пустых данных ----
test('buildChatMessage with minimal prompt produces valid markdown', () => {
	const result = buildChatMessage(
		makePrompt({
			id: '',
			title: '',
			taskNumber: '',
			content: '',
			projects: [],
			languages: [],
			frameworks: [],
			skills: [],
			mcpTools: [],
			hooks: [],
			model: '',
			branch: '',
		}),
		makeContext({
			promptDirectory: '',
			promptFilePath: '',
			chatMemoryDirectory: '',
			promptContextReferences: [],
			instructionReferences: [],
		}),
		'en',
	);

	/* Должен содержать режим работы (всегда) */
	assert.ok(result.includes('## Work mode'), 'режим работы есть всегда');
	/* Не должен содержать пустых секций */
	assert.ok(!result.includes('## Projects'), 'нет секции проектов');
	assert.ok(!result.includes('## Context'), 'нет секции контекста при пустых данных');
});

// ---- Тест: локализация en vs ru ----
test('buildChatMessage localizes section headings for ru locale', () => {
	const result = buildChatMessage(
		makePrompt({
			taskNumber: '10',
			title: 'Test',
			projects: ['api'],
			languages: ['PHP'],
		}),
		makeContext(),
		'ru',
	);

	assert.ok(result.includes('# Задача № 10'), 'ru: заголовок "Задача № 10"');
	assert.ok(result.includes('## Режим работы'), 'ru: секция "Режим работы"');
	assert.ok(result.includes('## Проекты'), 'ru: секция "Проекты"');
	assert.ok(result.includes('## Контекст'), 'ru: секция "Контекст"');
	assert.ok(result.includes('### Технологии'), 'ru: подсекция "Технологии"');
	assert.ok(result.includes('### Метаданные промпта'), 'ru: подсекция "Метаданные промпта"');
});

test('buildChatMessage localizes section headings for en locale', () => {
	const result = buildChatMessage(
		makePrompt({
			taskNumber: '10',
			title: 'Test',
			projects: ['api'],
			languages: ['PHP'],
		}),
		makeContext(),
		'en',
	);

	assert.ok(result.includes('# Task № 10'), 'en: заголовок "Task № 10"');
	assert.ok(result.includes('## Work mode'), 'en: секция "Work mode"');
	assert.ok(result.includes('## Projects'), 'en: секция "Projects"');
	assert.ok(result.includes('## Context'), 'en: секция "Context"');
	assert.ok(result.includes('### Technologies'), 'en: подсекция "Technologies"');
	assert.ok(result.includes('### Prompt metadata'), 'en: подсекция "Prompt metadata"');
});

// ---- Тест: секция Инструкции ----
test('buildChatMessage renders Instructions section with attached files', () => {
	const refs = [
		'#file:/workspace/pm/instructions1.md',
		'#file:/workspace/pm/instructions2.md',
	];
	const result = buildChatMessage(
		makePrompt(),
		makeContext({ instructionReferences: refs }),
		'ru',
	);

	assert.ok(result.includes('## Инструкции'), 'должна быть секция инструкций');
	assert.ok(
		result.includes('При реализации задачи учитывай инструкции из приложенных файлов:'),
		'должна быть пояснительная фраза',
	);
	assert.ok(result.includes('- #file:/workspace/pm/instructions1.md'), 'первый файл в списке');
	assert.ok(result.includes('- #file:/workspace/pm/instructions2.md'), 'второй файл в списке');
});

test('buildChatMessage hides Instructions section when no instruction files', () => {
	const result = buildChatMessage(
		makePrompt(),
		makeContext({ instructionReferences: [] }),
		'ru',
	);
	assert.ok(!result.includes('## Инструкции'), 'секция инструкций не должна появляться');
});
