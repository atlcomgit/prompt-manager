import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CodexChatTitleService, createCodexChatMarker } from '../src/services/codexChatTitleService.js';
import type { CodexRequest } from '../src/services/codexAppServer.js';

/** Фиктивная карточка от thread/list со служебной разметкой VS Code. */
function fixture(title = 'EXT | 007 | Проверить  форму') {
	const marker = createCodexChatMarker();
	const launch = { marker, title, startedAt: Date.now(), roots: ['/testing/project'] };
	const thread = {
		id: '11111111-1111-4111-8111-111111111111', name: 'Автоматическая подпись',
		createdAt: Math.floor(launch.startedAt / 1000), source: 'vscode', cwd: launch.roots[0],
		preview: '## Запрос\n\\# Задача\\\n' + marker + '\\\n\\## Режим работы',
	};
	return { thread, launch };
}

/** Обработчик видит только тестовые карточки и не запускает CLI, модели и рабочие хранилища. */
async function checkTitles(
	request: CodexRequest, check: (service: CodexChatTitleService, warnings: string[]) => Promise<void>,
): Promise<void> {
	const root = await mkdtemp(join(tmpdir(), 'testing-codex-titles-'));
	const warnings: string[] = [];
	const service = new CodexChatTitleService(root, 'unused', message => warnings.push(message), run => run(request));
	try { await check(service, warnings); }
	finally { service.dispose(); await rm(root, { force: true, recursive: true }); }
}

/** Проверяет реальный порядок запроса, ручную отправку, отсутствие повторной передачи текста и проверку записи. */
test('Codex title waits for its own marker and verifies the persisted name', async () => {
	const { launch, thread } = fixture();
	const calls: string[] = [];
	let draft = true;
	await checkTitles(async (method, params) => {
		calls.push(method);
		if (method === 'thread/list') return { data: draft ? [] : [thread] };
		if (method === 'thread/read') {
			assert.deepEqual(params, { threadId: thread.id, includeTurns: false });
			return { thread };
		}
		assert.equal(method, 'thread/name/set');
		assert.deepEqual(params, { threadId: thread.id, name: launch.title });
		thread.name = launch.title;
		return {};
	}, async (service, warnings) => {
		service.track(launch);
		await service.refresh();
		assert.deepEqual(calls, ['thread/list']);
		draft = false;
		await service.refresh();
		await service.refresh();
		assert.deepEqual(calls, ['thread/list', 'thread/list', 'thread/read', 'thread/name/set', 'thread/read']);
		assert.deepEqual(warnings, []);
	});
});

/** Копия истории, другой проект, чужой клиент и неоднозначное совпадение исключены до записи. */
test('Codex title ignores other threads even when their preview contains the launch marker', async () => {
	const { launch, thread } = fixture();
	const writes: object[] = [];
	const candidates = [
		{ ...thread, source: 'cli' }, { ...thread, cwd: '/testing/other' },
		{ ...thread, createdAt: thread.createdAt - 1 }, { ...thread, forkedFromId: thread.id },
		{ ...thread, parentThreadId: thread.id }, { ...thread, sessionId: 'other' },
		{ ...thread, preview: 'Quoted ' + launch.marker }, { ...thread, preview: launch.marker + 'extra' },
	];
	await checkTitles(async (method, params) => {
		if (method === 'thread/list') return { data: candidates };
		writes.push(params);
	}, async service => {
		service.track(launch);
		await service.refresh();
		candidates.push(thread, { ...thread, id: '22222222-2222-4222-8222-222222222222' });
		await service.refresh();
		assert.deepEqual(writes, []);
	});
});

/** В Web первый запрос содержит ссылку на task.md. Отказ или замена файла не дают права переименовать чат. */
test('Codex title verifies the exact first file and its current launch marker in Web', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'testing-codex-file-'));
	const requestFile = join(directory, 'task.md');
	try {
		for (const scenario of ['attached', 'replaced', 'different', 'quoted']) {
			const { launch, thread } = fixture();
			const first = scenario === 'different' ? requestFile + '.copy' : requestFile;
			thread.preview = '# Files mentioned by the user:\n\n## task.md: ' + first + '\n\n## My request for Codex:\n';
			if (scenario === 'quoted') thread.preview = 'Quote\n' + thread.preview;
			await writeFile(requestFile, 'intro\n\n' + (scenario === 'replaced' ? createCodexChatMarker() : launch.marker) + '\n');
			const names: string[] = [];
			await checkTitles(async method => {
				if (method === 'thread/list') return { data: [thread] };
				if (method === 'thread/read') return { thread };
				names.push(thread.id);
				thread.name = launch.title;
			}, async service => {
				service.track({ ...launch, requestFile });
				await service.refresh();
				assert.deepEqual(names, scenario === 'attached' ? [thread.id] : []);
			});
		}
	} finally { await rm(directory, { recursive: true, force: true }); }
});

/** Если клиент ещё формирует автозаголовок, он получает возможность завершить запись первым. */
test('Codex title waits for automatic naming and ignores other index entries', async () => {
	const { launch, thread } = fixture('EXT | 007 | ' + 'я'.repeat(90));
	const folder = await mkdtemp(join(tmpdir(), 'testing-title-index-'));
	const file = join(folder, 'session_index.jsonl');
	const other = '{"id":"other"}\n';
	const own = JSON.stringify({ id: thread.id }) + '\n';
	let writes = 0;
	thread.name = '';
	const service = new CodexChatTitleService(folder, 'unused', () => assert.fail(), run => run(async method => {
		if (method === 'thread/list') return { data: [thread] };
		if (method === 'thread/read') return { thread };
		writes++;
		thread.name = launch.title;
	}));
	try {
		await writeFile(file, other + own);
		service.track(launch);
		await service.refresh();
		assert.equal(writes, 0);
		thread.name = 'Автоматическое название';
		await service.refresh();
		assert.equal(writes, 1);
		const index = service as unknown as { indexMentionsPending(offset: number, size: number): Promise<boolean> };
		assert.equal(await index.indexMentionsPending(0, other.length), false);
		assert.equal(await index.indexMentionsPending(other.length, own.length), true);
	} finally { service.dispose(); await rm(folder, { recursive: true, force: true }); }
});

/** При позднем сокращении допускается одна коррекция. Любая ручная подпись останавливает наблюдение. */
test('Codex title repairs a late ellipsis once and preserves manual changes', async () => {
	for (const manual of [false, true]) {
		const { launch, thread } = fixture('EXT | 007 | ' + 'я'.repeat(80));
		const clipped = launch.title.slice(0, 59) + '…';
		let writes = 0;
		await checkTitles(async method => {
			if (method === 'thread/list') return { data: [thread] };
			if (method === 'thread/read') return { thread };
			writes++;
			thread.name = launch.title;
		}, async service => {
			service.track(launch);
			await service.refresh();
			thread.name = manual ? 'Мой заголовок' : clipped;
			await service.refresh();
			assert.equal(thread.name, manual ? 'Мой заголовок' : launch.title);
			thread.name = clipped;
			await service.refresh();
			assert.equal(writes, manual ? 1 : 2);
		});
	}
});

/** Генератор и редактор Codex могут по очереди вернуть свои подписи. Повторы одинакового события не дублируют запись. */
test('Codex title restores the full header once per distinct automatic label', async () => {
	const full = 'DEMO-STORE | LAB-857 | Проверить отправку уведомлений для транзакций';
	const short = 'DEMO-STORE | LAB-857 | Проверить…';
	const clipped = full.slice(0, 59) + '…';
	for (const [first, second] of [[short, clipped], [clipped, short]]) {
		const { launch, thread } = fixture(full);
		const writes: string[] = [];
		await checkTitles(async (method, params) => {
			if (method === 'thread/list') return { data: [thread] };
			if (method === 'thread/read') return { thread };
			assert.equal(method, 'thread/name/set');
			assert.deepEqual(params, { threadId: thread.id, name: full });
			thread.name = (params as { name: string }).name;
			writes.push(thread.name);
		}, async (service, warnings) => {
			service.track(launch);
			await service.refresh();
			for (const name of [first, first, second, second]) {
				thread.name = name;
				await service.refresh();
			}
			assert.deepEqual(writes, [full, full, full]);
			assert.deepEqual(warnings, []);
		});
	}
});

/** После сбоя итоговое имя скрывает лишнюю запись, поэтому сверяем счётчик на каждом шаге. */
test('Codex title учитывает позднее подтверждение и повторяет только неприменённую запись', async () => {
	const titleParts = { workspaceName: 'demo-subscriptions-service', taskNumber: 'DEM-857' };
	const hint = 'DEMO-SUBSCRIPTIONS-SERVICE | DEM-857';
	const full = hint + ' | Проверить отправку уведомлений для транзакций';
	const clipped = full.slice(0, 59).trimEnd() + '…';
	for (const [first, second] of [[hint, clipped], [clipped, hint]]) {
		for (const failure of ['before', 'before-switch', 'response', 'read', 'other-label']) {
			const { launch, thread } = fixture(full);
			thread.name = full;
			let attempts = 0;
			let writes = 0;
			let failRead = false;
			await checkTitles(async method => {
				if (method === 'thread/list') return { data: [thread] };
				if (method === 'thread/read') {
					if (failRead) {
						failRead = false;
						throw new Error('Ошибка контрольного чтения');
					}
					return { thread };
				}
				assert.equal(method, 'thread/name/set');
				attempts++;
				if (attempts === 1 && failure.startsWith('before')) throw new Error('Отказ до записи');
				thread.name = full;
				writes++;
				if (attempts === 1) {
					if (failure === 'response') throw new Error('Ответ потерян');
					if (failure === 'other-label') thread.name = second;
					failRead = failure === 'read';
				}
			}, async (service, warnings) => {
				service.track({ ...launch, titleParts });
				await service.refresh();
				assert.equal(attempts, 0);
				thread.name = first;
				await service.refresh();
				assert.equal(writes, failure.startsWith('before') ? 0 : 1);
				// После отказа вторая подпись может появиться раньше повторной попытки.
				if (failure === 'before-switch') thread.name = second;
				await service.refresh();
				assert.equal(thread.name, full);
				const expected = failure === 'other-label' ? 2 : 1;
				assert.equal(writes, expected);
				thread.name = first;
				await service.refresh();
				assert.equal(thread.name, failure === 'before-switch' ? full : first);
				assert.equal(writes, failure === 'before-switch' ? 2 : expected);
				thread.name = second;
				await service.refresh();
				assert.equal(writes, 2);
				assert.equal(attempts, failure.startsWith('before') ? 3 : 2);
				assert.deepEqual(warnings, []);
			});
		}
	}
});

/** Произвольное изменение после первой коррекции запрещает даже восстановление второго варианта. */
test('Codex title stops tracking a long title on a manual edit between corrections', async () => {
	const { launch, thread } = fixture('DEMO-STORE | LAB-857 | Проверить отправку уведомлений для транзакций');
	thread.name = launch.title;
	const calls: string[] = [];
	await checkTitles(async method => {
		if (method === 'thread/list') return { data: [thread] };
		if (method === 'thread/read') return { thread };
		calls.push(method);
		thread.name = launch.title;
	}, async service => {
		service.track(launch);
		await service.refresh();
		thread.name = launch.title.slice(0, 59) + '…';
		await service.refresh();
		thread.name = 'DEMO-STORE | LAB-857 | Другое имя';
		await service.refresh();
		assert.equal(thread.name, 'DEMO-STORE | LAB-857 | Другое имя');
		thread.name = 'DEMO-STORE | LAB-857 | Проверить…';
		await service.refresh();
		assert.deepEqual(calls, ['thread/name/set']);
	});
});

/** Уже верное короткое имя не требует записи или последующего наблюдения. */
test('Codex title leaves the exact short title and subsequent user edits alone', async () => {
	const { launch, thread } = fixture('BOX | QA-813 | Проверить бланк отчёта');
	thread.name = launch.title;
	const calls: string[] = [];
	await checkTitles(async method => {
		calls.push(method);
		return method === 'thread/list' ? { data: [thread] } : { thread };
	}, async service => {
		service.track(launch);
		await service.refresh();
		thread.name = 'Мой чат';
		await service.refresh();
		assert.deepEqual(calls, ['thread/list', 'thread/read']);
	});
});

/** Ответ о смене имени сам по себе не подтверждает запись. Выход из окна отменяет отложенную команду. */
test('Codex title handles an unconfirmed write and a stale read without leaking the request', async () => {
	for (const scenario of ['changed', 'refused', 'disposed']) {
		const { launch, thread } = fixture('private-test-title');
		const writes: object[] = [];
		let close: () => void;
		await checkTitles(async (method, params) => {
			if (method === 'thread/list') return { data: [thread] };
			if (method === 'thread/read') {
				if (scenario === 'disposed') close();
				return { thread: scenario === 'changed' ? { ...thread, preview: 'other' } : thread };
			}
			writes.push(params);
			return {};
		}, async (service, warnings) => {
			close = () => service.dispose();
			service.track(launch);
			for (let attempt = 0; attempt < 4; attempt++) await service.refresh();
			assert.equal(writes.length, scenario === 'refused' ? 3 : 0);
			assert.equal(warnings.length, scenario === 'refused' ? 1 : 0);
			assert.ok(!JSON.stringify(warnings).includes(launch.title));
		});
	}
});

/** Скрипт отвечает строками JSON-RPC через stdio и делит UTF-8 посередине буквы. */
test('Codex title uses the bundled CLI transport with UTF-8 response boundaries', async () => {
	const root = await mkdtemp(join(tmpdir(), 'testing-codex-rpc-'));
	const executable = join(root, 'fixture');
	const { launch, thread } = fixture();
	const script = [
		'#!/usr/bin/env node',
		'const thread = ' + JSON.stringify(thread) + ';',
		'require("node:readline").createInterface({input:process.stdin}).on("line", line=>{',
		' const {id,method,params}=JSON.parse(line); if(id==null)return;',
		' if(method==="thread/name/set")thread.name=params.name;',
		' const result=method==="thread/list"?{data:[thread]}:method==="thread/read"?{thread}:{};',
		' const bytes=Buffer.from(JSON.stringify({id,result})+"\\n");',
		' const cut=bytes.findIndex(b=>b>127)+1;process.stdout.write(bytes.subarray(0,cut));',
		' setImmediate(()=>process.stdout.write(bytes.subarray(cut)));',
		'});',
	].join('\n');
	const service = new CodexChatTitleService(root, executable, message => assert.fail(message));
	try {
		await writeFile(executable, script, { mode: 0o700 });
		service.track(launch);
		await service.refresh();
		assert.equal((service as unknown as { pending: Map<string, unknown> }).pending.size, 0);
	} finally { service.dispose(); await rm(root, { recursive: true, force: true }); }
});
