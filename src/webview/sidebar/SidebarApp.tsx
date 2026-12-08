/**
 * Sidebar App — Main component for the prompt list sidebar
 */

import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { getVsCodeApi } from '../shared/vscodeApi';
import { useMessageListener } from '../shared/useMessageListener';
import { useT } from '../shared/i18n';
import { SearchBar } from './components/SearchBar';
import { FilterBar } from './components/FilterBar';
import { PromptList } from './components/PromptList';
import { Toolbar } from './components/Toolbar';
import { PromptHoverPreview } from './PromptHoverPreview';
import { createDefaultPrompt, createDefaultSidebarState, normalizeSidebarGroupBy } from '../../types/prompt';
import { matchesCreatedAtFilter } from '../../utils/sidebarDateFilter.js';
import { compareSidebarPrompts } from '../../utils/sidebarSorting.js';
import {
  groupSidebarPrompts,
  resolveEffectiveSidebarCollapsedGroups,
  shouldAutoExpandSidebarGroups,
  toggleSidebarGroupCollapsedState,
} from '../../utils/sidebarGrouping.js';
import { updateSidebarPromptActivityKeys } from '../../utils/sidebarPromptActivity.js';
import {
  reconcileSidebarDeletionState,
  reconcileSidebarPromptSavingSelection,
  reconcileSidebarSelection,
} from '../../utils/sidebarSelection.js';
import type {
  PromptConfig,
  SidebarState,
  FilterState,
  SortField,
  SortOrder,
  GroupBy,
  PromptStatus,
  CreatedAtFilter,
  SidebarViewMode,
  PromptCustomGroup,
} from '../../types/prompt';

const vscode = getVsCodeApi();
/** Начальный рендер и восстановление неполных настроек используют те же значения, что и хост. */
const defaultSidebarState = createDefaultSidebarState();

export function getSidebarPromptSearchPool(
  prompts: PromptConfig[],
  archivedPrompts: PromptConfig[],
  search: string,
): PromptConfig[] {
  return search.trim() ? [...prompts, ...archivedPrompts] : [...prompts];
}

/** Match a prompt against the sidebar full-text query using config fields and runtime search corpus. */
export function matchesSidebarPromptSearch(prompt: PromptConfig, search: string): boolean {
  const normalizedQuery = search.trim().toLocaleLowerCase();
  if (!normalizedQuery) {
    return true;
  }

  return (prompt.title || '').toLocaleLowerCase().includes(normalizedQuery)
    || (prompt.description || '').toLocaleLowerCase().includes(normalizedQuery)
    || prompt.id.toLocaleLowerCase().includes(normalizedQuery)
    || (prompt.taskNumber || '').toLocaleLowerCase().includes(normalizedQuery)
    || (prompt.branch || '').toLocaleLowerCase().includes(normalizedQuery)
    || prompt.status.toLocaleLowerCase().includes(normalizedQuery)
    || prompt.languages.some(language => language.toLocaleLowerCase().includes(normalizedQuery))
    || prompt.frameworks.some(framework => framework.toLocaleLowerCase().includes(normalizedQuery))
    || prompt.projects.some(project => project.toLocaleLowerCase().includes(normalizedQuery))
    || prompt.contextFiles.some(filePath => filePath.toLocaleLowerCase().includes(normalizedQuery))
    || (prompt.sidebarSearchText || '').toLocaleLowerCase().includes(normalizedQuery);
}

export const SidebarApp: React.FC = () => {
  const OPEN_PROMPT_DEBOUNCE_MS = 120;
  const t = useT();
  const [prompts, setPrompts] = useState<PromptConfig[]>([]);
  const [archivedPrompts, setArchivedPrompts] = useState<PromptConfig[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedPromptUuid, setSelectedPromptUuid] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<PromptStatus[]>([]);
  const [createdAtFilter, setCreatedAtFilter] = useState<CreatedAtFilter>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sortField, setSortField] = useState<SortField>(defaultSidebarState.sortField);
  const [sortOrder, setSortOrder] = useState<SortOrder>(defaultSidebarState.sortOrder);
  const [viewMode, setViewMode] = useState<SidebarViewMode>(defaultSidebarState.viewMode);
  const [groupBy, setGroupBy] = useState<GroupBy>(defaultSidebarState.groupBy);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [filteredCollapsedGroups, setFilteredCollapsedGroups] = useState<Record<string, boolean>>({});
  const [showFilters, setShowFilters] = useState(false);
  const [showViewSettings, setShowViewSettings] = useState(false);
  const [hasHydratedState, setHasHydratedState] = useState(false);
  const [showOptimisticNewPrompt, setShowOptimisticNewPrompt] = useState(false);
  const requestedDraft = useRef<{ requestId: string; promptUuid: string | null; legacySaveUuid?: string } | null>(null);
  const selectionRequestId = useRef<string>();
  const supportsSelectionRequests = useRef(false);
  const [deleteRequiresReload, setDeleteRequiresReload] = useState(false);
  const supportsDraftIdentity = useRef(true);
  const [savingPromptKeys, setSavingPromptKeys] = useState<string[]>([]);
  const [aiEnrichmentPromptKeys, setAiEnrichmentPromptKeys] = useState<string[]>([]);
  const [customGroups, setCustomGroups] = useState<PromptCustomGroup[]>([]);
  const openPromptTimerRef = useRef<number | null>(null);
  const promptCollectionsRef = useRef<{ prompts: PromptConfig[]; archivedPrompts: PromptConfig[] }>({
    prompts: [],
    archivedPrompts: [],
  });

  const optimisticPrompt = useMemo<PromptConfig>(() => {
    const draft = createDefaultPrompt('__new__');
    return {
      ...draft,
      title: 'Новый промпт…',
      description: 'Черновик (ещё не сохранён)',
    };
  }, []);

  const filterState = useMemo<FilterState>(() => ({
    search,
    status: statusFilter,
    projects: [],
    languages: [],
    frameworks: [],
    favorites: favoritesOnly,
    createdAt: createdAtFilter,
  }), [search, statusFilter, favoritesOnly, createdAtFilter]);

  const shouldAutoExpandGroups = useMemo(
    () => shouldAutoExpandSidebarGroups(groupBy, filterState),
    [groupBy, filterState],
  );

  const effectiveCollapsedGroups = useMemo(
    () => resolveEffectiveSidebarCollapsedGroups(
      collapsedGroups,
      filteredCollapsedGroups,
      shouldAutoExpandGroups,
    ),
    [shouldAutoExpandGroups, collapsedGroups, filteredCollapsedGroups],
  );

  useEffect(() => {
    if (!shouldAutoExpandGroups && Object.keys(filteredCollapsedGroups).length > 0) {
      setFilteredCollapsedGroups({});
    }
  }, [shouldAutoExpandGroups, filteredCollapsedGroups]);

  const applyDeletedPromptState = useCallback((deletedId: string | null | undefined) => {
    const nextState = reconcileSidebarDeletionState({
      showOptimisticNewPrompt,
      selectedId,
      selectedPromptUuid,
    }, deletedId);

    setShowOptimisticNewPrompt(nextState.showOptimisticNewPrompt);
    setSelectedId(nextState.selectedId);
    setSelectedPromptUuid(nextState.selectedPromptUuid);
  }, [showOptimisticNewPrompt, selectedId, selectedPromptUuid]);

  // Request initial data after message listener is attached.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      vscode.postMessage({ type: 'ready' });
    }, 0);

    return () => {
      window.clearTimeout(timer);
      if (openPromptTimerRef.current !== null) {
        window.clearTimeout(openPromptTimerRef.current);
        openPromptTimerRef.current = null;
      }
    };
  }, []);

  // Listen for messages from extension
  const handleMessage = useCallback((msg: any) => {
    switch (msg.type) {
      case 'prompts':
        setPrompts(msg.prompts);
        setArchivedPrompts(msg.archivedPrompts || []);
        const nextArchivedPrompts = (msg.archivedPrompts as PromptConfig[] | undefined) || [];
        promptCollectionsRef.current = { prompts: msg.prompts, archivedPrompts: nextArchivedPrompts };
        const combinedPrompts = [...(msg.prompts as PromptConfig[]), ...nextArchivedPrompts];
        const reconciledSelection = reconcileSidebarSelection(combinedPrompts, requestedDraft.current ? {
          selectedId: '__new__',
          selectedPromptUuid: requestedDraft.current.promptUuid,
        } : {
          selectedId,
          selectedPromptUuid,
        });
        // Clear the optimistic placeholder only after the exact persisted prompt is resolved.
        if (reconciledSelection.selectedId !== '__new__') {
          if (supportsDraftIdentity.current) { requestedDraft.current = null; }
          setShowOptimisticNewPrompt(false);
        }
        setSelectedId(reconciledSelection.selectedId);
        setSelectedPromptUuid(reconciledSelection.selectedPromptUuid);
        if (!supportsDraftIdentity.current && requestedDraft.current?.legacySaveUuid) {
          vscode.postMessage({ type: 'getSidebarState' });
        }
        setIsLoading(false);
        break;
      case 'sidebarState': {
        const state: SidebarState = msg.state;
        supportsDraftIdentity.current = msg.supportsDraftIdentity === true;
        supportsSelectionRequests.current = msg.supportsSelectionRequests === true;
        if (supportsSelectionRequests.current) { setDeleteRequiresReload(false); }
        const draft = requestedDraft.current;
        const confirmedLegacy = !supportsDraftIdentity.current && draft?.legacySaveUuid
          && state.selectedPromptUuid === draft.legacySaveUuid && promptCollectionsRef.current.prompts.some(
            p => p.id === state.selectedPromptId && p.promptUuid === state.selectedPromptUuid);
        if (confirmedLegacy && draft) {
          draft.promptUuid = state.selectedPromptUuid;
          setShowOptimisticNewPrompt(false);
          setSelectedId(state.selectedPromptId);
          setSelectedPromptUuid(state.selectedPromptUuid);
        } else if (!draft && (!supportsSelectionRequests.current || !selectionRequestId.current || msg.requestId === selectionRequestId.current)) {
          setSelectedId(state.selectedPromptId || null);
          setSelectedPromptUuid(state.selectedPromptUuid || null);
        }
        if (state.filters) {
          setSearch(state.filters.search || '');
          setStatusFilter(state.filters.status || []);
          setFavoritesOnly(state.filters.favorites || false);
          setCreatedAtFilter(state.filters.createdAt || 'all');
        }
        setSortField(state.sortField || defaultSidebarState.sortField);
        setSortOrder(state.sortOrder || defaultSidebarState.sortOrder);
        setViewMode(state.viewMode || defaultSidebarState.viewMode);
        setGroupBy(normalizeSidebarGroupBy(state.groupBy));
        setCollapsedGroups(state.collapsedGroups || {});
        setFilteredCollapsedGroups({});
        setHasHydratedState(true);
        break;
      }
      case 'sidebarSelectionChanged': {
        if (supportsSelectionRequests.current && selectionRequestId.current && msg.requestId !== selectionRequestId.current) { break; }
        if (!supportsSelectionRequests.current && requestedDraft.current && msg.id !== '__new__') { break; }
        const nextSelectedId = msg.id || null;
        requestedDraft.current = null;
        setShowOptimisticNewPrompt(nextSelectedId === '__new__');
        const matchingPrompt = nextSelectedId
          ? [...prompts, ...archivedPrompts].find(prompt => prompt.id === nextSelectedId)
          : null;
        setSelectedId(nextSelectedId);
        setSelectedPromptUuid(msg.promptUuid || matchingPrompt?.promptUuid || null);
        break;
      }
      case 'sidebarDraftResolved': {
        if (!requestedDraft.current || requestedDraft.current.requestId !== msg.requestId) { break; }
        const actual = msg.selection;
        if (actual?.id !== '__new__') {
          requestedDraft.current = null;
          setShowOptimisticNewPrompt(false);
          setSelectedId(actual?.id || null);
          setSelectedPromptUuid(actual?.promptUuid || null);
          break;
        }
        requestedDraft.current.promptUuid = actual.promptUuid;
        const { prompts, archivedPrompts } = promptCollectionsRef.current;
        const selection = reconcileSidebarSelection([...prompts, ...archivedPrompts], {
          selectedId: '__new__', selectedPromptUuid: actual.promptUuid,
        });
        setSelectedId(selection.selectedId);
        setSelectedPromptUuid(selection.selectedPromptUuid);
        if (selection.selectedId !== '__new__') {
          requestedDraft.current = null;
          setShowOptimisticNewPrompt(false);
        }
        break;
      }
      case 'sidebarDraftClosed': {
        const draft = requestedDraft.current;
        if (draft ? draft.promptUuid === msg.promptUuid : selectedId === '__new__' && selectedPromptUuid === msg.promptUuid) {
          requestedDraft.current = null;
          setShowOptimisticNewPrompt(false);
          setSelectedId(null);
          setSelectedPromptUuid(null);
        }
        break;
      }
      case 'promptDeleted':
        if (!msg.promptUuid || msg.promptUuid === selectedPromptUuid) { applyDeletedPromptState(String(msg.id || '')); }
        break;
      case 'triggerCreatePrompt':
        handleCreate();
        break;
      case 'promptSaving': {
        const id = String(msg.id || '').trim();
        const promptUuid = String(msg.promptUuid || '').trim();
        if (!id && !promptUuid) {
          break;
        }
        const draft = requestedDraft.current;
        if (draft && !supportsDraftIdentity.current && msg.saving && id === '__new__' && promptUuid) {
          draft.legacySaveUuid = promptUuid;
          draft.promptUuid = null;
          setShowOptimisticNewPrompt(true);
          setSelectedId('__new__');
          setSelectedPromptUuid(null);
        } else if (!draft) {
          const nextSavingSelection = reconcileSidebarPromptSavingSelection({ selectedId, selectedPromptUuid }, { id, promptUuid });
          if (nextSavingSelection.selectedPromptUuid !== selectedPromptUuid) {
            setSelectedPromptUuid(nextSavingSelection.selectedPromptUuid);
          }
        }
        setSavingPromptKeys(prev => updateSidebarPromptActivityKeys(prev, { id, promptUuid }, Boolean(msg.saving)));
        break;
      }
      case 'promptAiEnrichmentState': {
        const promptId = String(msg.promptId || '').trim();
        const promptUuid = String(msg.promptUuid || '').trim();
        if (!promptId && !promptUuid) {
          break;
        }
        setAiEnrichmentPromptKeys(prev => updateSidebarPromptActivityKeys(prev, {
          id: promptId,
          promptUuid,
        }, Boolean(msg.title || msg.description)));
        break;
      }
      case 'customGroups': {
        const groups = Array.isArray(msg.groups) ? msg.groups as PromptCustomGroup[] : [];
        setCustomGroups(groups);
        break;
      }
    }
  }, [applyDeletedPromptState, selectedId, selectedPromptUuid, showOptimisticNewPrompt, prompts, archivedPrompts]);

  useMessageListener(handleMessage);

  // Save state when it changes
  useEffect(() => {
    if (!hasHydratedState) {
      return;
    }
    const state: SidebarState = {
      selectedPromptId: selectedId,
      selectedPromptUuid,
      filters: filterState,
      sortField,
      sortOrder,
      viewMode,
      groupBy,
      collapsedGroups,
      panelWidth: 300,
    };
    vscode.postMessage({ type: 'saveSidebarState', state });
  }, [hasHydratedState, selectedId, selectedPromptUuid, filterState, sortField, sortOrder, viewMode, groupBy, collapsedGroups]);

  const filteredPrompts = useMemo(() => {
    let result = getSidebarPromptSearchPool(prompts, archivedPrompts, search);

    // Search across all fields
    if (search) {
      result = result.filter(prompt => matchesSidebarPromptSearch(prompt, search));
    }

    // Status filter
    if (statusFilter.length > 0) {
      result = result.filter(p => statusFilter.includes(p.status));
    }

    if (createdAtFilter !== 'all') {
      result = result.filter(p => matchesCreatedAtFilter(p.createdAt, createdAtFilter));
    }

    // Favorites
    if (favoritesOnly) {
      result = result.filter(p => p.favorite);
    }

    // Сортировка применяется к результатам поиска до группировки и закрепления нового промпта.
    result.sort((a, b) => compareSidebarPrompts(a, b, sortField, sortOrder));

    if (showOptimisticNewPrompt && !result.some(p => p.id === '__new__')) {
      result = [optimisticPrompt, ...result];
    }

    return result;
  }, [prompts, archivedPrompts, search, statusFilter, createdAtFilter, favoritesOnly, sortField, sortOrder, showOptimisticNewPrompt, optimisticPrompt]);

  const groupedPrompts = useMemo(
    () => groupSidebarPrompts(filteredPrompts, groupBy, customGroups, t('filter.noGroup')),
    [filteredPrompts, groupBy, customGroups, t],
  );

  const handleOpenPrompt = (id: string) => {
    if (id === '__new__' && requestedDraft.current) {
      const { promptUuid } = requestedDraft.current;
      if (promptUuid) { vscode.postMessage({ type: 'openPrompt', id, promptUuid, requestId: selectionRequestId.current }); }
      return;
    }
    const requestId = crypto.randomUUID();
    selectionRequestId.current = requestId;
    requestedDraft.current = null;
    setShowOptimisticNewPrompt(false);
    const matchingPrompt = [...prompts, ...archivedPrompts].find(prompt => prompt.id === id) || null;
    setSelectedId(id);
    setSelectedPromptUuid(matchingPrompt?.promptUuid || null);
    if (openPromptTimerRef.current !== null) {
      window.clearTimeout(openPromptTimerRef.current);
    }
    openPromptTimerRef.current = window.setTimeout(() => {
      openPromptTimerRef.current = null;
      const latestCollections = promptCollectionsRef.current;
      const latestPrompt = [...latestCollections.prompts, ...latestCollections.archivedPrompts]
        .find(prompt => prompt.id === id) || null;
      vscode.postMessage({ type: 'openPrompt', id, promptUuid: latestPrompt?.promptUuid || undefined, requestId });
    }, OPEN_PROMPT_DEBOUNCE_MS);
  };

  const handleCreate = () => {
    if (openPromptTimerRef.current !== null) {
      window.clearTimeout(openPromptTimerRef.current);
      openPromptTimerRef.current = null;
    }
    const requestId = crypto.randomUUID();
    selectionRequestId.current = requestId;
    requestedDraft.current = { requestId, promptUuid: null };
    setShowOptimisticNewPrompt(true);
    setSelectedId('__new__');
    setSelectedPromptUuid(null);
    vscode.postMessage({ type: 'createPrompt', requestId });
  };

  const handleDelete = (prompt: PromptConfig) => {
    if (prompt.id !== '__new__') {
      if (!supportsSelectionRequests.current) { setDeleteRequiresReload(true); return; }
      vscode.postMessage({ type: 'deleteStoredPrompt', id: prompt.id, promptUuid: prompt.promptUuid, archived: prompt.archived });
      return;
    }
    const promptUuid = requestedDraft.current?.promptUuid || selectedPromptUuid;
    if (!promptUuid) { return; }
    requestedDraft.current = null;
    if (openPromptTimerRef.current !== null) {
      window.clearTimeout(openPromptTimerRef.current);
      openPromptTimerRef.current = null;
    }
    applyDeletedPromptState(prompt.id);
    vscode.postMessage({ type: 'deletePrompt', id: prompt.id, promptUuid });
  };

  const handleDuplicate = (id: string) => {
    vscode.postMessage({ type: 'duplicatePrompt', id });
  };

  const handleToggleFavorite = (id: string) => {
    vscode.postMessage({ type: 'toggleFavorite', id });
  };

  const handleImport = () => {
    vscode.postMessage({ type: 'importPrompt' });
  };

  const handleExport = (id: string) => {
    vscode.postMessage({ type: 'exportPrompt', id });
  };

  const handleUpdateStatus = (id: string, status: PromptStatus) => {
    setPrompts(prev => prev.map(prompt => (
      prompt.id === id ? { ...prompt, status } : prompt
    )));
    setArchivedPrompts(prev => prev.map(prompt => (
      prompt.id === id ? { ...prompt, status } : prompt
    )));
    vscode.postMessage({ type: 'updatePromptStatus', id, status });
  };

  const handleToggleGroup = (collapseKey: string) => {
    if (shouldAutoExpandGroups) {
      setFilteredCollapsedGroups(prev => toggleSidebarGroupCollapsedState(prev, collapseKey));
      return;
    }

    setCollapsedGroups(prev => toggleSidebarGroupCollapsedState(prev, collapseKey));
  };

  const totalPromptCount = useMemo(() => {
    const baseCount = search.trim()
      ? prompts.length + archivedPrompts.length
      : prompts.length;
    return baseCount + (showOptimisticNewPrompt ? 1 : 0);
  }, [search, prompts.length, archivedPrompts.length, showOptimisticNewPrompt]);

  return (
    <div style={styles.container}>
      {deleteRequiresReload && <div role="status">{t('sidebar.reloadForDelete')}</div>}
      <Toolbar
        onCreateNew={handleCreate}
        onImport={handleImport}
        onToggleFilters={() => setShowFilters(!showFilters)}
        onToggleViewSettings={() => setShowViewSettings(!showViewSettings)}
        showFilters={showFilters}
        showViewSettings={showViewSettings}
      />
      <SearchBar value={search} onChange={setSearch} />
      {(showFilters || showViewSettings) && (
        <div style={styles.controlsContainer}>
          {showFilters && (
            <FilterBar
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              createdAtFilter={createdAtFilter}
              onCreatedAtFilterChange={setCreatedAtFilter}
              favoritesOnly={favoritesOnly}
              onFavoritesChange={setFavoritesOnly}
            />
          )}
          {showViewSettings && (
            <FilterBar
              mode="view-settings"
              sortField={sortField}
              onSortFieldChange={setSortField}
              sortOrder={sortOrder}
              onSortOrderChange={setSortOrder}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              groupBy={groupBy}
              onGroupByChange={setGroupBy}
            />
          )}
        </div>
      )}
      <div style={styles.listContainer}>
        <PromptHoverPreview prompts={filteredPrompts}>
          <PromptList
            groups={groupedPrompts}
            viewMode={viewMode}
            collapsedGroups={effectiveCollapsedGroups}
            selectedId={selectedId}
            savingPromptKeys={savingPromptKeys}
            aiEnrichmentPromptKeys={aiEnrichmentPromptKeys}
            isLoading={isLoading}
            customGroups={customGroups}
            onToggleGroup={handleToggleGroup}
            onOpen={handleOpenPrompt}
            onDelete={handleDelete}
            onDuplicate={handleDuplicate}
            onToggleFavorite={handleToggleFavorite}
            onExport={handleExport}
            onUpdateStatus={handleUpdateStatus}
          />
        </PromptHoverPreview>
      </div>
      <div style={styles.footer}>
        <span style={styles.count}>{filteredPrompts.length} / {totalPromptCount} {t('sidebar.promptCount')}</span>
      </div>
    </div>
  );
};

const styles: Record<string, React.CSSProperties> = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    height: '100vh',
    overflow: 'hidden',
  },
  listContainer: {
    flex: 1,
    overflowY: 'auto',
    overflowX: 'hidden',
  },
  controlsContainer: {
    display: 'flex',
    flexDirection: 'column',
    gap: '8px',
    padding: '0 8px 8px',
    borderBottom: '1px solid var(--vscode-panel-border)',
  },
  footer: {
    padding: '4px 8px',
    borderTop: '1px solid var(--vscode-panel-border)',
    fontSize: '11px',
    color: 'var(--vscode-descriptionForeground)',
    textAlign: 'center',
  },
  count: {},
};
