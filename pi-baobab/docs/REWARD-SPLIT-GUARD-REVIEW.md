# Reward split guard review packet

**Status:** Isolated data-boundary helper proposal. No PRM training, RewardEvidence v1, or reward-quality claim.

## Grounded scope

SRS DAT-023 requires separate training/evaluation datasets and prevention of known duplicates; DAT-024 keeps related branches from the same source task together where separation could contaminate evaluation; DAT-030 prevents teaching tasks, branches, and derived examples from entering independent evaluation data for the same operation. TRN-006 uses approved step-level evaluation data to train a separate PRM; EVL-012 validates it against independent step-level evaluation data.

`../src/reward-split-guard.ts` compares caller-supplied nonempty training and evaluation source-task ID sets for a single operation. It rejects empty sets and malformed, sparse, blank or repeated IDs and reports exact overlapping IDs. It checks only explicit task-ID overlap, a necessary but insufficient disjointness condition.

## Assumptions and limits

The caller supplies complete, authoritative source-task memberships and binds both sets to the same operation and dataset revisions. No such producer is wired here. IDs are opaque strings and equality is exact. This helper does not verify that IDs are authentic, that related/derived branches map to the same source task, that the records are approved step-level labels, that splits have rights/lineage, that derived examples or content are non-duplicates, or that a PRM is trained or independently qualified. Overlap-free output is not proof of holdout independence or reward quality.

The train-worker lane has only partial Unsloth import/device evidence; it did not load a model or train. The reward ticket requires independent criteria and sufficient evaluation data before qualification. No model, data store, job, GPU, runtime or shared resource is accessed by this pure helper.

## Fixture and proposed command

The synthetic fixture covers disjoint IDs, one and multiple overlap behavior, empty membership on either side, duplicate input IDs, sparse arrays and blank IDs. It ran with Bun 1.4.0 using `bun pi-baobab/functional-tests/reward-split-guard.check.ts`; exit code 0, no stdout or stderr. Source SHA-256: `F1470795F720D6F0FF14C274D1A616B8F33A915076E8F3275A88136D4A3F9ACB`; fixture SHA-256: `B938D858D8200AC5FF4F67EB14AF91C209A0369CD9B980D75F4F56B0F821AE4F`. Evidence is limited to synthetic source-task ID overlap checks with nonempty membership on both sides. No dataset, lineage producer, rights, PRM, model, or production behavior was exercised.
