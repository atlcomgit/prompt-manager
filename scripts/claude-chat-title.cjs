'use strict';

/**
 * UserPromptSubmit получает только имя из одноразовой записи Prompt Manager.
 * Подключение и снятие выполняются явно для текущего профиля. Проверки в claudeChatTitleHook.test.ts.
 */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');

/** Обычный вызов Claude не пишет в настройки и ничего не возвращает для чужих запросов. */
function handleSubmit() {
	const event = JSON.parse(fs.readFileSync(0, 'utf8'));
	if (event.hook_event_name !== 'UserPromptSubmit' || typeof event.prompt !== 'string'
		|| event.session_title || event.agent_id || typeof event.cwd !== 'string') return;
	const match = /^\[\[prompt-manager-claude:([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\]\]\r?\n/.exec(event.prompt);
	if (!match) return;

	// Местоположение определяется только установкой и проверенным UUID. Текст задания не исполняется.
	const file = path.join(__dirname, match[1] + '.json');
	const stat = fs.lstatSync(file);
	if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024 * 1024) return;
	const data = JSON.parse(fs.readFileSync(file, 'utf8'));
	if (!Number.isSafeInteger(data.expiresAt) || Date.now() >= data.expiresAt
		|| typeof data.title !== 'string' || !data.title.trim() || /[\x00-\x1f\x7f]/.test(data.title)
		|| !Array.isArray(data.roots) || !data.roots.includes(fs.realpathSync(event.cwd))) return;

	// Только один процесс успешно снимает метку, даже при двух одинаковых событиях.
	fs.unlinkSync(file);
	process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', sessionTitle: data.title } }));
}

/** Подменяет только ранее прочитанный файл, сохраняя права и исключая частичную запись. */
function replaceFile(file, value, previous) {
	const temp = file + '.' + randomUUID();
	try {
		fs.writeFileSync(temp, value, { flag: 'wx', mode: 0o600 });
		const present = fs.existsSync(file);
		if ((present ? fs.readFileSync(file, 'utf8') : null) !== previous) throw Error('Файл изменился во время записи.');
		if (present) fs.chmodSync(temp, fs.statSync(file).mode & 0o777);
		fs.renameSync(temp, file);
	} finally { fs.rmSync(temp, { force: true }); }
}

/** Подключает одну собственную команду, сохраняя другие обработчики и резервную копию настроек. */
function configure(install) {
	const root = path.resolve(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'));
	const directory = path.join(root, 'prompt-manager-chat-title');
	const target = path.join(directory, 'hook.cjs');
	const file = path.join(root, 'settings.json');
	if (!install && !fs.existsSync(file)) return;
	if (fs.existsSync(file) && !fs.lstatSync(file).isFile()) throw Error('Ожидался обычный файл настроек Claude.');
	const raw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
	const settings = JSON.parse(raw ?? '{}');
	if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw Error('Неверные настройки Claude.');
	const hooks = settings.hooks ?? {};
	const entries = hooks.UserPromptSubmit ?? [];
	if (typeof hooks !== 'object' || Array.isArray(hooks) || !Array.isArray(entries)) throw Error('Неверный список обработчиков.');
	if (fs.existsSync(directory) && !fs.lstatSync(directory).isDirectory()) throw Error('Неверный каталог обработчика.');

	// Устанавливается статическая команда. Аргументы из сообщения в оболочку не попадают.
	const command = "node '" + target.replaceAll("'", "'\\''") + "'";
	const own = hook => hook?.type === 'command' && hook.command === command;
	const exists = entries.some(group => Array.isArray(group?.hooks) && group.hooks.some(own));
	if (install) {
		fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
		if (fs.existsSync(target) && !fs.lstatSync(target).isFile()) throw Error('Неверный файл обработчика.');
		const source = fs.readFileSync(__filename, 'utf8');
		const previous = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
		if (previous !== source) replaceFile(target, source, previous);
		if (exists) return;
		hooks.UserPromptSubmit = [...entries, { hooks: [{ type: 'command', command, timeout: 5 }] }];
	} else {
		if (!exists) return;
		hooks.UserPromptSubmit = entries.flatMap(group => {
			if (!Array.isArray(group?.hooks) || !group.hooks.some(own)) return [group];
			const kept = group.hooks.filter(hook => !own(hook));
			return kept.length ? [{ ...group, hooks: kept }] : [];
		});
		if (!hooks.UserPromptSubmit.length) delete hooks.UserPromptSubmit;
	}
	if (Object.keys(hooks).length) settings.hooks = hooks;
	else delete settings.hooks;
	const backup = file + '.bak-prompt-manager-chat-title';
	if (raw !== null && !fs.existsSync(backup)) fs.writeFileSync(backup, raw, { flag: 'wx', mode: 0o600 });
	replaceFile(file, JSON.stringify(settings, null, 2) + '\n', raw);
	if (!install && fs.existsSync(target) && fs.readFileSync(target, 'utf8') === fs.readFileSync(__filename, 'utf8')) {
		fs.unlinkSync(target);
	}
}

// Отказ необязательной подписи не блокирует отправку и не раскрывает содержимое задания.
if (process.argv[2] === '--install' || process.argv[2] === '--remove') {
	try { configure(process.argv[2] === '--install'); }
	catch { console.error('Не удалось изменить обработчик названий Claude Code. Проверьте настройки и доступ к каталогу профиля.'); process.exitCode = 1; }
} else {
	try { handleSubmit(); } catch { /* Нет пригодной метки. Продолжаем без переименования. */ }
}
