# Scope eligibility handoff

This note defines the input boundary between scope resolution and scope policy. It documents the approved conversation-first resolver contract. It does not define eligibility rules, permissions, persistence, or user-interface behavior.

## Resource and catalog inputs

The initial resource kind is a conversation. The caller passes its current identifier as a typed resource:

```ts
const resource = { type: 'conversation', id: conversationId } as const;
```

The identifier is the conversation resource key. Do not derive it from `projectId`. Current conversation IDs are local to the browser store. Imported copies receive new IDs. The server must authenticate the actor and confirm the current resource ID before a binding is used for protected work.

The scope catalog owner supplies the current snapshot. Its revision is an opaque, nonempty token. Compare revisions for equality only. The snapshot contains stable scope IDs and direct parent IDs:

```ts
const catalog: ScopeCatalogSnapshot = {
  revision: catalogRevision,
  scopes: [
    { scopeId: 'scope-root', parentIds: [] },
    { scopeId: 'scope-child', parentIds: ['scope-root'] },
  ],
};
```

The catalog owner rotates the revision when resolution inputs change. Parent relationships describe catalog structure only. They do not grant eligibility or permission.

## Scope policy eligibility input

The scope-policy owner supplies eligible scope IDs for the same resource and catalog revision:

```ts
const eligibility: ScopeEligibility = {
  resourceId: resource.id,
  revision: catalog.revision,
  eligibleIds: ['scope-root', 'scope-child'],
};
```

The resolver rejects an eligibility input when its resource ID or revision differs from the supplied resource and catalog snapshot. It also rejects duplicate eligible IDs and IDs that do not exist in the catalog. This shape does not define how policy calculates eligibility. Missing, unauthenticated, or stale policy output must not be treated as an empty permission grant or as authorization.

## Resolution and selection inputs

The existing `resolveConversationScope` function consumes the resource, snapshot, eligibility result, and optional manual selection:

```ts
const result = resolveConversationScope({
  resource,
  catalog,
  eligibility,
  savedManualScopeId,
  submittedChoice,
});
```

`submittedChoice` is a new user choice with the revision shown when the choice list was presented. A revision mismatch returns `{ status: 'stale' }`; the caller must load current inputs and resolve again before using a choice. A choice that is current but not eligible returns `{ status: 'invalid' }` and does not fall back to automatic selection.

Resolution follows the approved order:

1. Keep a submitted choice when its revision is current and its ID is eligible.
2. Otherwise keep a saved manual choice when that ID remains eligible under the current inputs.
3. Select the only eligible ID automatically when there is exactly one.
4. Return `ambiguous` with all eligible IDs when there are multiple.
5. Return `unassigned` when there are none.

Only a selected binding has `scopeId`, direct `parentIds`, and `selectionSource` (`manual` or `automatic`). Ambiguous and unassigned bindings have no selected scope and no selection source. An ambiguous binding includes the eligible choices. Every binding carries the resource ID and catalog revision used to produce it.

## Consumer example

The related source examples are in [`src/types/scopeBinding.examples.md`](../../src/types/scopeBinding.examples.md) and the resolver is in [`src/types/resolveConversationScope.ts`](../../src/types/resolveConversationScope.ts). The resolver and binding fixture counts and limits are also recorded in [SRS §21.4](SRS.md#214-verification-execution-records).

With one current eligible scope, the resolver returns a selected automatic binding:

```ts
{
  status: 'resolved',
  binding: {
    resolution: 'selected',
    scopeId: 'scope-root',
    revision: catalog.revision,
    parentIds: [],
    resourceId: resource.id,
    selectionSource: 'automatic',
    choices: null,
  },
}
```

With two eligible scopes and no applicable manual choice, the result is ambiguous:

```ts
{
  status: 'resolved',
  binding: {
    resolution: 'ambiguous',
    scopeId: null,
    revision: catalog.revision,
    parentIds: null,
    resourceId: resource.id,
    selectionSource: null,
    choices: ['scope-root', 'scope-child'],
  },
}
```

With no eligible scopes, the result is unassigned and carries no choices. A consumer must not infer permission from a parent ID, project assignment, or display name.

## Ownership and limits

The scope catalog owner creates stable scope IDs and rotates catalog revisions. The scope-policy owner produces eligible IDs for the authenticated resource and exact catalog revision. The storage owner decides whether and how a manual selection persists. The workspace UI owner presents ambiguous choices and submits the displayed revision. Permission grants and training activation remain with their respective owners.

The current resolver is a pure boundary over caller-supplied data. It does not authenticate the resource or catalog, calculate eligibility, authorize an operation, persist a selection, render UI, or activate training. Existing `Conversation.projectId` is a project association, not a training-scope binding.

## Verification evidence

The binding validator fixture passed 11 cases and the conversation resolver fixture passed 13 cases. A focused strict TypeScript check covered the binding, validator, resolver, and both fixture files. These checks cover synthetic validator/resolver inputs only. Separately, the standalone SQLite catalog temporary-file fixture and strict source typecheck cover catalog storage and revision rotation; the exact evidence is recorded in [SRS §21.4](SRS.md#214-verification-execution-records), in the entry titled “Standalone SQLite scope catalog source slice.”

Neither evidence set verifies live identity authentication, policy eligibility production, permission decisions, UI behavior, production persistence wiring, or training use. No requirement status is promoted by these checks.
