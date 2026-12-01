import type { Prompt } from '../types/prompt.js';
import { areFieldValuesEqual } from './promptExternalSync.js';

/** Предыдущее значение поля в исходной форме. Отсутствие before означает, что поле ещё не было задано. */
export interface PromptFieldChange { field: keyof Prompt; before?: Prompt[keyof Prompt] }

/** Принимает внешние изменения, пока пользователь не изменил то же поле с момента показанной ему версии. */
export function applyPromptFieldChanges(current: Prompt, saved: Prompt, changes: PromptFieldChange[], generatedTitle = false): Prompt {
	const next = { ...current };
	for (const { field, before } of changes) {
		if (areFieldValuesEqual(current[field], before) || (generatedTitle && field === 'title' && !current.title)) {
			Object.assign(next, { [field]: saved[field] });
		}
	}
	return { ...next, updatedAt: saved.updatedAt };
}

/** После успешного локального переноса страница принимает новое имя папки вместе с внешними полями. */
export function mergeEnrichedPrompt(current: Prompt, saved: Prompt, changes: PromptFieldChange[]): Prompt {
	return { ...applyPromptFieldChanges(current, saved, changes, true), id: saved.id, promptUuid: saved.promptUuid };
}

/** Привязывает папку по UUID, сохраняя правки черновика, поступившие во время первой записи. */
export function adoptCreatedPromptId<T extends { id: string; promptUuid: string }>(
	draft: T, savedId?: string, savedUuid?: string,
): T {
	return !draft.id && savedId && savedUuid && savedUuid === draft.promptUuid ? { ...draft, id: savedId } : draft;
}

/** Проверяет принадлежность состояния фонового обогащения текущему промпту. */
export function shouldApplyPromptAiEnrichmentState(
	promptId: string | null | undefined,
	promptUuid: string | null | undefined,
	currentPromptId?: string | null,
	currentPromptUuid?: string | null,
	activeSaveId?: string | null,
): boolean {
	const normalizedPromptUuid = (promptUuid || '').trim();
	const normalizedCurrentPromptUuid = (currentPromptUuid || '').trim();
	if (normalizedPromptUuid && normalizedCurrentPromptUuid) {
		return normalizedPromptUuid === normalizedCurrentPromptUuid;
	}

	const normalizedPromptId = (promptId || '').trim();
	if (!normalizedPromptId) {
		return false;
	}

	const normalizedCurrentPromptId = (currentPromptId || '').trim();
	const normalizedActiveSaveId = (activeSaveId || '').trim();

	return normalizedPromptId === normalizedCurrentPromptId
		|| normalizedPromptId === normalizedActiveSaveId;
}

export function shouldApplyPromptSaveResult(
	promptId: string | null | undefined,
	promptUuid: string | null | undefined,
	previousPromptId?: string | null,
	currentPromptId?: string | null,
	currentPromptUuid?: string | null,
	activeSaveId?: string | null,
	movedFromId?: string,
	requestId?: string, activeRequestId?: string | null,
): boolean {
	const normalizedPromptUuid = (promptUuid || '').trim();
	const normalizedCurrentPromptUuid = (currentPromptUuid || '').trim();
	const normalizedPromptId = (promptId || '').trim();
	const normalizedPreviousPromptId = (previousPromptId || '').trim();
	const normalizedCurrentPromptId = (currentPromptId || '').trim();
	const normalizedActiveSaveId = (activeSaveId || '').trim();
	if (requestId && activeRequestId && requestId !== activeRequestId) { return false; }
	if (normalizedPromptUuid && normalizedCurrentPromptUuid) {
		// ID активного запроса сбрасывается при смене формы и подтверждает всю цепочку её локальных переносов.
		if (requestId && activeRequestId && requestId === activeRequestId) {
			return normalizedPromptUuid === normalizedCurrentPromptUuid;
		}
		// Во время запроса страница могла принять промежуточное локальное переименование.
		const previousId = movedFromId && movedFromId === normalizedCurrentPromptId ? movedFromId : normalizedPreviousPromptId;
		return shouldApplySavedPromptToPanel(normalizedPromptId, normalizedPromptUuid,
			normalizedCurrentPromptId === '__new__' ? '' : normalizedCurrentPromptId,
			normalizedCurrentPromptUuid, previousId);
	}

	return Boolean(
		(normalizedPromptId && normalizedPromptId === normalizedCurrentPromptId)
		|| (normalizedPreviousPromptId && normalizedPreviousPromptId === normalizedCurrentPromptId)
		|| (normalizedActiveSaveId && normalizedPromptId === normalizedActiveSaveId)
		|| (normalizedActiveSaveId && normalizedPreviousPromptId === normalizedActiveSaveId),
	);
}

export function shouldApplySavedPromptToPanel(
	savedPromptId: string | null | undefined,
	savedPromptUuid: string | null | undefined,
	livePromptId?: string | null,
	livePromptUuid?: string | null,
	previousPromptId?: string | null,
): boolean {
	const normalizedSavedPromptUuid = (savedPromptUuid || '').trim();
	const normalizedLivePromptUuid = (livePromptUuid || '').trim();
	const normalizedSavedPromptId = (savedPromptId || '').trim();
	const normalizedLivePromptId = (livePromptId || '').trim();
	const normalizedPreviousPromptId = (previousPromptId || '').trim();

	const uuidMatch = Boolean(normalizedSavedPromptUuid && normalizedLivePromptUuid && normalizedSavedPromptUuid === normalizedLivePromptUuid);

	/** Новый промпт (ещё нет id/директории) — совпадение определяется только по UUID */
	if (!normalizedLivePromptId) {
		if (uuidMatch) {
			return true;
		}
		/** UUID не совпали или отсутствуют — отклоняем для безопасности */
		return false;
	}

	const idMatch = normalizedLivePromptId === normalizedSavedPromptId
		|| Boolean(normalizedPreviousPromptId && normalizedLivePromptId === normalizedPreviousPromptId);

	/**
	 * Существующий промпт: если оба UUID доступны — требуем совпадение И uuid, И id/path.
	 * Это предотвращает применение результата при совпадении UUID, но расхождении папки.
	 */
	if (normalizedSavedPromptUuid && normalizedLivePromptUuid) {
		return uuidMatch && idMatch;
	}

	/** Нет UUID (легаси) — используем только сопоставление по id/path */
	return idMatch;
}

export function shouldNotifyReservedArchiveRename(
	requestedIdBase: string | null | undefined,
	savedId: string | null | undefined,
	previousId?: string | null,
): boolean {
	const normalizedRequestedIdBase = (requestedIdBase || '').trim();
	if (normalizedRequestedIdBase !== 'archive') {
		return false;
	}

	const normalizedSavedId = (savedId || '').trim();
	const normalizedPreviousId = (previousId || '').trim();
	return Boolean(normalizedSavedId) && normalizedSavedId !== normalizedPreviousId;
}

export function buildReservedArchiveRenameNotice(savedId: string, locale: 'en' | 'ru'): string {
	const normalizedSavedId = savedId.trim();
	if (locale === 'ru') {
		return `Имя папки "archive" зарезервировано для архивации в Трекере. Промпт сохранён как "${normalizedSavedId}".`;
	}

	return `The folder name "archive" is reserved for Tracker archiving. The prompt was saved as "${normalizedSavedId}".`;
}
