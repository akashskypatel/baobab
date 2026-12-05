# Maintenance companion: session stream framing impact

Review draft for `maintenance/companion`, scoped to target `864f2b352ed8fabc87ecb1da361d4e4e2e849010`, tree `aab1753ebb6a977e4dd05055d744a62ed8585fae`. This is a separate wire-framing compatibility record, not the bridge-status or Last sync traces. The existing [ChangeImpact examples](acceptance-reconciliation.md) remain proposed and do not bind consumers. No requirement status is promoted.

## Changed boundary and consumers

Commit `3666f53f7545ee0b1e2ee0ad703f2e7636b02bba` changed `src/api/piSessions.ts` from blob `a78323136ac43d26c6fad107e1933fa6cc2b6dbf` to `e2106e88128bf28e5bda9299162612272f1a0b92`. `readPiSessionStream` drains complete SSE lines/events before checking the remaining chunk buffer. Several individually valid frames can therefore exceed one event's size limit in aggregate without being rejected solely because they arrived together. The per-event and decoded-payload size checks remain in source; that observation is source inspection, not an executed negative test.

The server stream producer is `server/src/routes/piSessions.ts` blob `cdde3d585aad00ed511254291c47f0e4265d4ecd`; the browser consumer is `src/components/pi/PiSessionPanel.tsx` blob `12da10a19e9db6a691af57e349793c90f96d5aee`. Snapshot parsing still validates protocol version 1 and identity/sequence fields. The change does not itself introduce a new wire version or persistent-data migration. No conclusion about a live server-to-browser workflow follows from the parser-only fixture.

## Preserved workflow and unavailable claim

`pi-baobab/functional-tests/SessionStreamFramingCheck.mjs` at blob `2fca92027ae7b0b44398686aabcf2448d872da86` executes the actual parser with an intercepted synthetic `ReadableStream`: two individually valid 270,000-character snapshot frames arrive coalesced above the aggregate event-size limit, followed by a split multibyte character; pending, streaming and terminal candidate frames are also coalesced/split. The expected callbacks preserve order and content. Commit `80bcded5f2b5d7365b751c186c6f2a703fcbfc5d` added the candidate framing assertions.

The retained `C:/Users/Akash/.codex/evidence/AGENT_baobab-candidate-framing-r1/run-result.json` SHA-256 `5E14D3D141C193962E8B01B35A492FE9C46A4106B02CF06CFDBB75F903FFD88E` records parser and fixture blobs, image `sha256:73db2c4858a81e861ade02d378053b04c599a132c3d5edd54af863c24db76d4c`, exit 0, `PASS valid coalesced and split SSE frames`, and reported container-name and owner-label absence. This supports actual parser execution with substituted transport only. The fixture supplies valid frames; oversized single-event rejection was not exercised by this check. Reject any claim that this receipt proves that negative case or unchanged full live server→browser behavior.

Illustrative ChangeImpact disposition: affected interface is the browser SSE parser's framing behavior; consumer is PiSessionPanel; the observed compatibility case preserves valid snapshot/candidate callbacks; the cited receipt qualifies only its synthetic transport scope. Interactive owns the parser/consumer; Main coordinates shared integration. MNT-008/010/012 and PI-003/FV-003 are traceability associations, not completed requirements or full scenario acceptance. Durable receipt custody remains owner-gated.
