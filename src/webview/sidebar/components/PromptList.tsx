import React, { useMemo } from 'react';
import type { PromptConfig, PromptCustomGroup, PromptStatus, SidebarViewMode } from '../../../types/prompt';
import { PROMPT_CUSTOM_GROUP_NONE_KEY } from '../../../types/prompt';
import { resolveReadableTextColor } from '../../../utils/colorContrast.js';
import { resolveSharedCompactTaskColumnTrack } from '../../../utils/sidebarCompactLayout.js';
import { isSidebarPromptActivityActive } from '../../../utils/sidebarPromptActivity.js';
import type { SidebarPromptGroup } from '../../../utils/sidebarGrouping.js';
import { getPromptStatusTranslationKey } from '../../shared/promptStatus';
import { PromptItem } from './PromptItem';
import { useT } from '../../shared/i18n';

interface Props {
  groups: SidebarPromptGroup[];
  viewMode: SidebarViewMode;
  collapsedGroups: Record<string, boolean>;
  selectedId: string | null;
  savingPromptKeys?: string[];
  aiEnrichmentPromptKeys?: string[];
  isLoading?: boolean;
  customGroups?: PromptCustomGroup[];
  onToggleGroup: (collapseKey: string) => void;
  onOpen: (id: string) => void;
  onDelete: (prompt: PromptConfig) => void;
  onDuplicate: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onExport: (id: string) => void;
  onUpdateStatus: (id: string, status: PromptStatus) => void;
}

export const PromptList: React.FC<Props> = ({
  groups,
  viewMode,
  collapsedGroups,
  selectedId,
  savingPromptKeys = [],
  aiEnrichmentPromptKeys = [],
  isLoading,
  customGroups = [],
  onToggleGroup,
  onOpen,
  onDelete,
  onDuplicate,
  onToggleFavorite,
  onExport,
  onUpdateStatus,
}) => {
  const t = useT();
  const customGroupsById = useMemo(() => new Map(customGroups.map(group => [group.id, group])), [customGroups]);
  const compactTaskColumnTrack = useMemo(() => {
    if (viewMode !== 'compact') { return undefined; }
    const taskNumbers = groups.flatMap(group => (
      collapsedGroups[group.collapseKey] ? [] : group.prompts.map(prompt => prompt.taskNumber)
    ));
    return resolveSharedCompactTaskColumnTrack(taskNumbers);
  }, [collapsedGroups, groups, viewMode]);

  const getGroupDisplayName = ({ kind, name }: SidebarPromptGroup): string => {
    if (kind === 'custom') {
      if (name === PROMPT_CUSTOM_GROUP_NONE_KEY) { return t('filter.customGroupNone'); }
      return customGroupsById.get(name)?.name ?? t('filter.customGroupMissing');
    }
    if (kind === 'status') {
      const key = getPromptStatusTranslationKey(name as PromptStatus);
      return key ? t(key) : name;
    }
    return name;
  };

  if (isLoading) {
    return (
      <div style={styles.empty}>
        <p>{t('sidebar.loading')}</p>
      </div>
    );
  }

  if (groups.length === 0) {
    return (
      <div style={styles.empty}>
        <p>{t('sidebar.noPrompts')}</p>
        <p style={styles.emptyHint}>{t('sidebar.createFirst')}</p>
      </div>
    );
  }

  const renderPrompt = (prompt: PromptConfig) => (
    <PromptItem
      key={prompt.id}
      prompt={prompt}
      viewMode={viewMode}
      compactTaskColumnTrack={compactTaskColumnTrack}
      isSelected={prompt.id === selectedId}
      isBusy={isSidebarPromptActivityActive(prompt, savingPromptKeys)
        || isSidebarPromptActivityActive(prompt, aiEnrichmentPromptKeys)}
      onOpen={onOpen}
      onDelete={onDelete}
      onDuplicate={onDuplicate}
      onToggleFavorite={onToggleFavorite}
      onExport={onExport}
      onUpdateStatus={onUpdateStatus}
    />
  );

  return (
    <div style={styles.list}>
      {groups.map(group => {
        if (group.kind === 'none') { return group.prompts.map(renderPrompt); }
        const collapsed = Boolean(collapsedGroups[group.collapseKey]);
        const groupBackgroundColor = group.kind === 'custom' ? customGroupsById.get(group.name)?.color : undefined;
        const groupTextColor = groupBackgroundColor ? resolveReadableTextColor(groupBackgroundColor) : undefined;
        const groupHeaderStyle = {
          ...styles.groupHeader,
          ...(groupBackgroundColor ? { background: groupBackgroundColor } : {}),
          ...(groupTextColor ? { color: groupTextColor } : {}),
        };
        const groupCountStyle = {
          ...styles.groupCount,
          ...(groupTextColor ? {
            background: 'color-mix(in srgb, rgba(255, 255, 255, 0.2) 55%, transparent)',
            color: groupTextColor,
            border: `1px solid ${groupTextColor === '#000000' ? 'rgba(0, 0, 0, 0.18)' : 'rgba(255, 255, 255, 0.22)'}`,
          } : {}),
        };

        return (
          <div key={group.collapseKey}>
            <button
              style={groupHeaderStyle}
              aria-expanded={!collapsed}
              onClick={() => onToggleGroup(group.collapseKey)}
            >
              <span>{collapsed ? '▸' : '▾'}</span>
              <span style={styles.groupName}>
                {getGroupDisplayName(group)}
              </span>
              <span style={groupCountStyle}>{group.prompts.length}</span>
            </button>
            {!collapsed && group.prompts.map(renderPrompt)}
          </div>
        );
      })}
    </div>
  );
};

const styles: Record<string, React.CSSProperties> = {
  list: {
    display: 'flex',
    flexDirection: 'column',
  },
  empty: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '32px 16px',
    color: 'var(--vscode-descriptionForeground)',
    textAlign: 'center',
  },
  emptyHint: {
    fontSize: '12px',
    opacity: 0.7,
    marginTop: '4px',
  },
  groupHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    width: '100%',
    padding: '6px 8px',
    background: 'var(--vscode-sideBarSectionHeader-background)',
    border: 'none',
    borderBottom: '1px solid var(--vscode-panel-border)',
    color: 'var(--vscode-sideBarSectionHeader-foreground, var(--vscode-foreground))',
    cursor: 'pointer',
    fontSize: '11px',
    fontWeight: 600,
    textTransform: 'uppercase',
    letterSpacing: '0.5px',
    fontFamily: 'var(--vscode-font-family)',
    textAlign: 'left',
  },
  groupName: {
    flex: 1,
  },
  groupCount: {
    background: 'color-mix(in srgb, var(--vscode-badge-background) 58%, var(--vscode-sideBarSectionHeader-background))',
    color: 'var(--vscode-badge-foreground)',
    border: '1px solid transparent',
    borderRadius: '4px',
    padding: '0 6px',
    fontSize: '12px',
    fontWeight: 600,
    minWidth: '18px',
    textAlign: 'center',
  },
};
