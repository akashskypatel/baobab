import type { ScopeBinding } from './scopeBinding';

export interface ScopeCatalogSnapshot {
  revision: string;
  scopes: readonly { scopeId: string; parentIds: readonly string[] }[];
}

export interface ScopeEligibility {
  resourceId: string;
  revision: string;
  eligibleIds: readonly string[];
}

export type ScopeResolution =
  | { status: 'resolved'; binding: ScopeBinding }
  | { status: 'invalid' }
  | { status: 'stale' };

export function resolveConversationScope(input: {
  resource: { type: 'conversation'; id: string };
  catalog: ScopeCatalogSnapshot;
  eligibility: ScopeEligibility;
  savedManualScopeId?: string;
  submittedChoice?: { scopeId: string; revision: string };
}): ScopeResolution {
  const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
  const distinct = (values: readonly string[]) => Array.from(values).every(nonempty) && new Set(values).size === values.length;
  const { resource, catalog, eligibility, savedManualScopeId, submittedChoice } = input;
  if (resource.type !== 'conversation' || !nonempty(resource.id) || !nonempty(catalog.revision) ||
      eligibility.resourceId !== resource.id || eligibility.revision !== catalog.revision ||
      !Array.isArray(catalog.scopes) || !Array.isArray(eligibility.eligibleIds) || !distinct(eligibility.eligibleIds) ||
      (savedManualScopeId !== undefined && !nonempty(savedManualScopeId)) ||
      (submittedChoice !== undefined && (!nonempty(submittedChoice.scopeId) || !nonempty(submittedChoice.revision)))) {
    return { status: 'invalid' };
  }
  const scopes = new Map<string, readonly string[]>();
  for (const scope of catalog.scopes) {
    if (!scope || !nonempty(scope.scopeId) || !Array.isArray(scope.parentIds) ||
        !distinct(scope.parentIds) || scopes.has(scope.scopeId)) return { status: 'invalid' };
    scopes.set(scope.scopeId, scope.parentIds);
  }
  if (eligibility.eligibleIds.some((id) => !scopes.has(id))) return { status: 'invalid' };
  if (submittedChoice && submittedChoice.revision !== catalog.revision) return { status: 'stale' };
  if (submittedChoice && !eligibility.eligibleIds.includes(submittedChoice.scopeId)) return { status: 'invalid' };

  const selectedId = submittedChoice?.scopeId ??
    (savedManualScopeId && eligibility.eligibleIds.includes(savedManualScopeId) ? savedManualScopeId : undefined) ??
    (eligibility.eligibleIds.length === 1 ? eligibility.eligibleIds[0] : undefined);
  const common = { revision: catalog.revision, resourceId: resource.id };
  if (selectedId) return { status: 'resolved', binding: { ...common, resolution: 'selected', scopeId: selectedId,
    parentIds: [...scopes.get(selectedId)!], selectionSource: submittedChoice || selectedId === savedManualScopeId ? 'manual' : 'automatic', choices: null } };
  if (eligibility.eligibleIds.length >= 2) {
    const [first, second, ...rest] = eligibility.eligibleIds;
    return { status: 'resolved', binding: { ...common, resolution: 'ambiguous', scopeId: null, parentIds: null,
      selectionSource: null, choices: [first, second, ...rest] } };
  }
  return { status: 'resolved', binding: { ...common, resolution: 'unassigned', scopeId: null, parentIds: null,
    selectionSource: null, choices: null } };
}
