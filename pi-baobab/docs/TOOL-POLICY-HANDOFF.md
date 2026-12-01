# ToolDecision v1 executor handoff

The evaluator takes a request and independently resolved current permission facts. Its caller must authenticate the actor, resolve a uniquely selected scope, bind the current session revision and branch, and resolve the exact operation and effect classification from the current tool catalog. Compute the argument digest over the exact normalized arguments the executor will use. Never accept permission facts, effect classifications, or approval records supplied by the model. This module does not resolve Pi permissions or OS restrictions. If the trusted caller cannot establish either permission, pass unknown. Pi and OS checks still apply at execution.

Identity and revision strings are nonempty and compared exactly. An unknown revision is represented by a missing binding or missing trusted facts, never by a placeholder revision string. The approval identifier must resolve to an explicit human approval for that same binding. Expiry and the current time are integer Unix milliseconds. Equality with the expiry instant is expired. Teacher approval remains unavailable pending the lease contract.

## Trusted adapter bindings

- **Scope selection.** Bind `scope` and `resourceId` to the scope owner's current ScopeBinding v1 with `resolution: selected`. Copy its opaque `revision` to `scopeCatalogRevision`. Re-resolve the exact scope, resource and catalog revision before dispatch. Parent edges confer no authority.
- **Session readiness.** Use the non-secret internal `pairingId` from the approved pairing and match the current SessionRevision v1 `sessionId`, `pairEpoch` and accepted `sequence` to it. Bind the sequence as `acceptedSnapshotSequence`, a nonnegative safe integer. Compare all four fields individually. Sequence zero is valid only with current accepted snapshot readiness, just like every other sequence. Supply `connected-reconciled` only after a current replay snapshot has been accepted, and recheck at use time even when the sequence is unchanged. Disconnected, revoked, replaced or unreconciled sessions confer no authority. Keep bearer capabilities, bridge tokens and pairing codes outside the approval and decision.
- **Operation identity.** Bind the independently trusted `toolRegistryRevision`, actual registered `toolId` and specific `operation` action. Derive effect class from trusted policy for that action. Validate and normalize arguments at the executor boundary against that same registry entry and action. The digest covers the exact normalized argument representation consumed by execution. Unknown revisions, ambiguous resolution or changed bindings prevent dispatch. This evaluator supplies neither registry revisions nor argument normalization.

For `deny`, end the request with zero executor calls. For `allow`, use only the exact bound read action while current permissions and the read policy still allow it. For `allow-after-consumption`, the executor must atomically check the authoritative unexpired approval against the exact binding and mark it consumed before effects. Concurrent or repeated consumption must fail closed. A missing consumption mechanism, stale binding, expired approval, or unknown or denied current permission prevents dispatch. The evaluator itself neither consumes grants nor executes effects.

## Synthetic examples

Start with actor `actor-a`, scope `scope-a`, resource `resource-a`, session revision `{ pairingId: "pair-a", sessionId: "session-a", pairEpoch: "epoch-a", acceptedSnapshotSequence: 8 }`, branch `branch-a`, scope catalog revision `scope-r1`, tool registry revision `tools-r1`, tool ID `tool-a`, operation `action-a`, and argument digest `digest-a`. Supply exact current facts with selected scope, connected and reconciled readiness, and Pi and OS allowed. Use synthetic time `1000`.

| Request and facts | Expected decision | Executor behavior |
| --- | --- | --- |
| Read-only and read policy allowed | `allow`, approval and expiry null | Dispatch only the exact authorized read |
| State-changing with matching human approval `approval-a` expiring at `2000` | `allow-after-consumption` | Dispatch only after authoritative atomic consumption succeeds |
| Same state-changing request after that grant was consumed | Evaluator can still return `allow-after-consumption` for a stale copy | Authoritative consumption rejects replay and the executor makes zero calls |
| Change branch or argument digest and update trusted facts, leaving approval untouched | `deny`, `approval-mismatch` | Zero calls |
| Matching grant evaluated at `2000` | `deny`, `approval-expired` | Zero calls |
| Ambiguous or unassigned scope, stale catalog facts, or unknown Pi/OS permission | `deny`, `permission-denied` | Zero calls |
| Read policy unknown | `deny`, `read-policy-denied` | Zero calls |
| State-changing with no human approval | `deny`, `approval-required` | Zero calls |

The current candidate path requests no tools and rejects tool-call stream events. This source change leaves that path untouched. These examples are review fixtures for the consumer, with execution and integration evidence pending.

## Proposed isolated check

The executable fixture is `pi-baobab/functional-tests/ToolPolicySyntheticCheck.ts`. Held PowerShell invocation from this worktree, with a 15-second tool timeout proposed for separate approval:

```powershell
& 'C:/Users/Akash/.bun/bin/bun.exe' 'pi-baobab/functional-tests/ToolPolicySyntheticCheck.ts'
```

Require exit zero and the fixed `PASS ToolPolicySyntheticCheck` line. The fixture has no executor, live Pi or operating system permission probes.

After approval, exercise the pure evaluator with synthetic binding records and a fixed clock. Assert the exact decision outcome and reason using the following mutations. No Pi, OS permission probes or actual tool calls are needed. A later executor check owns the zero-dispatch and atomic consumption assertions.

| Case | Mutation from the fresh matching state-changing request | Expected outcome |
| --- | --- | --- |
| Current, including zero | Approval and trusted facts match the accepted connected and reconciled snapshot at sequence `0`, now `1000`, expiry `2000` | `allow-after-consumption` |
| Expired | Set now to `2000` and leave approval and binding unchanged | `deny / approval-expired` |
| Session binding replaced | Change pairing ID, session ID, epoch or accepted sequence individually in current request and facts. Preserve the old approval | `deny / approval-mismatch` |
| Replaced resource or registry | Change resource ID, scope catalog revision, tool registry revision, tool ID or action individually in current request and facts. Preserve the old approval | `deny / approval-mismatch` |
| Stale facts | Request and approval match the old binding, but current facts carry the replacement binding | `deny / permission-denied` |
| Unknown revision | Adapter supplies no trusted facts because it cannot establish either current revision | `deny / permission-denied` |
| Disconnected or unreconciled | Set readiness independently to disconnected, unreconciled or unknown while retaining the same sequence and approval | `deny / permission-denied` |
| Pi independently denies | Pi denied, OS allowed, exact matching unexpired approval | `deny / permission-denied` |
| OS independently denies | OS denied, Pi allowed, exact matching unexpired approval | `deny / permission-denied` |
