# Maintenance evidence slice: bridge status compatibility

Scope: one migration boundary from mainline identity `1ca16149`. Source pins: server producer `cdde3d585aad00ed511254291c47f0e4265d4ecd` (commit `a0a3d48`); fixture `6730df46bc4270528b9f6921b9336466bdbab724`; Pi extension `2a83a4816ab95fb49808220740f424731aba51be`; browser parser `a78323136ac43d26c6fad107e1933fa6cc2b6dbf`. No further compatibility behavior is claimed.

| Surface | Evidence | Claim limit |
|---|---|---|
| Producer | `server/src/routes/piSessions.ts`, bridge `POST /sessions/candidates/status`, adds nested per-branch `failureRecord` for admitted terminal errors. | Bridge status only. No browser SSE payload change. |
| Bridge consumer | `pi-baobab/src/extension.ts` `readCandidateSetStatus` and `applyCandidateSetStatus` use known response properties. | No Pi/UI consumer binding to FailureRecord. |
| Browser wire/parser | `server/src/routes/piSessions.ts` `candidatePayload` live/replay and `src/api/piSessions.ts` `parseCandidateEvent` exact-key parser are unchanged by the commit at source pins above. | Source inspection only; browser live/replay compatibility was not tested in the fixture. |
| Synthetic fixture | `server/functional-tests/CandidateFailureRecordStatusCheck.ts`; approved pinned image `sha256:df80d46f3265a07506236060468312b85f32da29994f6f57a59fbbadbc438ed2`; explicit second-run Docker exit 0 in approximately 3.1 seconds, no stdout/stderr, cleanup confirmed. | Synthetic Fastify route/bridge path only. Does not test live provider, actual Pi, browser SSE, user UI, consumer binding, durable output reference, REL-005, or retry exhaustion. |

Next maintenance trigger: when a consumer binds to the proposed record or route envelope changes, record before/after producer and consumer pins, exact fixture receipt, and compatibility disposition. Do not infer unchanged browser behavior from bridge fixture results.
