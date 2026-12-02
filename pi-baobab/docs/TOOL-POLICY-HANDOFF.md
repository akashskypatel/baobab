# ToolDecision v1 executor handoff

The evaluator takes a request and independently resolved current permission facts. Its caller must authenticate the actor, resolve a uniquely selected scope, bind the current session revision and branch, and resolve the exact operation and effect classification from the current tool catalog. Compute the argument digest over the exact normalized arguments the executor will use. Never accept permission facts, effect classifications, or approval records supplied by the model. This module does not resolve Pi permissions or OS restrictions. If the trusted caller cannot establish either permission, pass unknown. Pi and OS checks still apply at execution.

Identity and revision strings are nonempty and compared exactly. An unknown revision is represented by a missing binding or missing trusted facts, never by a placeholder revision string. The approval identifier must resolve to an explicit human approval for that same binding. Expiry and the current time are integer Unix milliseconds. Equality with the expiry instant is expired. Teacher approval remains unavailable pending the lease contract.

## Trusted adapter bindings

- **Scope selection.** Bind `scope` and `resourceId` to the scope owner's current ScopeBinding v1 with `resolution: selected`. Copy its opaque `revision` to `scopeCatalogRevision`. Re-resolve the exact scope, resource and catalog revision before dispatch. Parent edges confer no authority.
- **Session readiness.** Use the non-secret internal `pairingId` from the approved pairing and match the current SessionRevision v1 `sessionId`, `pairEpoch` and accepted `sequence` to it. Bind the sequence as `acceptedSnapshotSequence`, a nonnegative safe integer. Compare all four fields individually. Sequence zero is valid only with current accepted snapshot readiness, just like every other sequence. Supply `connected-reconciled` only after a current replay snapshot has been accepted, and recheck at use time even when the sequence is unchanged. Disconnected, revoked, replaced or unreconciled sessions confer no authority. Keep bearer capabilities, bridge tokens and pairing codes outside the approval and decision.
- **Operation identity.** Bind the independently trusted `toolRegistryRevision`, actual registered `toolId` and specific `operation` action. Derive effect class from trusted policy for that action. Validate and normalize arguments at the executor boundary against that same registry entry and action. The digest covers the exact normalized argument representation consumed by execution. Unknown revisions, ambiguous resolution or changed bindings prevent dispatch. This evaluator supplies neither registry revisions nor argument normalization.

For `deny`, end the request with zero executor calls. For `allow`, use only the exact bound read action while current permissions and the read policy still allow it. For `allow-after-consumption`, the executor must atomically check the authoritative unexpired approval against the exact binding and mark it consumed before effects. Concurrent or repeated consumption must fail closed. A missing consumption mechanism, stale binding, expired approval, or unknown or denied current permission prevents dispatch. The evaluator itself neither consumes grants nor executes effects.

## Durable approval authority source slice

`server/src/db/tool-approvals.ts` implements the SQLite authority boundary against synthetic trusted current-binding facts. The issuer namespace is the pair ID and must match the binding’s session pairing ID; actor identity remains a distinct binding field. The trusted confirmation record includes that issuer, pair epoch, unique confirmation ID, exact canonical binding, confirmation time and expiry; its validity window is at most 60 seconds, and issuance requires `confirmedAtMs <= issueTime < confirmation.expiresAtMs`. Approval expiry cannot exceed confirmation or current pairing lease expiry. A confirmation can create at most one approval. The authority stores the full binding and expiry, checks current synthetic pair/binding facts at issuance and consumption, and atomically marks an approval consumed with its invocation and decision IDs only when a matching receipt intent already exists. The invocation correlation remains after restart. Read-only reconciliation returns `consumed` only for the matching persisted invocation; `not-consumed` only when a matching intent and unconsumed approval are both found; absent or inconsistent records and storage errors return `unknown`.

Revocation and pair loss/replacement revoke unspent approvals; an expired approval is marked expired when attempted. The explicit `initializeToolApprovalAuthority(db)` operation creates/validates the authority schema and revokes still-issued approvals in one authority transaction, retaining consumed history; it is not wired into production `initDatabase()` in this source slice. Earlier legacy and receipt-schema initialization is outside that transaction. This assumes a single API server process owns the SQLite database: with multiple concurrent API processes, one process restart would revoke grants held by another. Receipt and approval writes do not change shared journal or synchronous settings and require WAL or DELETE plus FULL or EXTRA. No browser route or production `CurrentToolApprovalFacts` producer calls this authority. No dispatch is connected. The authority fixture and strict typecheck results are recorded below.

## Public Pi registry freshness blocker

The pinned `@earendil-works/pi-coding-agent` 1.6.1 public `ExtensionContext.getAllTools()` returns `ToolInfo` metadata without the execute handler, and `getActiveTools()` returns names. The public contract exposes no registry revision or implementation identity. Hashing schema/description/source metadata cannot detect replacing an execute handler while keeping metadata unchanged. The Pi-side operation-binding producer therefore fails closed until a public host registry generation or equivalent immutable implementation identity exists; the server authority accepts only synthetic trusted facts in this source slice.

- **Owner:** future Pi-side registry adapter owner (not assigned in this slice).
- **Unblock condition:** the pinned supported SDK exposes a stable public revision that changes on tool registration, replacement, removal, and implementation-only replacement, and the adapter binds that revision to the exact operation.
- **Acceptance case:** approve one operation, replace its execute implementation while preserving tool name, description, schema, source metadata and operation, then verify the old grant is rejected and no dispatch occurs; a fresh revision and fresh confirmation may authorize the replacement.

Future authenticated per-action confirmation wiring, authoritative scope/eligibility production, public registry freshness, pair-route revocation hooks, and live tool dispatch remain separate integration work. The synthetic fixture does not test an actual browser confirmation, live Pi registry, server route, or external effect.

## Conversation resource capability source slice

`server/src/db/conversation-resource-capabilities.ts` is a standalone explicit SQLite initializer/repository; it is called last by `initDatabase()` after the scope initializer and before Fastify setup; no route/client storage is wired. Its transaction is separate, so an incompatible capability schema aborts without rewriting that table/rows while earlier legacy, receipt and scope initialization may already have committed. `createConversationResourceCapability()` creates a new server UUID and a cryptographically random 32-byte base64url secret, returning the secret once. The row stores only a 32-byte SHA-256 verifier. `authorizeConversationResource()` and `revokeConversationResourceCapability()` require both the exact server resource ID and its secret. Malformed, missing, wrong-resource, wrong-secret and revoked proofs produce the same `denied` outcome; comparisons use fixed-size buffers and `timingSafeEqual`. Revoke denies when called inside an existing transaction because a nested SQLite savepoint could otherwise report success before the outer commit. Top-level revocation commits and survives reopening. No listing or secret recovery API exists.

The verifier proves possession for one resource only. It does not authenticate a named person, establish conversation ownership, or grant scope membership. Do not use Dexie `Conversation.id`, `Conversation.projectId`, or Pi pairing IDs as resource authorization. The fixture generates test credentials in memory and emits only fixed status results; it does not contact production data or log secrets.

### Deferred enrollment and integration

- **Pair or other approved enrollment — owner:** server identity/access integration. **Unblock condition:** an authenticated or explicitly paired human action can enroll the current server resource and securely deliver its one-time capability.
- **Local capability storage — owner:** browser persistence/security integration. **Unblock condition:** store the secret only in local-only state excluded from exports, logs and sync; never put it in conversation content.
- **Import/clone and recovery — owner:** conversation lifecycle/security integration. **Unblock condition:** imports receive a fresh server resource and capability; rotation/recovery revokes old proofs before issuing replacement.
- **Scope association — owner:** scope catalog plus scope-policy. **Unblock condition:** bind the authenticated resource to the exact current catalog revision and policy-produced eligibility; capability possession alone is insufficient.
- **Named actor identity and tool approval — owner:** authentication and tool-authority integration. **Unblock condition:** a separate actor/principal and explicit per-action approval are supplied; this resource capability alone grants no action.

### Held temporary-DB verification commands

The earlier capability-only fixture/typecheck results above are historical and predate startup wiring. The startup-wired fixture command below was executed once and passed with exit 0, fixed stdout `PASS ConversationResourceCapabilityCheck`, empty stderr and no timeout. It covers fresh startup, compatible reopen/idempotence, and incompatible capability schema/data preservation while earlier initializers may commit. The strict noEmit command below also passed once with exit 0 and empty diagnostics. Both runs used the pinned image, no network, readonly mounts, tmpfs-only DB, exact name/label pre/post checks and 60-second caps. The prior receipt-init fixture was not rerun; the startup fixture imported that initialization through `initDatabase()`.

Capability fixture:

```bash
MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' docker --context desktop-linux run --rm --pull=never --network=none --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m --name AGENT_conversation_resource_capability_check --label com.baobab.task=AGENT_CONVERSATION_RESOURCE_CAPABILITY_CHECK --env TSX_DISABLE_CACHE=1 --mount "type=bind,source=C:/Users/Akash/.traycer/worktrees/akashskypatel__baobab/parallel-tool-authorization/server/src,target=/app/src,readonly" --mount "type=bind,source=C:/Users/Akash/.traycer/worktrees/akashskypatel__baobab/parallel-tool-authorization/server/functional-tests,target=/app/functional-tests,readonly" --workdir /app sha256:df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2 node /app/node_modules/tsx/dist/cli.mjs /app/functional-tests/ConversationResourceCapabilityCheck.ts
```

Capability source-only typecheck:

```bash
MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' docker --context desktop-linux run --rm --pull=never --network=none --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m --name AGENT_conversation_resource_capability_tsc --label com.baobab.task=AGENT_CONVERSATION_RESOURCE_CAPABILITY_TSC --mount "type=bind,source=C:/Users/Akash/.traycer/worktrees/akashskypatel__baobab/parallel-tool-authorization/server/src,target=/app/src,readonly" --mount "type=bind,source=C:/Users/Akash/.traycer/worktrees/akashskypatel__baobab/parallel-tool-authorization/server/functional-tests,target=/app/functional-tests,readonly" --workdir /app sha256:df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2 /app/node_modules/.bin/tsc --noEmit --strict --target ES2022 --module ESNext --moduleResolution bundler --esModuleInterop --skipLibCheck --types node --typeRoots /app/node_modules/@types /app/functional-tests/ConversationResourceCapabilityCheck.ts /app/src/db/conversation-resource-capabilities.ts
```

Approval authority and startup fixtures:

```bash
MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' docker --context desktop-linux run --rm --pull=never --network=none --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m --name AGENT_baobab_tool_approval_check --label com.baobab.task=AGENT_BAOBAB_TOOL_APPROVAL_CHECK --env TSX_DISABLE_CACHE=1 --mount "type=bind,source=C:/Users/Akash/.traycer/worktrees/akashskypatel__baobab/parallel-tool-authorization/server/src,target=/app/src,readonly" --mount "type=bind,source=C:/Users/Akash/.traycer/worktrees/akashskypatel__baobab/parallel-tool-authorization/server/functional-tests,target=/app/functional-tests,readonly" --workdir /app sha256:df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2 node /app/node_modules/tsx/dist/cli.mjs /app/functional-tests/ToolApprovalAuthorityCheck.ts
```

Startup initialization regression fixture, after the authority fixture passes:

```bash
MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' docker --context desktop-linux run --rm --pull=never --network=none --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m --name AGENT_baobab_tool_approval_init_check --label com.baobab.task=AGENT_BAOBAB_TOOL_APPROVAL_INIT_CHECK --env TSX_DISABLE_CACHE=1 --mount "type=bind,source=C:/Users/Akash/.traycer/worktrees/akashskypatel__baobab/parallel-tool-authorization/server/src,target=/app/src,readonly" --mount "type=bind,source=C:/Users/Akash/.traycer/worktrees/akashskypatel__baobab/parallel-tool-authorization/server/functional-tests,target=/app/functional-tests,readonly" --workdir /app sha256:df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2 node /app/node_modules/tsx/dist/cli.mjs /app/functional-tests/ToolReceiptInitializationCheck.ts
```

Strict source-only typecheck (run once after both fixtures pass):

```bash
MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' docker --context desktop-linux run --rm --pull=never --network=none --read-only --tmpfs /tmp:rw,noexec,nosuid,size=16m --name AGENT_baobab_tool_approval_tsc --label com.baobab.task=AGENT_BAOBAB_TOOL_APPROVAL_TSC --mount "type=bind,source=C:/Users/Akash/.traycer/worktrees/akashskypatel__baobab/parallel-tool-authorization/server/src,target=/app/src,readonly" --mount "type=bind,source=C:/Users/Akash/.traycer/worktrees/akashskypatel__baobab/parallel-tool-authorization/server/functional-tests,target=/app/functional-tests,readonly" --workdir /app sha256:df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2 sh -eu -c 'test -x /app/node_modules/.bin/tsc && test -f /app/node_modules/typescript/bin/tsc && test -f /app/node_modules/@types/node/index.d.ts && test -f /app/node_modules/@types/better-sqlite3/index.d.ts && exec /app/node_modules/.bin/tsc --noEmit --strict --target ES2022 --module ESNext --moduleResolution bundler --esModuleInterop --skipLibCheck --types node --typeRoots /app/node_modules/@types /app/functional-tests/ToolApprovalAuthorityCheck.ts /app/functional-tests/ToolReceiptInitializationCheck.ts /app/src/db/index.ts /app/src/db/tool-approvals.ts /app/src/db/tool-receipts.ts'
```

## Synthetic examples

### Bounded source checks completed

The isolated `ToolApprovalAuthorityCheck.ts` run passed with exit 0, stdout `PASS ToolApprovalAuthorityCheck`, empty stderr and no timeout under the 60-second cap. It used the pinned `df80d46f` API image, network none, read-only sources and tmpfs-only SQLite. The strict five-file source `tsc --noEmit` check passed with exit 0, empty stdout/stderr and no timeout under its separate 60-second cap; `--skipLibCheck` excludes dependency declaration diagnostics. The exact image/name/label gates passed before each run and exact names/labels were absent afterward. The previous tsc wrapper parse error exited before Docker/compiler launch and remains historical; the handoff command was corrected by adding its closing quote before this successful invocation. The `ToolReceiptInitializationCheck.ts` fixture was not rerun (it was included in typecheck only). Source pins are recorded in SRS §21.4. These checks do not exercise production startup wiring, real browser confirmation, live scope or Pi registry facts, dispatch, or external effects.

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
