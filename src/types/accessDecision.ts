export interface AccessRequestBinding {
  principal: string;
  operation: string;
  resource: string;
  /** Trusted, credential-free recipient identity; never a URL with sensitive components. */
  destination: string;
}

export interface TrustedAccessPolicy {
  revision: string;
  expiresAtMs: number;
  principal: string;
  operation: string;
  resource: string;
  destination: string;
  allowed: boolean;
}

export interface AccessDecision {
  principal: string;
  operation: string;
  resource: string;
  destination: string;
  policyRevision: string;
  expiry: number;
  outcome: 'allow' | 'deny';
}

export type AccessDecisionResult =
  | { status: 'decided'; decision: AccessDecision }
  | { status: 'invalid' }
  | { status: 'stale-policy' };

const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const safeTime = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

/** Evaluates trusted, already-authenticated request facts; it does not verify credentials or persist an audit record. */
export function decideAccess(input: {
  request: AccessRequestBinding;
  currentPolicyRevision: string;
  policy: TrustedAccessPolicy;
  nowEpochMs: number;
}): AccessDecisionResult {
  const { request, currentPolicyRevision, policy, nowEpochMs } = input;
  if (!request || !policy || !nonempty(request.principal) || !nonempty(request.operation) ||
      !nonempty(request.resource) || !nonempty(request.destination) || !nonempty(currentPolicyRevision) ||
      !nonempty(policy.revision) || !nonempty(policy.principal) || !nonempty(policy.operation) ||
      !nonempty(policy.resource) || !nonempty(policy.destination) || !safeTime(policy.expiresAtMs) ||
      !safeTime(nowEpochMs) || typeof policy.allowed !== 'boolean') return { status: 'invalid' };
  if (policy.revision !== currentPolicyRevision) return { status: 'stale-policy' };

  const matches = request.principal === policy.principal && request.operation === policy.operation &&
    request.resource === policy.resource && request.destination === policy.destination;
  return { status: 'decided', decision: {
    principal: request.principal,
    operation: request.operation,
    resource: request.resource,
    destination: request.destination,
    policyRevision: policy.revision,
    expiry: policy.expiresAtMs,
    outcome: matches && policy.allowed && nowEpochMs < policy.expiresAtMs ? 'allow' : 'deny',
  } };
}
