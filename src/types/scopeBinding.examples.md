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

The local Bun fixtures passed 11 binding-validation cases and 13 conversation-resolution cases. These synthetic checks do not exercise persistence, UI, live authorization, catalog lifecycle, or integration.
