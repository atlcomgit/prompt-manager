import test from 'node:test';
import assert from 'node:assert/strict';

import {
	createDefaultPrompt, createDefaultSidebarState, normalizeSidebarState, PROMPT_CUSTOM_GROUP_NONE_KEY,
	type FilterState, type PromptCustomGroup,
} from '../src/types/prompt.js';
import {
	groupSidebarPrompts,
	hasActiveSidebarFilters,
	makeSidebarGroupCollapseKey,
	resolveEffectiveSidebarCollapsedGroups,
	shouldAutoExpandSidebarGroups,
	toggleSidebarGroupCollapsedState,
} from '../src/utils/sidebarGrouping.js';

function makeFilters(overrides: Partial<FilterState> = {}): FilterState {
	return {
		...createDefaultSidebarState().filters,
		...overrides,
	};
}

function customGroup(id: string, order: number): PromptCustomGroup {
	return { id, name: id, color: '#ab1234', order, createdAt: '', updatedAt: '' };
}

test('Восстановление группировки сохраняет все поддерживаемые режимы и заменяет неизвестный на статус', () => {
	for (const mode of ['none', 'status', 'project', 'language', 'framework', 'custom', 'statusAndGroups']) {
		assert.equal(normalizeSidebarState({ groupBy: mode }).groupBy, mode);
	}
	for (const groupBy of ['unknown-mode', '', null, 42, {}, undefined]) {
		const collapsedGroups = { 'status::draft': true };
		const restored = normalizeSidebarState({ groupBy, collapsedGroups, viewMode: 'detailed' });
		assert.equal(restored.groupBy, 'status');
		assert.equal(restored.viewMode, 'detailed');
		assert.deepEqual(restored.collapsedGroups, collapsedGroups);
		const [section] = groupSidebarPrompts([createDefaultPrompt('one')], restored.groupBy, [], '');
		assert.equal(section.collapseKey, 'status::draft');
	}
});

test('Числовые заголовки прежних режимов и порядок справочника пользовательских групп независимы', () => {
	const prompts = ['API', '10', '02', '2'].map(name => ({
		...createDefaultPrompt(name), projects: [name], languages: [name], frameworks: [name], customGroupIds: [name],
	}));
	for (const mode of ['project', 'language', 'framework'] as const) {
		assert.deepEqual(groupSidebarPrompts(prompts, mode, [], '').map(group => group.name), ['2', '10', 'API', '02']);
		assert.deepEqual(groupSidebarPrompts([...prompts].reverse(), mode, [], '').map(group => group.name),
			['2', '10', '02', 'API']);
	}
	const catalog = ['10', '2', '02', 'API'].map(customGroup);
	for (const mode of ['custom', 'statusAndGroups'] as const) {
		const groups = groupSidebarPrompts(prompts, mode, catalog, '').filter(group => group.kind === 'custom');
		assert.deepEqual(groups.map(group => group.name), ['10', '2', '02', 'API']);
	}
});

// Статус и группа с одним именем сворачиваются независимо и содержат разные промпты.
test('В режиме «Статусы+Группы» по статусам видны только промпты без групп', () => {
	const reviewed = { ...createDefaultPrompt('a'), status: 'review' as const, customGroupIds: ['draft', 'other'] };
	const unassigned = { ...createDefaultPrompt('b'), customGroupIds: undefined };
	const draft = { ...createDefaultPrompt('c'), customGroupIds: ['draft'] };
	const completed = { ...createDefaultPrompt('d'), status: 'completed' as const, customGroupIds: [] };
	const prompts = [reviewed, completed, unassigned, draft];
	const catalog = [customGroup('other', 0), customGroup('empty', 1), customGroup('draft', 2)];
	const groups = groupSidebarPrompts(prompts, 'statusAndGroups', catalog, 'Без группировки');
	assert.deepEqual(groups.map(g => [g.kind, g.name, g.prompts.map(p => p.id)]), [
		['status', 'draft', ['b']], ['status', 'completed', ['d']],
		['custom', 'other', ['a']], ['custom', 'draft', ['a', 'c']],
	]);
	const keys = groups.map(g => g.collapseKey);
	assert.equal(new Set(keys).size, groups.length);
	assert.ok(!keys.includes(makeSidebarGroupCollapseKey('status', 'draft')));
	assert.ok(!keys.includes(makeSidebarGroupCollapseKey('custom', 'draft')));
	const state = normalizeSidebarState({ groupBy: 'statusAndGroups', collapsedGroups: { [keys[0]]: true } });
	assert.equal(state.groupBy, 'statusAndGroups');
	assert.deepEqual(state.collapsedGroups, { [keys[0]]: true });
	assert.equal(normalizeSidebarState().groupBy, 'status');
	assert.deepEqual(groupSidebarPrompts([], 'statusAndGroups', catalog, ''), []);
});

// Если все промпты распределены по группам, разделы статусов нужны только в отдельном режиме.
test('Промпт с группой остаётся в режиме «По статусу» и не создаёт лишний раздел в «Статусы+Группы»', () => {
	const prompt = { ...createDefaultPrompt('assigned'), customGroupIds: ['work'] };
	const catalog = [customGroup('work', 0)];
	for (const [mode, kind, name] of [['statusAndGroups', 'custom', 'work'], ['status', 'status', 'draft']] as const) {
		const groups = groupSidebarPrompts([prompt], mode, catalog, '');
		assert.deepEqual(groups.map(group => [group.kind, group.name, group.prompts]), [[kind, name, [prompt]]]);
	}
});

test('Отдельный режим групп сохраняет раздел без группы и ключи сворачивания', () => {
	const unassigned = createDefaultPrompt('unassigned');
	const assigned = { ...createDefaultPrompt('assigned'), customGroupIds: ['removed', 'known'] };
	const groups = groupSidebarPrompts([unassigned, assigned], 'custom', [customGroup('known', 0)], '');
	assert.deepEqual(groups.map(group => [group.collapseKey, group.prompts.map(p => p.id)]), [
		[makeSidebarGroupCollapseKey('custom', 'known'), ['assigned']],
		[makeSidebarGroupCollapseKey('custom', PROMPT_CUSTOM_GROUP_NONE_KEY), ['unassigned']],
		[makeSidebarGroupCollapseKey('custom', 'removed'), ['assigned']],
	]);
});

test('hasActiveSidebarFilters returns false for default sidebar filters', () => {
	assert.equal(hasActiveSidebarFilters(makeFilters()), false);
});

test('hasActiveSidebarFilters detects search and structured filters', () => {
	assert.equal(hasActiveSidebarFilters(makeFilters({ search: 'bugfix' })), true);
	assert.equal(hasActiveSidebarFilters(makeFilters({ status: ['draft'] })), true);
	assert.equal(hasActiveSidebarFilters(makeFilters({ favorites: true })), true);
	assert.equal(hasActiveSidebarFilters(makeFilters({ createdAt: 'last-7-days' })), true);
});

test('shouldAutoExpandSidebarGroups expands grouped results while filters are active', () => {
	assert.equal(
		shouldAutoExpandSidebarGroups('status', makeFilters({ search: 'api' })),
		true,
	);
	assert.equal(
		shouldAutoExpandSidebarGroups('project', makeFilters({ favorites: true })),
		true,
	);
});

test('shouldAutoExpandSidebarGroups restores remembered group state after filters reset', () => {
	const savedKey = makeSidebarGroupCollapseKey('status', 'draft');
	const collapsedGroups = { [savedKey]: true };
	const filteredCollapsedGroups = { [makeSidebarGroupCollapseKey('status', 'review')]: true };

	assert.equal(shouldAutoExpandSidebarGroups('status', makeFilters()), false);
	assert.equal(collapsedGroups[savedKey], true);
	assert.deepEqual(
		resolveEffectiveSidebarCollapsedGroups(collapsedGroups, filteredCollapsedGroups, true),
		filteredCollapsedGroups,
	);
	assert.deepEqual(
		resolveEffectiveSidebarCollapsedGroups(collapsedGroups, filteredCollapsedGroups, false),
		collapsedGroups,
	);
	assert.equal(shouldAutoExpandSidebarGroups('none', makeFilters({ search: 'api' })), false);
});

test('toggleSidebarGroupCollapsedState stores only explicit collapsed groups', () => {
	const draftKey = makeSidebarGroupCollapseKey('status', 'draft');
	const reviewKey = makeSidebarGroupCollapseKey('status', 'review');

	assert.deepEqual(
		toggleSidebarGroupCollapsedState({}, draftKey),
		{ [draftKey]: true },
	);
	assert.deepEqual(
		toggleSidebarGroupCollapsedState({ [draftKey]: true, [reviewKey]: true }, draftKey),
		{ [reviewKey]: true },
	);
});
