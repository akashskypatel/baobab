import { validateScopeBinding } from './validateScopeBinding';

const selected = { resolution: 'selected', scopeId: 'scope-a', revision: 'rev-1',
  parentIds: [], resourceId: 'resource-a', selectionSource: 'automatic', choices: null };
const ambiguous = { resolution: 'ambiguous', scopeId: null, revision: 'rev-1',
  parentIds: null, resourceId: 'resource-a', selectionSource: null, choices: ['scope-a', 'scope-b'] };
const unassigned = { resolution: 'unassigned', scopeId: null, revision: 'rev-1',
  parentIds: null, resourceId: 'resource-a', selectionSource: null, choices: null };

const fixtures: Array<[string, unknown, string, 'valid' | 'invalid' | 'stale']> = [
  ['selected root', selected, 'rev-1', 'valid'],
  ['ambiguous', ambiguous, 'rev-1', 'valid'],
  ['unassigned', unassigned, 'rev-1', 'valid'],
  ['empty resource', { ...selected, resourceId: '' }, 'rev-1', 'invalid'],
  ['empty revision', { ...selected, revision: '' }, 'rev-1', 'invalid'],
  ['empty parent', { ...selected, parentIds: [''] }, 'rev-1', 'invalid'],
  ['duplicate parents', { ...selected, parentIds: ['p', 'p'] }, 'rev-1', 'invalid'],
  ['sparse parent', { ...selected, parentIds: new Array(1) }, 'rev-1', 'invalid'],
  ['duplicate choices', { ...ambiguous, choices: ['scope-a', 'scope-a'] }, 'rev-1', 'invalid'],
  ['sparse choices', { ...ambiguous, choices: ['scope-a', , 'scope-b'] }, 'rev-1', 'invalid'],
  ['stale choices', ambiguous, 'rev-2', 'stale'],
];

for (const [name, value, revision, expected] of fixtures) {
  const actual = validateScopeBinding(value, revision).status;
  if (actual !== expected) throw new Error(`${name}: expected ${expected}, got ${actual}`);
}

console.log(`${fixtures.length} scope binding fixtures passed`);
