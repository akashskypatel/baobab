# AccessDecision producer draft

This pure producer accepts an authenticated principal and trusted policy facts supplied by its caller. `destination` must be a trusted, credential-free recipient identity, never an arbitrary URL that could contain sensitive components. The audit writer owns sanitization; this producer copies the supplied binding fields verbatim and does not claim they are safe to persist. It does not authenticate credentials, construct the principal, load authoritative policy, persist an audit record, or wire a protected operation. Those remain integration responsibilities. In particular, malformed or stale credentials must be rejected before this function is called. A pre-authentication denial cannot be represented by `AccessDecision` because it requires a principal; define a separate pre-authentication audit shape or explicit anonymous-principal policy at the access integration boundary.

`expiry` is the absolute Unix epoch time in milliseconds when the policy decision expires. A decision is effective only while `nowEpochMs < expiry`; equality is expired. If the authenticated credential expires earlier, the caller must reauthenticate and reauthorize at use even while the policy decision remains within its lifetime. A policy revision mismatch returns `stale-policy` without producing a decision. A valid policy that denies the operation, an expired policy, or a request binding mismatch produces a `deny` decision. The audit writer must omit credentials and sanitize values before persistence.

```ts
const allowed = decideAccess({
  request: { principal: 'user-17', operation: 'transmit-feedback', resource: 'conversation-42', destination: 'teacher-3' },
  currentPolicyRevision: 'policy-8',
  policy: { revision: 'policy-8', expiresAtMs: 1893456000000, principal: 'user-17',
    operation: 'transmit-feedback', resource: 'conversation-42', destination: 'teacher-3', allowed: true },
  nowEpochMs: 1893455999999,
});
// decided / allow
```

Changing the destination to `teacher-4` yields `decided / deny`. Setting `nowEpochMs` to `1893456000000` also yields `deny`. Changing the current policy revision yields `stale-policy` and must cause the caller to reload policy before retrying.

## Integration acceptance proposal

- Reject stale credentials before issuing an access decision.
- Allow only when authenticated principal, operation, resource, destination and current policy revision all match.
- Deny at the exact expiry boundary and on any binding mismatch.
- Record allow/deny outcomes through a durable sanitized audit integration; never include credentials or secrets.
- Define how pre-authentication denials are audited without inventing an authenticated principal.

Credential verification, actor construction, durable audit and production enforcement are outside this source slice. A route or middleware integration requires a separately reviewed shared-boundary proposal.
