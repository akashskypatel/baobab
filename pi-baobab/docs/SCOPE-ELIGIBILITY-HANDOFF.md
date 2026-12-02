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

## Direct-grant evaluator source slice

At source commit `9fcc70403471cc72321241f88fdb46702c625194`, `src/types/evaluateDirectScopeEligibility.ts` provides a pure evaluator over caller-supplied verified-principal, active enrolled-resource, catalog, policy-revision, discovery-decision, and direct-grant facts. Its synthetic fixture reported 14 passing cases, and a strict app `tsc --project /app/tsconfig.app.json --noEmit` check exited 0 in the pinned offline app image. This evidence covers only the evaluator's supplied inputs and output decisions.

The local conversation ID, Pi pairing, and enrolled-resource bearer capability do not identify a human principal and do not grant scope access. Production use remains blocked on an independently authenticated principal source, an authoritative direct-grant source bound to that principal/resource and current catalog/policy revisions, and a separate operation-specific authorization check immediately before use. Parent relationships never grant eligibility in this direct-grant slice. No live authentication, grant production, operation authorization, UI, or training integration was exercised. The combined enrollment browser/API evidence below remains synthetic evidence for resource enrollment only, not principal identity or scope eligibility. No SCP or SEC requirement status is promoted.

## Local conversation credential storage

The browser now has a dedicated Dexie v12 `conversationResourceCredentials` table, keyed only by the exact local conversation ID. It stores `resourceId` and `secret` separately from the `Conversation` record and has no secondary index. The helper writes only the explicit `conversationId`, `resourceId`, and `secret` fields; add refuses a missing conversation or an existing row rather than overwriting it. `deleteConversation` removes nodes, conversation and credential in one transaction. This is local credential deletion, not server revocation. The actual import action remaps the local ID and does not copy the credential; `projectId` remains an independent project association.

The isolated synthetic browser check passed with fixed marker `PASS ConversationResourceCredentialDexieCheck`. It exercised v11 store/data preservation during v12 upgrade, empty credential-store initialization, preserved project/settings markers, explicit field projection, missing/duplicate refusal, real `importConversation` and `deleteConversation` calls, and direct table verification that the deleted credential row is absent. The fixture fails before cleanup if the isolated browser already has a `baobab` database; after it creates the database, it closes and deletes only that database. That run did not invoke the actual download/export serializer; export behavior was unverified by that run and is covered only by the separate follow-up below.

The fixture was bundled once with Vite 6.4.6 in pinned image `sha256:73db2c4858a81e861ade02d378053b04c599a132c3d5edd54af863c24db76d4c`, network disabled and lane source/fixture/config mounted read-only. The output contained seven bounded files totaling 765,216 bytes. A Vite dynamic/static import chunk-placement warning mentioned `src/api/claude.ts`; no API service was started and no API behavior was verified. The exact served page ran in Traycer's isolated browser profile on host `4ae64884-481f-42c4-b8ca-1889f619b056` from a loopback-only Python server, then the isolated session was closed.

Follow-up export check (synthetic evidence only; no requirement promotion): at source commit `eb2beaf7e242efaa2d1ad3f621be7d4cf4ec6cd2`, a separate static fixture clicked the actual Sidebar `Export conversation` control and captured the actual JSON Blob in memory. The expected synthetic conversation and node were present; both synthetic local `resourceId` and `secret` markers were absent. The sanitized anchor filename, one anchor click, matching object-URL revocation, and zero `fetch` calls were observed. The anchor file-save action was intercepted, so no file was written. The first navigation attempt was refused (`ERR_CONNECTION_REFUSED`) and ran no assertions; a retry using the persistent owned loopback shell returned HTTP 200 and the isolated browser returned `PASS ConversationResourceCredentialExportCheck`. Only synthetic IndexedDB rows were used; no production profile, user data, or Baobab API service was used. The loopback static server was used and then stopped. The browser session was closed, port 5191 was verified listener-free, and the owned static output directory was removed. Safe result: `C:\Users\Akash\.codex\evidence\AGENT_baobab-conversation-resource-credential-export-r1\export-attempt-result-r1.json`, SHA-256 `1792083E340355232DB8515E04073F891DDA1E32B59DC8F233346E7B02967754`. This supplements the earlier import/delete test; it does not establish server revocation, credential authorization, or any production behavior.

Combined enrollment browser/API follow-up (synthetic evidence; no requirement promotion): against product commit `def275ae7c69da5ef0cb8a7434e98c4f88cd69f0`, an isolated browser ran the real `ConversationView` and actual Fastify enrollment routes with temporary SQLite. The browser registered and claimed one synthetic pair, completed the checked-consent challenge/issue/activate flow, and the activation observer verified the exact `attemptId`, `resourceId`, and `secret` against the committed `proof-stored` Dexie row before forwarding the real activation request. After revoking that synthetic pair and clearing the in-page session store, the browser made the actual proof-only status request without a bearer and received `active`. No live Pi/session, user pairing, production data/database, project, model, or production credential was used. The isolated profile closed, the owned Python shell stopped, the exact API container was stopped/removed, ports 3001 and 5173 were verified listener-free, and only the owned static output directory was removed. Safe result: `C:\Users\Akash\.codex\evidence\AGENT_baobab-enrollment-real-api-ui-r1\execution-result-r1.json`, SHA-256 `27B31CF005C355E635236B60048390C9B2DFDE4D90BBB614E263FB0A4E2D3358`. The API container used Docker bridge networking to publish only `127.0.0.1:3001`; no external endpoint was intentionally contacted, but this does not prove network-level egress denial. Pairing and consent setup were synthetic/programmatic, not a human-observed Pi pairing. This does not verify a live Pi session or production DB migration and promotes no requirement.

A strict no-emit TypeScript check of the lane's `tsconfig.app.json` passed with exit 0 and empty stdout/stderr in the same pinned image, network none, read-only lane source/config mounts, and no host Node/npm. The app config enables `strict` and `skipLibCheck`; dependency declaration files were therefore excluded. Exact compiler container-name and task-label cleanup checks passed. The safe command/result/source-pin record is `typecheck-result-r1.json`, SHA-256 `AFBBAA220D46F31BD1198A51DC3C5BF804FD4E2385D42E5B6FDE5D368EF8E1D1`.

Attempt history is preserved: the earlier app-dev run failed its host readiness probe and never opened a browser; the first static alternative stopped before build because its output-directory command used unsupported `New-Item -LiteralPath`; the corrected static bundle and isolated browser check passed. After the browser pass, `Stop-Process` ended the owned Python server and `Wait-Process` reported that its PID was already absent. A follow-up verified the PID was gone, port 5189 had no listener, the exact non-reparse task output folder was removed, and the build container/task label were absent. See `C:\Users\Akash\.codex\evidence\AGENT_baobab-conversation-resource-credential-check-r1\static-attempt-result-r1.json` (SHA-256 `1BC597AD02B6A36325CDF1EA6791750651C4E90FF043563999859667EA7CAF52`) and the preserved `static-attempt-setup-failure-r1.json`.

Historical source pins for this local-storage-only slice: `src/db/conversationResourceCredentials.ts` `97F808E021A8E1055A5E0C4A2AFF1347472248A3BCA9BF987D4E0E3D75C9BBF6`; `src/db/database.ts` `65988894013E84A6DD58017882AB85B4F4664D9CB8627DD3EDF9B04377D70285`; `src/store/useTreeStore.ts` `49ACEEE25C849E3CA6DCA32739202479BADE769AF83B400ADA138E94E2B4E469`. At those pins there was no enrollment caller or server revoke route, authentication, resource/scope association, live API or permission integration. Those limits describe that earlier slice; see the current lifecycle update below. No requirement counts or statuses were promoted by the storage slice.

## Current active-resource revocation and deletion lifecycle

The local-credential section above records the earlier state at its cited source pins: deleting a conversation removed its local credential without revoking the server resource. The lifecycle changed across commits `42bc1afa9ef54b84e6ac23be62b837e195a47ec2` (idempotent v1 revoke), `24ebb29dce4796e6efb163d1355e532048a91ee6` (proof-only route), `8ba84332aba50917c4c73e6f35d1b1c8e6e1db5f` (browser transport), and `1fec1afc2b84389c86fa1e306634d762f8df9e1d` (delete interlock). Earlier evidence is retained as historical evidence, not a description of the current delete path.

Pair revocation and resource revocation are separate. Revoking or expiring the Pi pairing does not revoke an activated conversation resource; an active resource remains independent of later pair state. An explicit proof-only `POST /api/pi/conversation-enrollment/revoke` accepts exactly `{ resourceId, secret }`, needs no pairing or bearer token, and returns only `{ status: 'revoked' }`. A repeat with the same valid proof returns the same revoked outcome. Well-formed proof for a missing resource or a wrong secret is uniformly denied; malformed payloads receive the existing sanitized validation response. The enrollment route group provides no-store and sanitized error handling and applies its scoped rate limit. The browser transport validates the canonical resource ID and secret, sends only those two fields without Authorization, rejects redirects, uses no-store and bounded response parsing, and accepts only the exact revoked result.

An explicit conversation delete first reads the conversation, pending enrollment attempt, and active credential. A pending attempt still blocks deletion. If an active credential exists, the store requests proof-only server revocation before opening its final write transaction. A denial, transport timeout/loss, or unknown result returns the existing generic failed outcome and preserves the conversation, nodes, and proof. After confirmed revocation, the final transaction rechecks the same conversation identity, absence of an enrollment attempt, and the exact credential identity; if no credential was present before the request, it rechecks that it is still absent. A replaced proof, changed conversation, new attempt, or local transaction failure prevents local deletion. The remote call is outside the IndexedDB transaction. No automatic retry was added; the user can explicitly retry deletion, and the idempotent server revoke handles an already-revoked resource. Existing generic delete alerts and current-route navigation safeguards remain in place.

Bounded synthetic evidence (no requirement promotion):

- `baobab-cap-revoke-idempotency-r1.json`, SHA-256 `5526B398114428935C642F400FD32E5AFC3CD90CF6F8B648B2559872EC6BF39B`: temporary SQLite capability fixture and focused strict no-emit passed. It covers active-to-revoked, valid replay without a DB change, invalid proof denial, and authorization denial after revocation.
- `baobab-conversation-enrollment-revoke-route-r1-result.json`, SHA-256 `E8E4A39DAE387C1CD54B5F37BDECB0E4D691FECD89C1183308A178F56FC0EAED`: Fastify inject with temporary SQLite and focused strict no-emit passed. It verifies proof-based revocation after pair loss, replay, invalid proof, no-store, and revoked status.
- `baobab-enrollment-transport-revoke-r2-result.json`, SHA-256 `E79AC5B24E379F4F30863A25EC611EF12FD5F77110E8F955E18A7AF51405CF63`: mocked-fetch fixture passed for exact two-field projection, no bearer, safe request options/errors, malformed and wrong responses, and no retry. The app no-emit result is the prior R1 check; it was not rerun in R2.
- `baobab-delete-resource-revoke-r1-result.json`, SHA-256 `A3B95562AFE3FA31A4897A002908B1E9624357336BAA133F657C9169E8CAA9DF`: strict app-plus-fixture no-emit and an isolated static bundle/browser fixture passed using the real delete store and Dexie IndexedDB with mocked fetch. It covers no-credential deletion without a request, revoke-before-delete, denial/lost-response/offline preservation, explicit retry with the same proof, proof replacement during the revoke wait, pending-attempt blocking, and absence of bearer/local conversation ID. No actual server or live endpoint was contacted.

Combined delete/revoke follow-up (isolated synthetic browser/API evidence; no requirement promotion): receipt `C:\Users\Akash\.codex\evidence\AGENT_baobab-enrollment-real-api-ui-r2\execution-result-r2.json`, SHA-256 `7702033390C9CB6F56BABD5A6BE2BE67BC449B1903E0DDF42EBD6842740662DF`. The isolated browser used the real store delete action and Dexie database with a real local Fastify server and temporary SQLite. After synthetic enrollment and pair revocation, proof status remained active; the browser fixture verified that local conversation/node/credential rows still existed before forwarding the exact proof-only resource revoke, and the store removed them only after the actual revoke response. A follow-up proof-only status request without a bearer returned `revoked`. The delete action was invoked programmatically rather than by clicking the Sidebar control. Pairing and consent were synthetic/programmatic; no live Pi, production data/database, or external API was used. The server used a bridge network with only loopback-published ports; this does not establish network-level egress denial. The isolated browser, task containers, ports, and owned static output were cleaned up.

These checks do not establish a live browser-to-server deletion flow, production database behavior, authenticated human identity, scope eligibility, permission authorization, or policy correctness. They use synthetic proofs and temporary or isolated local storage. No eligibility, policy, SCP, or SEC requirement is promoted. The documented command runs completed within the tool's reported wait periods; the receipts do not claim a separate hard 60-second kill timeout.
