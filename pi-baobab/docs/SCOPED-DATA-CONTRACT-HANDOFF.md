# Scoped-data contract examples and readiness

This handoff records source-backed boundaries and proposed consumer examples for access, scope policy, and training examples. Examples marked **proposed** describe ticket contracts; they are not evidence of a live production decision.

## ScopeBinding v1: existing source boundary

The repository-root `src/types/scopeBinding.ts` defines selected, ambiguous, and unassigned results. `src/types/scopeBinding.examples.md` provides corresponding valid JSON fixtures and malformed/stale rejection cases. The resolver consumes caller-supplied catalog and eligibility inputs; shape validation and synthetic fixtures do not authenticate either input or prove authorization.

The scope eligibility handoff further states that the server must authenticate the actor and confirm the current conversation resource ID. Existing `Conversation.projectId` is not a training-scope binding. The authenticated production caller remains **pending**. Until it supplies current authenticated resource association and trusted eligibility for the exact catalog revision, consumers must not use a ScopeBinding as authorization or training readiness.

## AccessDecision v1: proposed contract

Proposed fields: `principal` (authenticated actor identity), `operation` (operation identifier), `resource` (resource identifier), `destination` (intended recipient or endpoint), `policyRevision` (opaque policy version), `expiry` (absolute Unix epoch milliseconds), and `outcome` (`allow` or `deny`). IDs and revisions are opaque, nonempty strings; expiry is a safe integer in milliseconds. The decision is bound to one principal, operation, resource, destination, and policy revision. It is valid only while `now < expiry`; at the exact expiry instant it is expired. Record the decision without credentials or secret material, including denied decisions. A request rejected before an authenticated principal exists still needs a sanitized audit outcome; the contract has no principal representation for this case, so define an anonymous/unknown principal or a separate pre-auth denial record before implementation.

**Proposed allowed example:**

```json
{"principal":"user-17","operation":"transmit-feedback","resource":"conversation-42","destination":"teacher-3","policyRevision":"policy-8","expiry":1893456000000,"outcome":"allow"}
```

**Proposed rejection:** stale credentials are rejected before a decision is issued; do not create an allow decision for that request. A request for `teacher-4` using the decision above is denied because the destination does not match. A stale policy revision or decision at/after expiry also fails closed. No `AccessDecision` producer was found in the inspected source; whether unauthenticated denials use a separate audit record or an explicit anonymous principal remains an open contract question.

## ScopeDecision v1: proposed contract

Proposed fields: `actor` (authenticated actor identity), `sourceScope` and `targetScope` (opaque scope IDs, nullable only when the operation has no source or target), `permission` (permission identifier), `direction` (`direct`, `parent-to-child`, or `child-to-parent`), `policyRevision` (opaque revision), and `outcome` (`allow` or `deny`). This decision applies to exactly one actor, permission, direction, and scope pair. Normal access is limited to the same scope. Parent relationships alone grant no permission; any inheritance requires an explicit direction-specific grant. Cross-scope transfer/promotion is a separate operation with its own authorization and lineage record; it is not a read grant or inheritance. The authoritative consumer must obtain/re-evaluate a current decision at the point of use, including for pending jobs, because it cannot assume it observed revocation.

**Proposed allowed example:**

```json
{"actor":"user-17","sourceScope":"scope-a","targetScope":"scope-a","permission":"read-records","direction":"direct","policyRevision":"policy-8","outcome":"allow"}
```

**Proposed rejection:** access from `scope-a` to sibling `scope-b` with `permission: "read-records"` remains denied, even if a generic read grant exists for `scope-a`. Explicit inheritance applies only along a permitted ancestor/descendant direction, never to a sibling. A transfer is a separately approved operation that creates an authorized destination revision with lineage; it does not make the sibling read grant valid. A previously allowed decision is not reusable after revocation; the authoritative consumer must check again at use. No production ScopeDecision evaluator was found in the inspected source; this example is not a live authorization result.

## TrainingExamples v1: proposed contract

Proposed fields: `datasetVersion` (immutable dataset ID and version), `method` (`supervised` or `preference`), `sourceRevision` (immutable source record revision), `chosen` (versioned output object with output revision, common-context revision, and token sequence), `rejected` (the same versioned output object for preference, null for supervised), `tokenMask` (optional object pairing tokenizer revision with a boolean per target token), and `format` (versioned serialization identifier). Preference requires a non-null `rejected`; supervised requires `rejected: null`. For a preference pair, `sourceRevision` must resolve to an immutable source record that explicitly identifies the common context revision and both output revisions; if it cannot, the contract needs separate `commonContextRevision` and output revision fields before implementation. Token arrays and masks must use the tokenizer named by the dataset version/format; mask length equals the selected target token count. Preference-pair mask meaning (chosen-only versus per-output masks) remains undecided, so the preference example omits the optional mask. The supervised correction example shows one proposed optional mask shape. Source approval, rights, and dataset split must be checked by their owning producers before formatting.

**Proposed valid preference example:**

```json
{"datasetVersion":{"datasetId":"ds-4","version":"v3"},"method":"preference","sourceRevision":"record-r9","chosen":{"revision":"chosen-r2","contextRevision":"ctx-r5","tokens":["answer"," A"]},"rejected":{"revision":"rejected-r4","contextRevision":"ctx-r5","tokens":["answer"," B"]},"format":"baobab-training-v1"}
```

**Proposed supervised correction example:**

```json
{"datasetVersion":{"datasetId":"ds-4","version":"v3"},"method":"supervised","sourceRevision":"correction-r6","chosen":{"revision":"corrected-r3","contextRevision":"ctx-r5","tokens":["reason"," corrected"]},"rejected":null,"tokenMask":{"tokenizer":"tokenizer-rev-2","target":[false,true]},"format":"baobab-training-v1"}
```

**Proposed rejection:** reject the pair if the chosen and rejected records have different context revisions, either output is incomplete without supporting feedback, or the token mask length differs from the selected output token count. Contradictory feedback requires an explicit disposition (for example, `quarantined` or `superseded`) before producing an example; silently selecting one signal is invalid.

No formatter or token-mask producer was found in the inspected source. These examples do not establish approved source provenance, reproducible dataset membership, held-out separation, or compatibility with a training runtime.

## Readiness and dependency order

1. **Access and storage:** Access is priority band 1; establish authenticated principal/resource/destination decisions first. Storage is also priority band 1/3; stable revisioned storage is needed before records, grants, and audit outcomes can be durable. They can be drafted independently, but protected feature integration waits for both owners' boundaries.
2. **Scope identity and policy:** use the current catalog plus authenticated resource association and trusted eligibility to resolve a ScopeBinding, then evaluate a distinct operation-specific ScopeDecision. The current resolver/catalog slices do not supply the authenticated caller or production authorization. Policy evaluation requires current decisions at use.
3. **Records and feedback:** bind approved, revisioned source records and attributed feedback to the resolved scope; establish rights, consent, redaction, and conflict disposition.
4. **Transfer and datasets:** require an authorized explicit transfer and lineage, then create reproducible dataset versions with training/evaluation separation.
5. **Training examples and teacher data:** format only approved records from an eligible training split; validate context equality, masks, rights, and teacher approval before consumers use examples.
6. **Workspace UI:** display scope and object revisions and request fresh decisions; UI state alone must not confer authority.

**External prerequisites:** feedback consumes the current `BranchRevision` to bind its target. Intake consumes a post-execution `ToolReceipt` as evidence of the completed side effect; a receipt does not authorize dispatch. Teacher-data consumes a current `ControlLease` to bind the permitted teacher/session actions. These interfaces are owned outside scoped data. Their existence does not grant scope access: consumers must bind each use to a current access and scope decision. No shared runtime capacity is reserved for this category, so integration sequencing must be coordinated with the BranchRevision/replay, ToolReceipt/assurance, and ControlLease owners.

The next product slice should therefore be the access producer and its boundary fixtures, after the contract owner reviews these examples. Scope policy and training examples depend on that boundary and on their respective producers. No shared route, database composition, contract register, or SRS status is changed by this handoff.
