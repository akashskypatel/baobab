# Recovery and backup baseline assessment (design note)

Existing recovery evidence and implementation paths, read-only:

- `server/src/services/storage.ts` selects `<DATA_DIR>/baobab.db` (`DATA_DIR` defaults to `/data`, so the default path is `/data/baobab.db`); it creates the directory. It does not define a backup/restore protocol, retention, integrity manifest, or restore point.
- `server/src/db/index.ts` initializes tables idempotently and sets SQLite WAL mode and adds `project_files.extracted_text` with a column-presence check. It has startup schema initialization but no migration ledger/versioned rollback or interrupted-migration recovery evidence in the inspected path.
- `server/src/db/conversation-resource-enrollments.ts` and `conversation-resource-capabilities.ts` initialize schema and enforce authority/lifecycle rules; they are not general persistent-data backup/restore mechanisms.
- `server/src/db/tool-receipts.ts` and `tool-approvals.ts` preserve operation/effect and approval-consumption state. They do not hold arbitrary entity history or restore prior values.
- The existing scope catalog CAS returns a current `revision` token and catalog values; it does not implement the proposed StoredRevision v1 envelope fields `entityId`, `schemaVersion`, `expectedRevision`, `scope`, or `integrity`. The proposed contract is not an implemented history format. CAS rejects stale writes; it does not make prior values retrievable or prove integrity/recoverability.
- SRS §24 condition 9 requires failed operations not corrupt persistent data; §21.4 records bounded restart/persistence checks, not a general backup/restore or migration recovery qualification. The RecoveryReport v1 behavior explicitly calls for interruption/incompatible backup handling and lineage review, which is not demonstrated by those checks.

Concrete first milestone under existing `tickets/recovery/index.md` (no production/policy choices needed): read-only inventory of database tables and file/blob locations with owning route/store, row-to-file references, deletion coupling, WAL mode, schema initialization/migrations, and known evidence. `files.ts` splits deletion: `deleteFileFromDisk(storage_path)` then `DELETE FROM project_files WHERE id = ?`; if disk unlink succeeds and row deletion is interrupted, the database row survives while its file is missing. The opposite orphan-blob outcome is not caused by this observed order; no restore lineage is shown. Next, design a versioned backup manifest with content digests, restore point identity, lineage, compatibility checks, and isolated restore procedure. Do not implement restore until Main and Data/storage settle online backup consistency, transaction/WAL handling, encryption/key ownership, retention/deletion behavior, and migration rollback/forward-only policy. Coordinate with storage/transfer owners. No duplicate ticket and no source/schema edits made.

Unmet dependencies: no declared backup location or schedule; no snapshot-consistency mechanism for SQLite plus file blobs; no integrity/lineage manifest; no tested restore path; no explicit retention/deletion policy; no migration version ledger/rollback evidence. Trigger a limited recovery verification slice only after backup owner and reference dataset/environment are authorized. Do not treat synthetic fixture evidence or CAS conflicts as recovery qualification.

## Joint audit sink and recovery record options (read-only design)

Audit sink options for Main/Data review (design only): (A) co-located append-only SQLite table with unique eventId and exact-body duplicate checks. Where feasible, a DB transaction can include the authorization-relevant DB consistency check and audit append. External authentication/policy evaluation occurs outside that DB transaction, as does HTTP response delivery. (B) dedicated append-only store with idempotent append keyed by eventId; this has an independent lifecycle and adds cross-store consistency/availability cost. Either option must resolve ambiguous acknowledgements by retrying identical eventId/body, reject mismatched body reuse, restrict reads, and define retention/deletion. Conditional preference: co-located SQLite if Data confirms the authoritative permission binding and Main accepts its lifecycle/transaction limitations; otherwise Main/Data must jointly review the dedicated store. Neither is selected.

RecoveryReport v1 field examples, pending Storage/Main semantics review:

- `backupId`: opaque identifier for one immutable backup artifact.
- `schemaVersion`: version of the manifest format (not a claim that every database migration is reversible).
- `scope`: explicit included database and blob/resource scope; no implicit all-data claim.
- `restorePoint`: source timestamp/sequence and consistency boundary, including SQLite WAL treatment.
- `integrity`: algorithm and digest(s) over the manifest and each included artifact, verified before restore.
- `affectedRecords`: counts/opaque IDs of records restored, skipped, or rejected; no protected text.

Valid example: an authorized isolated restore from backup `bkp-opaque-1`, manifest schema 1, scope limited to one fixture dataset, matching DB/blob digests, and explicit restore point; report restored/omitted counts. Rejected example: mismatched blob digest or unsupported schema; refuse restore and report integrity/schema failure without modifying destination. These examples are proposals, not an approved contract.

Ownership gates: Data/storage owns DB schema and migration sequence; Main selects/owns durable backup and audit store; Assurance defines event/report semantics and evidence; policy owner sets retention/deletion and encryption/key handling; route owner resolves authorization and artifact-reference disclosure. None of these proposals authorizes a shared file edit.

## RecoveryReport v1 field sketch (illustrative, incomplete)

| Field | Proposed serialized type | Meaning/limit |
|---|---|---|
| `backupId` | string, required, non-null | Opaque immutable backup identifier. |
| `schemaVersion` | positive safe integer, required | Manifest schema version only; does not imply reversible migrations. |
| `scope` | object, required | Explicit included database/blob scope; internal entity IDs only, no implicit all-data claim. Exact shape pending owner review. |
| `restorePoint` | object, required | Source UTC timestamp and snapshot/consistency marker. Units: epoch milliseconds for timestamp if serialized numerically; WAL/snapshot semantics unresolved. |
| `integrity` | object, required | Algorithm identifier and digest for manifest and each artifact; canonical encoding/coverage unresolved. |
| `affectedRecords` | object, required | Nonnegative safe integer counts for restored/skipped/rejected records; optional opaque IDs only if authorized. |

Valid illustration: restore one explicitly scoped fixture backup with supported manifest version, all declared DB/blob digests verified before writing destination, and report restored/skipped/rejected counts. Rejected illustration: unsupported schema or any mismatched digest; refuse before destination mutation and report controlled rejection. This field sketch is intentionally incomplete: nullability/units of nested fields, source DB/WAL consistency, destination atomicity, backup lineage, and failure report persistence need Main/Data/Storage decisions.

### Bounded maintenance/change-impact evidence slice

Use the existing Maintenance ticket to record one observable interface change already integrated: bridge-only `/sessions/candidates/status` now adds nested failure metadata while browser SSE payload remains unchanged. Evidence needed: mainline identity `1ca16149` (source change commit `a0a3d48`), exact changed serializer symbols, bridge known-field consumer (`readCandidateSetStatus`/`applyCandidateSetStatus`), and approved synthetic fixture receipt. Browser wire code/parser unchanged is source inspection only (`parseCandidateEvent` exact-key allowlist); the fixture tested bridge status response, not browser SSE behavior. Scope only this one compatibility boundary; do not claim consumer binding or REL-005. Dependency: source pins and test receipt are present; no external resource needed. Trigger additional consumer integration only after owner contract review.
