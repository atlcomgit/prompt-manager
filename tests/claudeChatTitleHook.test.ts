import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { ClaudeChatSessionService } from '../src/services/claudeChatSessionService.js';
import { createClaudeChatLaunchMarker } from '../src/utils/claudeChat.js';

/** Все настройки, обработчики и события принадлежат отдельному временному профилю без доступа к рабочим чатам. */
async function withHook(run: (root: string, configure: (flag: string) => void) => Promise<void>): Promise<void> {
	const root = await mkdtemp(join(tmpdir(), "testing-claude title-"));
	const script = resolve('scripts/claude-chat-title.cjs');
	const configure = (flag: string) => {
		execFileSync(process.execPath, [script, flag], { env: { CLAUDE_CONFIG_DIR: root }, stdio: 'pipe' });
	};
	try { await run(root, configure); }
	finally { await rm(root, { recursive: true, force: true }); }
}

/** Повторное подключение и удаление не затрагивают другие события и настройки, включая добавленные позднее. */
test('Claude title hook preserves existing settings, creates a backup once and removes only its own entry', async () => {
	await withHook(async (root, configure) => {
		const file = join(root, 'settings.json');
		const other = { hooks: [{ type: 'command', command: 'true' }] };
		const before = { hooks: { Stop: [other], UserPromptSubmit: [other] }, language: 'ru' };
		const original = JSON.stringify(before);
		await writeFile(file, original);
		configure('--install');
		configure('--install');
		const installed = JSON.parse(await readFile(file, 'utf8'));
		assert.equal(installed.hooks.UserPromptSubmit.length, 2);
		assert.deepEqual(installed.hooks.UserPromptSubmit[0], other);
		assert.equal(await readFile(file + '.bak-prompt-manager-chat-title', 'utf8'), original);
		await writeFile(file, JSON.stringify({ ...installed, theme: 'dark' }));
		configure('--remove');
		configure('--remove');
		assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { ...before, theme: 'dark' });
		assert.equal(await readFile(file + '.bak-prompt-manager-chat-title', 'utf8'), original);
	});
});

/** Сценарий ручной отправки проходит от метки запуска до штатного ответа Claude Code. */
test('Claude title hook names only a matching workspace once and never returns the prompt', async () => {
	await withHook(async (root, configure) => {
		const service = new ClaudeChatSessionService({ configDir: root });
		const marker = createClaudeChatLaunchMarker('11111111-1111-4111-8111-111111111111');
		const workspace = join(root, 'project');
		await mkdir(workspace);
		const title = 'EXT | 0007 | Проверка  "API" $(literal) 🧪';
		const pending = { marker, projectPaths: [workspace], startedAt: Date.now() };
		const hook = join(root, 'prompt-manager-chat-title', 'hook.cjs');
		const event = { hook_event_name: 'UserPromptSubmit', prompt: marker + '\n\nТекст задания', cwd: workspace };
		const send = (patch: Partial<Record<string, string>> = {}) => execFileSync(process.execPath, [hook], {
			input: JSON.stringify({ ...event, ...patch }), encoding: 'utf8', env: { CLAUDE_CONFIG_DIR: root },
		});
		try {
			await service.prepareTitle(pending, title);
			await assert.rejects(readFile(hook), { code: 'ENOENT' });
			configure('--install');
			await service.prepareTitle(pending, title);
			for (const patch of [{ cwd: root }, { prompt: 'цитата ' + event.prompt }, { session_title: 'Мой чат' },
				{ hook_event_name: 'Stop' }, { agent_id: 'child' }, { prompt: 'обычный запрос' }]) {
				assert.equal(send(patch), '');
			}
			assert.deepEqual(JSON.parse(send()), { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', sessionTitle: title } });
			assert.equal(send(), '');
			await service.prepareTitle({ ...pending, startedAt: 1 }, title);
			assert.equal(send(), '');
		} finally { service.dispose(); }
	});
});
