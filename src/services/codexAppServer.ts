import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

/** Ограничение ожидания каждого ответа JSON-RPC. */
const REQUEST_TIMEOUT_MS = 15_000;
/** Ожидание штатного завершения app-server после закрытия stdin, затем после SIGTERM. */
const APP_SERVER_EXIT_WAIT_MS = 2000;
const APP_SERVER_KILL_WAIT_MS = 2000;

/** Клиент отправляет последовательные запросы только в запущенный им локальный процесс. */
export type CodexRequest = (method: string, params: object) => Promise<unknown>;

/** Ждёт завершения `promise` не дольше `ms`; возвращает `true`, если оно завершилось вовремя. */
function settlesWithin(promise: Promise<void>, ms: number): Promise<boolean> {
    return new Promise(resolve => {
        const timer = setTimeout(() => resolve(false), ms);
        void promise.then(() => { clearTimeout(timer); resolve(true); });
    });
}

/**
 * Завершает app-server: закрывает stdin и ждёт штатного выхода, чтобы обновлённый auth.json был
 * дописан; при задержке отправляет SIGTERM, затем SIGKILL. Общее ожидание ограничено.
 */
async function stopAppServer(child: ChildProcessWithoutNullStreams): Promise<void> {
    if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
    const exited = new Promise<void>(resolve => child.once('exit', () => resolve()));
    child.stdin.end();
    if (await settlesWithin(exited, APP_SERVER_EXIT_WAIT_MS)) return;
    child.kill('SIGTERM');
    if (await settlesWithin(exited, APP_SERVER_KILL_WAIT_MS)) return;
    child.kill('SIGKILL');
    await settlesWithin(exited, APP_SERVER_KILL_WAIT_MS);
}

/**
 * Общий транспорт для лимитов и названий чатов. Владелец операции определяет каталог профиля.
 * Проверки в codexRateLimit.test.ts и codexChatTitle.test.ts.
 */
export async function withCodexAppServer<T>(
    executable: string, home: string, run: (request: CodexRequest) => Promise<T>,
): Promise<T> {
    const child = spawn(executable, ['app-server'], {
        env: { ...process.env, CODEX_HOME: home },
        cwd: home,
        stdio: ['pipe', 'pipe', 'pipe'],
    });
    try {
        const callbacks = new Map<number, { resolve: (value: unknown) => void; reject: (err: Error) => void }>();
        let partial = '';
        // Ответы JSON-RPC приходят построчно; строка без ожидающего запроса пропускается.
        // Декодер сохраняет символы UTF-8, если граница пакета проходит внутри буквы.
        child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
            partial += chunk;
            if (partial.length > 2_000_000) { partial = ''; return; }
            let split: number;
            while ((split = partial.indexOf('\n')) >= 0) {
                const line = partial.slice(0, split);
                partial = partial.slice(split + 1);
                let message: { id: number; result?: unknown; error?: { message?: string } };
                try { message = JSON.parse(line); } catch { continue; }
                if (!message || typeof message.id !== 'number') continue;
                const pending = callbacks.get(message.id);
                if (!pending) continue;
                callbacks.delete(message.id);
                if (message.error) pending.reject(new Error(String(message.error.message || 'App Server error')));
                else pending.resolve(message.result);
            }
        });
        child.on('error', () => {
            for (const { reject } of callbacks.values()) reject(new Error('Не удалось запустить Codex App Server.'));
            callbacks.clear();
        });
        child.on('exit', () => {
            const error = new Error('Codex App Server завершился раньше ответа.');
            for (const { reject } of callbacks.values()) reject(error);
            callbacks.clear();
        });
        // stderr не читается: в нём могут быть сведения об аккаунте, которые не должны попасть в журнал.
        child.stderr.resume();
        child.stdin.on('error', () => {
            for (const { reject } of callbacks.values()) reject(new Error('Соединение с Codex App Server закрыто.'));
            callbacks.clear();
        });
        /** Отправляет запрос JSON-RPC и ждёт ответ с тем же id не дольше REQUEST_TIMEOUT_MS. */
        const request = (id: number, method: string, params: object): Promise<unknown> => {
            return new Promise((resolve, reject) => {
                const timeout = setTimeout(() => {
                    callbacks.delete(id);
                    reject(new Error('Codex не ответил на запрос.'));
                }, REQUEST_TIMEOUT_MS);
                callbacks.set(id, {
                    resolve: v => { clearTimeout(timeout); resolve(v); },
                    reject: e => { clearTimeout(timeout); reject(e); },
                });
                child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
            });
        };
        await request(1, 'initialize', { clientInfo: { name: 'prompt-manager', version: '0.2.54' } });
        child.stdin.write(JSON.stringify({ method: 'initialized', params: {} }) + '\n');
        // Первый идентификатор занят инициализацией.
        let sequence = 1;
        return await run((method, params) => request(++sequence, method, params));
    } finally {
        await stopAppServer(child);
    }
}
