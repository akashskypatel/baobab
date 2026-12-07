# Design constraints

The SRS defines the requirements. These constraints summarize implementation boundaries and proposals. Where a producer or contract is still proposed, its examples cannot authorize a production operation.

## Session, context, and revisions

Bind candidate events to the accepted session revision, pairing epoch, candidate-set generation, and branch. Reject stale events and keep partial output distinct from an authoritative final revision. Persist reviewed revisions without overwriting original output or treating UI focus, local drafts, or rejection as an authorization decision.

Derive authorized context from the accepted visible prefix. Do not infer the private Pi leaf or broaden capture when synchronization is limited. Recheck consent, expiry, scope, and revision before collecting protected context and before committing an operation that depends on it.

## Scope and training examples

Treat catalog identity, direct-grant discovery, and operation authorization as distinct facts. Evaluate current scope and revision at use. A direct grant cannot imply parent, sibling, transfer, or unrelated operation authority.

Bind examples to dataset, record, output, context, tokenizer and format revisions. Supervised masks must correspond to the selected target tokens. Preference examples require a common context and comparable outputs. Production approval remains dependent on current rights, consent, and held-out separation. Reject stale, conflicting or unknown provenance.

## Runtime, workers, and capacity

Bind capability evidence to the actual server instance and loaded model, tokenizer, adapter and configuration. Invalidate the binding on replacement. A configured path or retained benchmark cannot establish the identity of a running instance. Keep application grants and host reservations distinct. Release capacity only with evidence that the exact attempt stopped or did not consume it.

A training worker needs bounded requests, results, errors, and cancellation, with exact attempt identity throughout. The JSON Lines worker protocol remains a proposal. For a first local attempt, one admission transaction is preferred only when current authorization, job revision and grant writers can share a verified transaction. Otherwise define fenced recovery before implementation. Launch and stop remain separate effects. Uncertain commits or dispatches must prevent blind replay.

The TypeScript parent harness sends unversioned, fixture-specific commands to a JavaScript fake worker. The fake emits proposed versioned responses validated by the TypeScript decoder. This does not establish a TypeScript–Python wire contract or a production supervisor. A cancellation acknowledgement or direct-child exit does not prove the old attempt process tree stopped.

A host supervisor should track owned process identity and descendants. Account for platform isolation, read-only custody, timeouts and stop evidence. Historical import checks cannot establish training or egress qualification.

## Adapter selection and evaluation

Verify the digest of the exact bounded artifact bytes and the associated base. Registration still requires authoritative manifest, scope and lifecycle evidence. Do not choose among multiple eligible candidates without an applicable approved selection policy or explicit choice.

Evaluate only comparable measurements from the required baselines. Preserve metric direction and distinguish missing or invalid evidence from a failed threshold. A passing synthetic guard or evaluation result cannot publish an adapter. Activation requires current approval, exact loaded object identity, a durable per-scope revision check, and safe rollback.

## Tool decisions and receipts

Evaluate the exact actor, operation, scope, branch and current permission facts. A human approval cannot override Pi or operating-system denial or unknown state. Obtain confirmed one-time consumption before dispatch becomes eligible.

Persist the intent before dispatch. Record dispatch only after its acknowledgement and keep possible submission distinct from confirmed effects. On uncertainty, reconcile the exact invocation rather than redispatching. Protect audit and receipt data and keep temporary evidence custody separate from durable storage guarantees.

See [Pi session interface](INTERFACE.md), [CapabilityReport consumption](LLAMA_CAPABILITIES.md), and [SRS](SRS.md) for requirements and verified behavior.
