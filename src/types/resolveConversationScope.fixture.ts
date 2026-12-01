import { resolveConversationScope } from './resolveConversationScope';

const catalog = { revision: 'rev-1', scopes: [{ scopeId: 'a', parentIds: [] }, { scopeId: 'b', parentIds: ['a'] }] };
const resource = { type: 'conversation' as const, id: 'conversation-1' };
const eligibility = { resourceId: resource.id, revision: catalog.revision, eligibleIds: ['a', 'b'] };
const cases = [
  ['ambiguous', { resource, catalog, eligibility }, 'resolved', 'ambiguous'],
  ['saved manual', { resource, catalog, eligibility, savedManualScopeId: 'b' }, 'resolved', 'selected'],
  ['ineligible saved becomes automatic', { resource, catalog, eligibility: { ...eligibility, eligibleIds: ['a'] }, savedManualScopeId: 'b' }, 'resolved', 'selected'],
  ['unassigned', { resource, catalog, eligibility: { ...eligibility, eligibleIds: [] } }, 'resolved', 'unassigned'],
  ['stale submission', { resource, catalog, eligibility, submittedChoice: { scopeId: 'a', revision: 'old' } }, 'stale', null],
  ['resource mismatch', { resource, catalog, eligibility: { ...eligibility, resourceId: 'other' } }, 'invalid', null],
  ['revision mismatch', { resource, catalog, eligibility: { ...eligibility, revision: 'old' } }, 'invalid', null],
  ['missing catalog entry', { resource, catalog, eligibility: { ...eligibility, eligibleIds: ['missing'] } }, 'invalid', null],
] as const;

for (const [name, input, status, resolution] of cases) {
  const result = resolveConversationScope(input);
  if (result.status !== status || (result.status === 'resolved' && result.binding.resolution !== resolution)) {
    throw new Error(`${name}: unexpected resolution`);
  }
}
const retained = resolveConversationScope({ resource, catalog, eligibility, savedManualScopeId: 'b' });
if (retained.status !== 'resolved' || retained.binding.resolution !== 'selected' ||
    retained.binding.scopeId !== 'b' || retained.binding.selectionSource !== 'manual') throw new Error('manual selection not retained');
const automatic = resolveConversationScope({ resource, catalog, eligibility: { ...eligibility, eligibleIds: ['a'] }, savedManualScopeId: 'b' });
if (automatic.status !== 'resolved' || automatic.binding.resolution !== 'selected' ||
    automatic.binding.scopeId !== 'a' || automatic.binding.selectionSource !== 'automatic') throw new Error('sole eligible scope not selected');
const submitted = resolveConversationScope({ resource, catalog, eligibility, savedManualScopeId: 'a',
  submittedChoice: { scopeId: 'b', revision: 'rev-1' } });
if (submitted.status !== 'resolved' || submitted.binding.resolution !== 'selected' ||
    submitted.binding.scopeId !== 'b' || submitted.binding.selectionSource !== 'manual' ||
    submitted.binding.resourceId !== resource.id || submitted.binding.revision !== catalog.revision ||
    submitted.binding.parentIds.length !== 1 || submitted.binding.parentIds[0] !== 'a' ||
    submitted.binding.parentIds === catalog.scopes[1].parentIds) throw new Error('submitted choice was not bound to the exact catalog state');
const ineligible = resolveConversationScope({ resource, catalog,
  eligibility: { ...eligibility, eligibleIds: ['a'] }, submittedChoice: { scopeId: 'b', revision: 'rev-1' } });
if (ineligible.status !== 'invalid') throw new Error('ineligible submitted choice fell back automatically');
const multiple = resolveConversationScope({ resource, catalog, eligibility });
if (multiple.status !== 'resolved' || multiple.binding.resolution !== 'ambiguous' ||
    multiple.binding.choices.length !== 2 || multiple.binding.choices[0] !== 'a' ||
    multiple.binding.choices[1] !== 'b') throw new Error('ambiguous choices differ from eligibility');
console.log(`${cases.length + 5} conversation scope fixtures passed`);
