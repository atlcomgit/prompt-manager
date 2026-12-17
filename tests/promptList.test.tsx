import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { PromptConfig, PromptCustomGroup } from '../src/types/prompt.js';
import { groupSidebarPrompts } from '../src/utils/sidebarGrouping.js';
import { PromptList } from '../src/webview/sidebar/components/PromptList.js';
import { withLocale } from './testLocale.js';

function makePrompt(overrides: Partial<PromptConfig> = {}): PromptConfig {
	const now = '2026-04-18T12:00:00.000Z';
	return {
		id: 'prompt-1',
		promptUuid: 'uuid-1',
		title: 'Prompt title',
		description: 'Prompt description',
		status: 'draft',
		favorite: false,
		projects: [],
		languages: [],
		frameworks: [],
		skills: [],
		mcpTools: [],
		hooks: [],
		taskNumber: '78',
		branch: '',
		trackedBranch: '',
		trackedBranchesByProject: {},
		model: '',
		chatMode: 'agent',
		contextFiles: [],
		httpExamples: '',
		chatSessionIds: [],
		timeSpentWriting: 0,
		timeSpentImplementing: 0,
		timeSpentOnTask: 0,
		timeSpentUntracked: 0,
		notes: '',
		customGroupIds: ['group-1'],
		createdAt: now,
		updatedAt: now,
		...overrides,
	};
}

function makeCustomGroup(overrides: Partial<PromptCustomGroup> = {}): PromptCustomGroup {
	const now = '2026-04-18T12:00:00.000Z';
	return {
		id: 'group-1',
		name: 'Blue Group',
		color: '#1f3a5f',
		order: 0,
		createdAt: now,
		updatedAt: now,
		...overrides,
	};
}

/** Оба режима списка используют один и тот же заголовок пользовательской группы. */
function renderPromptListMarkup(color: string, mode: 'custom' | 'statusAndGroups'): string {
	const customGroups = [makeCustomGroup({ color })];
	return withLocale('en', () => renderToStaticMarkup(React.createElement(PromptList, {
		groups: groupSidebarPrompts([makePrompt()], mode, customGroups, 'No group'),
		viewMode: 'detailed',
		collapsedGroups: {},
		selectedId: null,
		customGroups,
		onToggleGroup: () => { },
		onOpen: () => { },
		onDelete: () => { },
		onDuplicate: () => { },
		onToggleFavorite: () => { },
		onExport: () => { },
		onUpdateStatus: () => { },
	})));
}

// Проверяем, что выбранный цвет используется только для названия, включая светлые оттенки.
test('PromptList окрашивает только название пользовательской группы в обоих режимах', () => {
	for (const mode of ['custom', 'statusAndGroups'] as const) {
		for (const color of ['#1f3a5f', '#bfe6ff', 'var(--vscode-charts-blue)']) {
			const markup = renderPromptListMarkup(color, mode);
			const nameStyle = markup.match(/<span style="([^"]*)">Blue Group<\/span>/)?.[1];
			assert.match(markup, /<button[^>]*background:var\(--vscode-sideBarSectionHeader-background\)/);
			assert.ok(nameStyle?.split(';').includes(`color:${color}`));
			assert.equal(markup.split(color).length - 1, 1);
			assert.match(markup, /<span[^>]*color:var\(--vscode-badge-foreground\)[^>]*>1<\/span>/);
		}
	}
});

// Пустой цвет в сохранённых настройках означает стандартное оформление.
test('PromptList сохраняет цвет темы для названия группы без заданного цвета', () => {
	const markup = renderPromptListMarkup('', 'custom');
	assert.match(markup, /<button[^>]*color:var\(--vscode-sideBarSectionHeader-foreground/);
	assert.ok(markup.includes('>Blue Group</span>'));
	assert.doesNotMatch(markup, /<span[^>]*color:[^>]*>Blue Group<\/span>/);
});
