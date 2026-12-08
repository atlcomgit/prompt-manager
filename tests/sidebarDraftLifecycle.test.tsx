import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { createDefaultPrompt, createDefaultSidebarState } from '../src/types/prompt.js';
import type { ExtensionToWebviewMessage, WebviewToExtensionMessage } from '../src/types/messages.js';

/** Доставляет ответы в порядке медленного туннеля в смонтированный список, включая старый протокол. */
test('sidebar selection survives late confirmations, draft close and legacy overlapping saves', async t => {
	const { GlobalRegistrator } = await import('@happy-dom/global-registrator');
	GlobalRegistrator.register();
	const messages: WebviewToExtensionMessage[] = [];
	const previous = Object.getOwnPropertyDescriptor(globalThis, 'acquireVsCodeApi');
	Object.defineProperty(globalThis, 'acquireVsCodeApi', { configurable: true,
		value: () => ({ postMessage: (m: WebviewToExtensionMessage) => messages.push(m) }) });
	const { createRoot } = await import('react-dom/client');
	const { flushSync } = await import('react-dom');
	const { SidebarApp } = await import('../src/webview/sidebar/SidebarApp.js');
	const container = document.createElement('div');
	document.body.append(container);
	const root = createRoot(container);
	t.after(async () => {
		root.unmount();
		if (previous) { Object.defineProperty(globalThis, 'acquireVsCodeApi', previous); }
		else { Reflect.deleteProperty(globalThis, 'acquireVsCodeApi'); }
		await GlobalRegistrator.unregister();
	});
	flushSync(() => root.render(<SidebarApp />));
	const deliver = (data: ExtensionToWebviewMessage) => flushSync(() => {
		window.dispatchEvent(new MessageEvent('message', { data }));
	});
	const selected = () => messages.filter(m => m.type === 'saveSidebarState').at(-1)?.state.selectedPromptId;
	const create = () => {
		const button = container.querySelector<HTMLButtonElement>('button[title="Create new prompt"], button[title="Создать новый промпт"]')!;
		flushSync(() => button.click());
		return messages.filter(m => m.type === 'createPrompt').at(-1)!.requestId!;
	};
	const a = { ...createDefaultPrompt('first'), title: 'First' };
	const b = { ...createDefaultPrompt('second'), title: 'Second' };
	const state = { ...createDefaultSidebarState(), selectedPromptId: a.id, selectedPromptUuid: a.promptUuid };
	deliver({ type: 'sidebarState', state, supportsDraftIdentity: true, supportsSelectionRequests: true });
	deliver({ type: 'prompts', prompts: [a] });
	const requestId = create();
	deliver({ type: 'sidebarSelectionChanged', id: a.id, requestId: 'old-open' });
	deliver({ type: 'sidebarDraftResolved', requestId, selection: { id: '__new__', promptUuid: b.promptUuid } });
	deliver({ type: 'sidebarDraftClosed', promptUuid: a.promptUuid });
	assert.equal(selected(), '__new__');
	deliver({ type: 'prompts', prompts: [a, b] });
	assert.equal(selected(), b.id);
	const empty = create();
	deliver({ type: 'sidebarDraftResolved', requestId: empty, selection: { id: '__new__', promptUuid: 'empty' } });
	deliver({ type: 'sidebarDraftClosed', promptUuid: 'empty' });
	deliver({ type: 'prompts', prompts: [a, b] });
	assert.equal(selected(), null);
	assert.ok(!container.textContent?.includes('Новый промпт…'));

	deliver({ type: 'sidebarState', state });
	create();
	for (const prompt of [a, b]) {
		deliver({ type: 'promptSaving', id: '__new__', promptUuid: prompt.promptUuid, saving: true });
	}
	deliver({ type: 'prompts', prompts: [a, b] });
	assert.equal(selected(), '__new__');
	deliver({ type: 'sidebarState', state });
	assert.equal(selected(), '__new__');
	deliver({ type: 'sidebarState', state: { ...state, selectedPromptId: b.id, selectedPromptUuid: b.promptUuid } });
	assert.equal(selected(), b.id);
});
