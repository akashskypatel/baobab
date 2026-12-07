import { evaluateDirectScopeEligibility, type DirectScopeGrantSnapshot, type ScopeDiscoveryDecision } from './evaluateDirectScopeEligibility';
import type { ScopeCatalogSnapshot } from './resolveConversationScope';
import { resolveConversationScope } from './resolveConversationScope';

const principal = { principalId: 'principal-a' };
const resource = { resourceId: 'resource-a', status: 'active' as const };
const catalog: ScopeCatalogSnapshot = { revision: 'catalog-r1', scopes: [
  { scopeId: 'parent', parentIds: [] },
  { scopeId: 'child', parentIds: ['parent'] },
  { scopeId: 'sibling', parentIds: ['parent'] },
  { scopeId: 'unrelated', parentIds: [] },
] };
const discoveryDecision: ScopeDiscoveryDecision = {
  principalId: principal.principalId,
  resourceId: resource.resourceId,
  destination: 'scope-eligibility-discovery',
  operation: 'discover-scope-eligibility',
  policyRevision: 'policy-r1',
  expiresAtMs: 2_000,
  outcome: 'allow',
};
const grants: DirectScopeGrantSnapshot = {
  principalId: principal.principalId,
  resourceId: resource.resourceId,
  catalogRevision: catalog.revision,
  policyRevision: 'policy-r1',
  scopeIds: ['child'],
};
const input = { principal, resource, catalog, currentPolicyRevision: 'policy-r1', discoveryDecision, grants, nowEpochMs: 1_000 };
const result = evaluateDirectScopeEligibility(input);
if (result.status !== 'eligible' || result.eligibility.resourceId !== 'resource-a' ||
    result.eligibility.revision !== 'catalog-r1' || result.eligibility.eligibleIds.join(',') !== 'child') {
  throw new Error('exact direct grant not returned');
}
const conversationResource = { type: 'conversation' as const, id: result.eligibility.resourceId };
const selected = resolveConversationScope({ resource: conversationResource, catalog, eligibility: result.eligibility });
if (selected.status !== 'resolved' || selected.binding.resolution !== 'selected' || selected.binding.scopeId !== 'child' ||
    selected.binding.parentIds?.join(',') !== 'parent') throw new Error('direct grant composition selected incorrectly');
if (result.eligibility.eligibleIds.includes('parent') || result.eligibility.eligibleIds.includes('sibling')) {
  throw new Error('derived parent or sibling entered eligibility');
}

for (const scopeId of ['parent', 'unrelated'] as const) {
  const direct = evaluateDirectScopeEligibility({ ...input, grants: { ...grants, scopeIds: [scopeId] } });
  if (direct.status !== 'eligible' || direct.eligibility.eligibleIds.length !== 1 ||
      direct.eligibility.eligibleIds[0] !== scopeId) throw new Error(`${scopeId}: direct grant inferred another scope`);
  const resolved = resolveConversationScope({ resource: conversationResource, catalog, eligibility: direct.eligibility });
  if (resolved.status !== 'resolved' || resolved.binding.resolution !== 'selected' ||
      resolved.binding.scopeId !== scopeId) throw new Error(`${scopeId}: direct grant did not select exact scope`);
}

const empty = evaluateDirectScopeEligibility({ ...input, grants: { ...grants, scopeIds: [] } });
if (empty.status !== 'eligible' || empty.eligibility.eligibleIds.length !== 0) throw new Error('valid empty grants not preserved');
const unassigned = resolveConversationScope({ resource: conversationResource, catalog, eligibility: empty.eligibility });
if (unassigned.status !== 'resolved' || unassigned.binding.resolution !== 'unassigned' || unassigned.binding.scopeId !== null) {
  throw new Error('eligible empty grants must remain unassigned');
}
const replayed = resolveConversationScope({ resource: { type: 'conversation', id: 'different-local-conversation' }, catalog,
  eligibility: result.eligibility });
if (replayed.status !== 'invalid') throw new Error('eligibility replayed across conversation resources');

const cases = [
  ['resource mismatch', { ...input, grants: { ...grants, resourceId: 'resource-b' } }, 'denied'],
  ['principal mismatch', { ...input, grants: { ...grants, principalId: 'principal-b' } }, 'denied'],
  ['discovery operation mismatch', { ...input, discoveryDecision: { ...discoveryDecision, operation: 'use-scope' as const } }, 'denied'],
  ['discovery destination mismatch', { ...input, discoveryDecision: { ...discoveryDecision, destination: 'scope-specific' as const } }, 'denied'],
  ['discovery revoked', { ...input, discoveryDecision: { ...discoveryDecision, outcome: 'revoked' as const } }, 'denied'],
  ['expired decision', { ...input, nowEpochMs: 2_000 }, 'denied'],
  ['stale catalog', { ...input, catalog: { ...catalog, revision: 'catalog-r2' } }, 'stale'],
  ['stale grant catalog', { ...input, grants: { ...grants, catalogRevision: 'catalog-r2' } }, 'stale'],
  ['stale policy', { ...input, currentPolicyRevision: 'policy-r2' }, 'stale'],
  ['unknown direct grant', { ...input, grants: { ...grants, scopeIds: ['missing'] } }, 'invalid'],
  ['duplicate direct grant', { ...input, grants: { ...grants, scopeIds: ['child', 'child'] } }, 'invalid'],
  ['inactive resource', { ...input, resource: { ...resource, status: 'revoked' as const } }, 'denied'],
] as const;

const statusOf = (candidate: unknown) => evaluateDirectScopeEligibility(candidate as Parameters<typeof evaluateDirectScopeEligibility>[0]).status;
for (const [name, candidate, expected] of cases) {
  const actual = statusOf(candidate);
  if (actual !== expected) throw new Error(`${name}: expected ${expected}, got ${actual}`);
}
console.log(`${cases.length + 4} direct eligibility fixtures passed`);
