# Adapter selection conflict review packet

**Status:** Isolated conflict guard proposal. No AdapterSelection v1, inheritance policy, or activation behavior is frozen.

## Grounded local behavior

SRS SCP-035 requires an explicit precedence policy for competing adapter selections. SCP-036 requires prevention of ambiguous activation by requiring a selection or documented resolution policy. The selection ticket asks to resolve authorized inheritance deterministically and report conflicts before activation. ADP-006/007 separately require compatibility checks and scope-policy selection.

`../src/adapter-selection-conflict-guard.ts` accepts candidate IDs supplied by a future trusted resolver. It rejects malformed, sparse, or duplicate IDs; reports no candidates; requires an explicit choice when more than one candidate is present; and rejects a choice outside the supplied candidate set. One candidate is only reported as unambiguous among the provided set. This does not choose an adapter or permit use.

## Trusted input assumptions and limits

The caller must already provide the complete candidate set eligible for the exact current scope and request. The helper does not resolve scope ancestry, authorize inheritance, apply precedence, inspect AdapterManifest, check base/model/engine compatibility, account for weights, or register/activate adapters. A caller-supplied explicit choice is not authenticated user approval. Even `candidate-unambiguous` is not authorization or compatibility.

The existing ScopeBinding resolver only returns a selected/ambiguous/unassigned scope shape with direct parents and revision; its examples state that it does not establish eligibility or authorization. Parent relationships alone grant no access. ScopeDecision and AdapterManifest remain proposed upstream contracts, and no adapter catalog/selection implementation exists in `pi-baobab/src`. Therefore a complete inheritance/composition result cannot be claimed here.

## Verification evidence

The fixture covers empty, one-candidate, competing candidates without choice, valid/invalid explicit choices (including a choice against an empty set), duplicate IDs, and sparse arrays. It ran with Bun 1.4.0 using `bun pi-baobab/functional-tests/adapter-selection-conflict-guard.check.ts`; exit code 0, no stdout or stderr. Source SHA-256: `F05E95FD91EE7240EAAA2A946A718673110109387DE282A47294227E9A1230C1`; fixture SHA-256: `89D7FABF8BEBB5332C1DDA9175A1895F40DD42E5D51EA0837E48015B8D088362`. Evidence is limited to synthetic conflict guard behavior; no auth, inheritance, catalog, compatibility, activation, or production integration was exercised.
