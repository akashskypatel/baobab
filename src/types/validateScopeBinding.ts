import type { ScopeBinding } from './scopeBinding';

export type ScopeBindingValidation =
  | { status: 'valid'; binding: ScopeBinding }
  | { status: 'invalid' }
  | { status: 'stale' };

export function validateScopeBinding(value: unknown, currentRevision: string): ScopeBindingValidation {
  const nonempty = (item: unknown): item is string => typeof item === 'string' && item.trim().length > 0;
  const distinctIds = (items: unknown): items is string[] => Array.isArray(items) &&
    Array.from(items).every(nonempty) && new Set(items).size === items.length;

  if (!nonempty(currentRevision) || !value || typeof value !== 'object' || Array.isArray(value)) {
    return { status: 'invalid' };
  }
  const record = value as Record<string, unknown>;
  if (!nonempty(record.resourceId) || !nonempty(record.revision)) return { status: 'invalid' };

  let binding: ScopeBinding;
  if (record.resolution === 'selected' && nonempty(record.scopeId) && distinctIds(record.parentIds) &&
      (record.selectionSource === 'automatic' || record.selectionSource === 'manual') && record.choices === null) {
    binding = { resolution: 'selected', scopeId: record.scopeId, revision: record.revision,
      parentIds: [...record.parentIds], resourceId: record.resourceId, selectionSource: record.selectionSource, choices: null };
  } else if (record.resolution === 'ambiguous' && record.scopeId === null && record.parentIds === null &&
      record.selectionSource === null && distinctIds(record.choices) && record.choices.length >= 2) {
    const [first, second, ...rest] = record.choices;
    binding = { resolution: 'ambiguous', scopeId: null, revision: record.revision, parentIds: null,
      resourceId: record.resourceId, selectionSource: null, choices: [first, second, ...rest] };
  } else if (record.resolution === 'unassigned' && record.scopeId === null && record.parentIds === null &&
      record.selectionSource === null && record.choices === null) {
    binding = { resolution: 'unassigned', scopeId: null, revision: record.revision, parentIds: null,
      resourceId: record.resourceId, selectionSource: null, choices: null };
  } else {
    return { status: 'invalid' };
  }
  return binding.revision === currentRevision ? { status: 'valid', binding } : { status: 'stale' };
}
