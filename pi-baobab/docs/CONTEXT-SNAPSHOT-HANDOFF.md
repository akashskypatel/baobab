# ContextSnapshot v1 handoff (proposal)

Status: proposed for owner review. This document does not authorize prompt transmission or change the candidate flow.

## Contract proposal

`ContextSnapshot` binds the exact request material captured for one operation to its current Pi session and intended destination. It is distinct from the capture codec result and from any runtime capacity reservation.

```ts
interface ContextSnapshot {
  sessionRevision: SessionRevision;
  operation: 'candidate-generation';
  sourceCoverage: Record<ContextClass, 'covered' | 'verified-not-applicable' | 'unknown'>;
  contentRevision: string;
  grantDestination: string;
  expiresAt: number;
}
```

- `sessionRevision` is the accepted current Pi session revision. A browser projection is not the Pi-side use-time producer of this value.
- `sourceCoverage` class names reuse the codec's `ContextClass`: `system-instructions`, `conversation-messages`, `tool-definitions`, `compaction-summaries`, `multimodal-content`, and `generation-metadata`. `unknown` fails closed for any class that may apply. Only an authoritative source may mark a class `verified-not-applicable`.
- `contentRevision` is an opaque digest/revision over the exact request material and its ordered provenance, including applicable message/tool/system content and transformations used for the request. Digest encoding, canonicalization, provenance schema, and ownership are unresolved. It must not be inferred from a capture ordinal alone.
- `grantDestination` names the exact normalized destination. Canonicalization rules and whether the endpoint identity includes server/model identity require Runtime/owner agreement.
- `expiresAt` is an absolute Unix timestamp in milliseconds. Whether equality is expired and the permitted lifetime require grant-authority agreement; expiry alone does not authorize transmission.

## Synthetic consumer examples

Assume session `S`, epoch `E1`, entry `V8`, sequence 8, operation `candidate-generation`, destination `local-server-A`, content revision `sha256:synthetic-A`, and expiry 2000 ms. `local-server-A` and `sha256:synthetic-A` are opaque synthetic placeholders, not proposed endpoint-normalization or digest formats.

- **Eligible shape:** all applicable classes are `covered`, or a source verifies a class is not applicable; exact destination and content revision match the grant; the session is current and connected/reconciled; the grant is unexpired and unconsumed for its declared stage. This is a shape example only. No current producer establishes these facts end to end.
- **Reject unknown applicability:** if tool declarations or provider transformations are `unknown`, do not send prompt material to `/apply-template`, `/tokenize`, or inference.
- **Reject changed destination/material/session:** changing destination to `local-server-B`, modifying any ordered request material/provenance, or advancing/replacing the session revision invalidates the binding before prompt-bearing transmission.
- **Reject terminal consent:** revoked, expired, missing, or already consumed grant is ineligible. Under the proposed rule, `now === expiresAt` is expired, consistent with the existing codec's `expiresAtMs <= nowMs` check; production policy and lifetime still require authority-owner review. A capture-access consent is not transmission consent.

## Data, Context, and Runtime responsibilities

- **Data/source inputs:** publish the access result and trusted source facts it actually provides, including source revision and provenance. Do not claim per-operation applicability or completeness beyond those facts.
- **Context/adapter:** determine per-operation applicability; capture and bind exact ordered request material, transformations and provenance; represent unsupported or unverified coverage as `unknown`. Its codec currently reports `applicableContextCoverage: "unknown"`, `providerToolDeclarationsCoverage: "unknown"`, `providerSystemPromptCoverage: "unknown"`, and target readiness not established. Therefore current capture cannot produce an eligible complete snapshot.
- **Transmission-grant authority:** own consent scope, expiry/lifetime and consumption semantics; verify exact binding at use time. A capture-access consent is not transmission consent. A ContextSnapshot or runtime reservation is not an authority decision.
- **Runtime:** provide the actual endpoint/model/config binding, permitted template transformation evidence, authoritative post-template token/count evidence, and compute/capacity grant. Define the stage-specific input/output it can attest. Do not treat a capacity grant as permission to transmit.

### Staged validation (proposal)

1. **Before templating:** bind the exact outbound preparation payload, operation, destination, endpoint/model/config revision, allowed transformation and allowed stages to the current session and transmission grant. Confirm the grant permits sending this payload to `/apply-template` and `/tokenize`. If any outbound material, transformation, destination or stage scope is unknown or unverified, send nothing.
2. **Before forwarding template output or inference:** validate the actual returned transformation against the permitted transformation/config; calculate/use Runtime's authoritative post-template count; bind the exact resulting request material and provenance. Recheck current session, destination, content revision, grant scope and expiry against the resulting request before forwarding templated content or dispatching inference. If the transformation or resulting material is outside or unknown under the grant, fail closed.
3. Obtain/use the separate Runtime compute grant only after the actual count is known. Whether transmission consent is consumed at preparation or must be freshly granted for inference is an authority-owned stage-scope decision; do not assume reuse or renewal before that decision exists.

## Smallest follow-up and acceptance outline

Do not enable or alter candidate generation yet. First agree the Data access result and published trusted source facts; Context/adapter per-operation applicability, content revision and provenance; Runtime endpoint/model/config binding, permitted template/count evidence and compute grant; and authority-owned transmission stage scope, expiry and consumption. Then implement the ContextSnapshot producer at `pi-baobab/src/context-envelope.ts`; request a separately reviewed integration change to candidate preparation in `pi-baobab/src/extension.ts` only after those inputs exist.

Synthetic acceptance should use a recording transport and fake authority. Assert zero prompt-bearing requests for unknown coverage, stale session, changed destination/content, missing/revoked/expired/consumed consent. For eligible synthetic input, verify the exact preparation payload and allowed transformation/stages are bound before `/apply-template` and `/tokenize`; reject unknown or mismatched actual transformation; reject based on authoritative post-template count before inference; revalidate session, destination, exact resulting content and grant at forwarding/inference boundary. Check whether one grant covers both preparation calls or a fresh grant is needed only after the authority defines stage consumption. Preserve the existing sequential text generation and its current authorization/size checks while this gate remains unimplemented.

## Evidence limits and shared paths

At baseline `7ed316e`, §21.4 records synthetic capture checks and strict source typechecks, including the v4 current-system-prompt capture. They do not exercise a live Pi session, human UI consent, full applicable context, provider transformations/final payload, destination identity, generation, persistence, or writeback. Existing candidate `/apply-template` and `/tokenize` calls establish code paths, not consent acceptance. The synthetic examples above are not verification results.

Shared paths requiring owner coordination: ContextSnapshot producer in `pi-baobab/src/context-envelope.ts`; prompt-bearing candidate integration in `pi-baobab/src/extension.ts`; Data's access result and published source facts; Context/adapter's per-operation applicability, transformation and provenance; Runtime's endpoint/model/config binding, template/count evidence and compute grant; transmission authority's consent scope, expiry, stage scope and consumption. No session source/fixture, API route, database schema, or SRS status is changed by this proposal.
