import type { ScopeCatalogSnapshot, ScopeEligibility } from './resolveConversationScope';

export interface VerifiedScopePrincipal {
  principalId: string;
}

export interface EnrolledScopeResource {
  resourceId: string;
  status: 'pending' | 'active' | 'revoked' | 'expired';
}

export interface ScopeDiscoveryDecision {
  principalId: string;
  resourceId: string;
  destination: 'scope-eligibility-discovery';
  operation: 'discover-scope-eligibility';
  policyRevision: string;
  expiresAtMs: number;
  outcome: 'allow' | 'deny' | 'revoked';
}

export interface DirectScopeGrantSnapshot {
  principalId: string;
  resourceId: string;
  catalogRevision: string;
  policyRevision: string;
  scopeIds: readonly string[];
}

export type DirectScopeEligibilityResult =
  | { status: 'eligible'; eligibility: ScopeEligibility }
  | { status: 'stale'; reason: 'catalog-revision' | 'policy-revision' }
  | { status: 'denied'; reason: 'resource-not-active' | 'discovery-not-allowed' | 'decision-expired' | 'binding-mismatch' }
  | { status: 'invalid' };

const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const safeTime = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const distinctIds = (values: unknown): values is readonly string[] => Array.isArray(values) &&
  Array.from(values).every(nonempty) && new Set(values).size === values.length;

export function evaluateDirectScopeEligibility(input: {
  principal: VerifiedScopePrincipal;
  resource: EnrolledScopeResource;
  catalog: ScopeCatalogSnapshot;
  currentPolicyRevision: string;
  discoveryDecision: ScopeDiscoveryDecision;
  grants: DirectScopeGrantSnapshot;
  nowEpochMs: number;
}): DirectScopeEligibilityResult {
  const { principal, resource, catalog, currentPolicyRevision, discoveryDecision, grants, nowEpochMs } = input;
  if (!principal || !nonempty(principal.principalId) || !resource || !nonempty(resource.resourceId) ||
      !catalog || !nonempty(catalog.revision) || !Array.isArray(catalog.scopes) ||
      !nonempty(currentPolicyRevision) || !discoveryDecision || !grants || !safeTime(nowEpochMs)) return { status: 'invalid' };
  if (resource.status !== 'active') return { status: 'denied', reason: 'resource-not-active' };
  if (discoveryDecision.destination !== 'scope-eligibility-discovery' ||
      discoveryDecision.operation !== 'discover-scope-eligibility' ||
      discoveryDecision.principalId !== principal.principalId || discoveryDecision.resourceId !== resource.resourceId ||
      grants.principalId !== principal.principalId || grants.resourceId !== resource.resourceId) {
    return { status: 'denied', reason: 'binding-mismatch' };
  }
  if (discoveryDecision.policyRevision !== currentPolicyRevision || grants.policyRevision !== currentPolicyRevision) {
    return { status: 'stale', reason: 'policy-revision' };
  }
  if (catalog.revision !== grants.catalogRevision) return { status: 'stale', reason: 'catalog-revision' };
  if (!safeTime(discoveryDecision.expiresAtMs)) return { status: 'invalid' };
  if (discoveryDecision.outcome !== 'allow') return { status: 'denied', reason: 'discovery-not-allowed' };
  if (discoveryDecision.expiresAtMs <= nowEpochMs) return { status: 'denied', reason: 'decision-expired' };
  if (!distinctIds(grants.scopeIds)) return { status: 'invalid' };
  const catalogIds = new Set<string>();
  for (const scope of catalog.scopes) {
    if (!scope || !nonempty(scope.scopeId) || !distinctIds(scope.parentIds) || catalogIds.has(scope.scopeId)) return { status: 'invalid' };
    catalogIds.add(scope.scopeId);
  }
  if (grants.scopeIds.some((scopeId) => !catalogIds.has(scopeId))) return { status: 'invalid' };
  return { status: 'eligible', eligibility: {
    resourceId: resource.resourceId,
    revision: catalog.revision,
    eligibleIds: [...grants.scopeIds],
  } };
}
