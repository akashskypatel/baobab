# Scope binding examples

These examples describe a proposed boundary. IDs and revisions are opaque, nonempty strings. A scope ID persists across renames. The revision identifies a catalog state and is compared only for equality. Parent IDs identify direct parents; an empty list denotes a root. Parent relationships do not grant permissions.

```json
[
  {"resolution":"selected","scopeId":"scope-a","revision":"rev-1","parentIds":[],"resourceId":"resource-a","selectionSource":"automatic","choices":null},
  {"resolution":"ambiguous","scopeId":null,"revision":"rev-1","parentIds":null,"resourceId":"resource-a","selectionSource":null,"choices":["scope-a","scope-b"]},
  {"resolution":"unassigned","scopeId":null,"revision":"rev-1","parentIds":null,"resourceId":"resource-a","selectionSource":null,"choices":null}
]
```

With current revision `rev-1`, these examples validate. An empty resource ID or revision, an empty parent ID, repeated parent IDs, or choices `["scope-a", "scope-a"]` is invalid. With current revision `rev-2`, the ambiguous `rev-1` example returns `stale`; the caller must resolve again before consuming a choice.

JavaScript sparse arrays are also invalid: `parentIds: new Array(1)` and `choices: ["scope-a", , "scope-b"]` each contain an absent element rather than a nonempty ID.

Validation checks the shape and revision token. It does not establish eligibility, authorization, catalog existence, cycle freedom, or persistence. Consumers must obtain those decisions from their respective owners.

## Conversation resolver

`resolveConversationScope` accepts a typed conversation resource, an authoritative catalog snapshot containing a revision and direct parent IDs, and policy-produced eligible IDs bound to the same resource and revision. A fresh eligible submitted choice takes precedence over a saved manual choice. Otherwise, a still-eligible saved manual choice is retained. With no applicable manual choice, one eligible scope is selected automatically, multiple scopes produce an ambiguous result, and zero scopes produce an unassigned result. An ineligible submitted choice is invalid; it does not fall back automatically. A submitted choice with an outdated catalog revision returns `stale`. Mismatched eligibility inputs, malformed data, and eligible IDs absent from the catalog return `invalid`.

The resolver consumes caller-supplied data. It does not authenticate the snapshot or policy decision. The catalog owner must rotate its opaque revision when resolution inputs change. The storage owner supplies persistence and the policy owner supplies eligibility.

## Standalone catalog storage boundary

The server SQLite catalog initializer now runs last in `initDatabase()` before Fastify setup and stores persistent scope IDs, display names and direct parent edges. The explicit initializer, called last by server `initDatabase()`, returns the resolver-compatible snapshot `{ revision, scopes: [{ scopeId, parentIds }] }`. Scope creation generates a stable UUID; catalog revisions are opaque UUID tokens compared only for equality. A committed create, rename or relationship change publishes one new revision. A semantic no-op preserves the current revision. Writers supply the expected current revision; stale writers do not mutate. Parent endpoints, self-links and cycles are rejected before commit. Catalog migration and each mutation are transactional. No catalog operation reads or changes `Conversation.projectId`.

This source and temporary-file fixture passed its bounded synthetic check; the strict source typecheck also passed. Neither result establishes authentication, live eligibility or production integration. It does not associate a conversation resource with a scope, authenticate a catalog owner, compute eligibility or add UI. Conversation IDs currently live in browser-local Dexie and imported copies receive new IDs; an authenticated resource-association adapter must bind the current ID before scope selection can become authoritative. The scope-policy owner must provide eligibility bound to the same catalog revision. The UI owner must present choices and persist an authorized selection. Live approval or training use remains blocked until those inputs are available and verified.

- **Authenticated resource association — owner:** server access/session integration. **Unblock condition:** the server can authenticate the actor and confirm the current local conversation resource ID without deriving authority from `projectId`.
- **Eligibility — owner:** scope-policy. **Unblock condition:** a trusted policy source returns eligible scope IDs bound to the exact resource and catalog revision; missing or stale policy remains fail-closed.
- **UI selection — owner:** workspace UI. **Unblock condition:** the UI loads the current snapshot, displays selected/ambiguous/unassigned state, submits a choice with the expected revision, and resolves again after a stale result.
- **Approval/training integration — owner:** tool authority and training consumers. **Unblock condition:** they receive a current authenticated resource binding, trusted eligibility and an approved operation binding; no implicit access follows from a parent edge.
- **Deletion/retention — owner:** scope catalog owner with user policy decision. **Unblock condition:** define behavior for referenced scopes/edges and historical bindings, tombstone or physical deletion, and permanent non-reuse of scope IDs.

Deletion and retention are intentionally deferred. Before adding deletion, the catalog owner must specify whether referenced scopes are rejected, tombstoned or permanently deleted, how parent edges and resource bindings are handled, and whether ID reuse is prohibited. Until that decision is approved, the catalog has no delete operation.

The local Bun fixtures passed 11 binding-validation cases and 13 conversation-resolution cases. These synthetic checks do not exercise persistence, UI, live authorization, catalog lifecycle, or integration.
