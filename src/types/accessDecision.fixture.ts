import { decideAccess } from './accessDecision.js';

function assert(condition: unknown, label: string): asserts condition {
  if (!condition) throw new Error(`FAIL ${label}`);
}

const request = { principal: 'user-17', operation: 'read', resource: 'scope-a', destination: 'service-1' };
const policy = { revision: 'p1', expiresAtMs: 100, ...request, allowed: true };
const run = (overrides: {
  request?: Partial<typeof request>;
  policy?: Partial<typeof policy>;
  currentPolicyRevision?: string;
  nowEpochMs?: number;
} = {}) => decideAccess({
  request: { ...request, ...overrides.request },
  currentPolicyRevision: overrides.currentPolicyRevision ?? 'p1',
  policy: { ...policy, ...overrides.policy },
  nowEpochMs: overrides.nowEpochMs ?? 99,
});
const denies = (result: ReturnType<typeof run>): boolean => result.status === 'decided' && result.decision.outcome === 'deny';
const allows = (result: ReturnType<typeof run>): boolean => result.status === 'decided' && result.decision.outcome === 'allow';

assert(allows(run()), 'exact binding allows');
for (const key of ['principal', 'operation', 'resource', 'destination'] as const) {
  const result = run({ request: { [key]: `other-${key}` } });
  assert(denies(result), `mismatched ${key} denies`);
}
assert(denies(run({ policy: { allowed: false } })), 'explicit policy deny');
assert(denies(run({ nowEpochMs: 100 })), 'expiry equality denies');
assert(run({ currentPolicyRevision: 'p2' }).status === 'stale-policy', 'stale policy rejected');
assert(decideAccess({ request: { ...request, principal: '' }, currentPolicyRevision: 'p1', policy, nowEpochMs: 1 }).status === 'invalid', 'invalid principal rejected');
assert(decideAccess({ request, currentPolicyRevision: 'p1', policy: { ...policy, expiresAtMs: NaN }, nowEpochMs: 1 }).status === 'invalid', 'invalid expiry rejected');
assert(JSON.stringify(decideAccess({ request, currentPolicyRevision: 'p1', policy: null as unknown as typeof policy, nowEpochMs: 99 })) === JSON.stringify({ status: 'invalid' }), 'missing policy is invalid');
console.log('PASS access decision fixture (11 assertions)');
