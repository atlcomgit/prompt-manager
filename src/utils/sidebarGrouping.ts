import {
	PROMPT_CUSTOM_GROUP_NONE_KEY, PROMPT_STATUS_ORDER,
	type FilterState, type GroupBy, type PromptConfig, type PromptCustomGroup,
} from '../types/prompt.js';

type GroupKind = Exclude<GroupBy, 'statusAndGroups'>;

/** У раздела есть собственный ключ сворачивания, даже если статус и ID пользовательской группы совпадают. */
export interface SidebarPromptGroup {
	kind: GroupKind;
	name: string;
	collapseKey: string;
	prompts: PromptConfig[];
}

/** Сохраняет порядок отфильтрованных промптов внутри разделов. Проверки в tests/sidebarGrouping.test.ts. */
export function groupSidebarPrompts(
	prompts: PromptConfig[],
	groupBy: GroupBy,
	customGroups: PromptCustomGroup[],
	noGroupLabel: string,
): SidebarPromptGroup[] {
	if (!prompts.length) { return []; }
	if (groupBy === 'none') {
		return [{ kind: 'none', name: '', collapseKey: '', prompts }];
	}

	const kinds: Exclude<GroupKind, 'none'>[] = groupBy === 'statusAndGroups' ? ['status', 'custom'] : [groupBy];
	// В совмещённом режиме промпты без группы уже видны под своим статусом.
	const unassignedGroup = groupBy === 'custom' ? [PROMPT_CUSTOM_GROUP_NONE_KEY] : [];
	return kinds.flatMap(kind => {
		const buckets: Record<string, PromptConfig[]> = Object.create(null);
		for (const prompt of prompts) {
			let names: string[];
			switch (kind) {
				case 'status':
					// В «Статусы+Группы» промпт с группами попадёт в каждую из них при обработке custom.
					if (groupBy === 'statusAndGroups' && prompt.customGroupIds?.length) { continue; }
					names = [prompt.status];
					break;
				case 'project': names = prompt.projects.length ? prompt.projects : [noGroupLabel]; break;
				case 'language': names = prompt.languages.length ? prompt.languages : [noGroupLabel]; break;
				case 'framework': names = prompt.frameworks.length ? prompt.frameworks : [noGroupLabel]; break;
				case 'custom':
					names = prompt.customGroupIds?.length ? prompt.customGroupIds : unassignedGroup;
					break;
			}
			for (const name of names) {
				(buckets[name] ??= []).push(prompt);
			}
		}

		// У проектов, языков и фреймворков ключи-индексы идут по возрастанию, остальные — по первому появлению.
		const names = Object.keys(buckets);
		let orderedNames: Iterable<string> = names;
		if (kind === 'status') {
			orderedNames = new Set([...PROMPT_STATUS_ORDER, ...names]);
		} else if (kind === 'custom') {
			orderedNames = new Set([...customGroups.map(group => group.id), PROMPT_CUSTOM_GROUP_NONE_KEY, ...names]);
		}

		const sections: SidebarPromptGroup[] = [];
		for (const name of orderedNames) {
			const items = buckets[name];
			if (!items) { continue; }
			const key = makeSidebarGroupCollapseKey(kind, name);
			const collapseKey = groupBy === 'statusAndGroups' ? makeSidebarGroupCollapseKey(groupBy, key) : key;
			sections.push({ kind, name, collapseKey, prompts: items });
		}
		return sections;
	});
}

export function hasActiveSidebarFilters(filters: FilterState): boolean {
	return Boolean(
		filters.search
		|| filters.status.length > 0
		|| filters.projects.length > 0
		|| filters.languages.length > 0
		|| filters.frameworks.length > 0
		|| filters.favorites
		|| filters.createdAt !== 'all',
	);
}

export function shouldAutoExpandSidebarGroups(groupBy: GroupBy, filters: FilterState): boolean {
	return groupBy !== 'none' && hasActiveSidebarFilters(filters);
}

export function resolveEffectiveSidebarCollapsedGroups(
	collapsedGroups: Record<string, boolean>,
	filteredCollapsedGroups: Record<string, boolean>,
	shouldAutoExpandGroups: boolean,
): Record<string, boolean> {
	return shouldAutoExpandGroups ? filteredCollapsedGroups : collapsedGroups;
}

export function toggleSidebarGroupCollapsedState(
	collapsedGroups: Record<string, boolean>,
	collapseKey: string,
): Record<string, boolean> {
	if (collapsedGroups[collapseKey]) {
		const nextCollapsedGroups = { ...collapsedGroups };
		delete nextCollapsedGroups[collapseKey];
		return nextCollapsedGroups;
	}

	return {
		...collapsedGroups,
		[collapseKey]: true,
	};
}

export function makeSidebarGroupCollapseKey(group: GroupBy, name: string): string {
	return `${group}::${name}`;
}

