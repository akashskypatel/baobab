# Recovery and backup baseline assessment (design note)

Existing recovery evidence and implementation paths, read-only:

- `server/src/services/storage.ts` selects `<DATA_DIR>/baobab.db` (`DATA_DIR` defaults to `/data`, so the default path is `/data/baobab.db`); it creates the directory. It does not define a backup/restore protocol, retention, integrity manifest, or restore point.
- `server/src/db/index.ts` initializes tables idempotently and sets SQLite WAL mode and adds `project_files.extracted_text` with a column-presence check. It has startup schema initialization but no migration ledger/versioned rollback or interrupted-migration recovery evidence in the inspected path.
- `server/src/db/conversation-resource-enrollments.ts` and `conversation-resource-capabilities.ts` initialize schema and enforce authority/lifecycle rules; they are not general persistent-data backup/restore mechanisms.
- `server/src/db/tool-receipts.ts` and `tool-approvals.ts` preserve operation/effect and approval-consumption state. They do not hold arbitrary entity history or restore prior values.
- The proposed StoredRevision v1 contract is compare-and-swap: entityId, schemaVersion, revision, expectedRevision, scope, integrity. Its CAS behavior prevents a stale write from winning; a revision token does not make prior contents retrievable and does not itself prove an integrity digest or recoverability.
- SRS §24 condition 9 requires failed operations not corrupt persistent data; §21.4 records bounded restart/persistence checks, not a general backup/restore or migration recovery qualification. The RecoveryReport v1 behavior explicitly calls for interruption/incompatible backup handling and lineage review, which is not demonstrated by those checks.

Concrete first milestone under existing `tickets/recovery/index.md` (no production/policy choices needed): read-only inventory of database tables and file/blob locations with owning route/store, row-to-file references, deletion coupling, WAL mode, schema initialization/migrations, and known evidence. `files.ts` splits deletion: `deleteFileFromDisk(storage_path)` then `DELETE FROM project_files WHERE id = ?`; interruption between these calls can leave a row without a file or an orphan file, and no restore lineage is shown. Next, design a versioned backup manifest with content digests, restore point identity, lineage, compatibility checks, and isolated restore procedure. Do not implement restore until Main and Data/storage settle online backup consistency, transaction/WAL handling, encryption/key ownership, retention/deletion behavior, and migration rollback/forward-only policy. Coordinate with storage/transfer owners. No duplicate ticket and no source/schema edits made.

Unmet dependencies: no declared backup location or schedule; no snapshot-consistency mechanism for SQLite plus file blobs; no integrity/lineage manifest; no tested restore path; no explicit retention/deletion policy; no migration version ledger/rollback evidence. Trigger a limited recovery verification slice only after backup owner and reference dataset/environment are authorized. Do not treat synthetic fixture evidence or CAS conflicts as recovery qualification.

## Joint audit sink and recovery record options (read-only design)

Audit sink options for Main/Data review: (A) append-only SQLite table committed in the same transaction boundary as the authorization decision/read gate, with a unique eventId and exact-body duplicate check; (B) a dedicated append-only store owned by Main with idempotent append keyed by eventId. Either option must make ambiguous acknowledgements resolvable by retrying identical eventId/body, reject mismatched body reuse, restrict read access, and define retention/deletion. No option is selected until Main names the store owner and Data confirms that authorization succeeds before audit persistence and before any body bytes.

RecoveryReport v1 field examples, pending Storage/Main semantics review:

- `backupId`: opaque identifier for one immutable backup artifact.
- `schemaVersion`: version of the manifest format (not a claim that every database migration is reversible).
- `scope`: explicit included database and blob/resource scope; no implicit all-data claim.
- `restorePoint`: source timestamp/sequence and consistency boundary, including SQLite WAL treatment.
- `integrity`: algorithm and digest(s) over the manifest and each included artifact, verified before restore.
- `affectedRecords`: counts/opaque IDs of records restored, skipped, or rejected; no protected text.

Valid example: an authorized isolated restore from backup `bkp-opaque-1`, manifest schema 1, scope limited to one fixture dataset, matching DB/blob digests, and explicit restore point; report restored/omitted counts. Rejected example: mismatched blob digest or unsupported schema; refuse restore and report integrity/schema failure without modifying destination. These examples are proposals, not an approved contract.

Ownership gates: Data/storage owns DB schema and migration sequence; Main selects/owns durable backup and audit store; Assurance defines event/report semantics and evidence; policy owner sets retention/deletion and encryption/key handling; route owner resolves authorization and artifact-reference disclosure. None of these proposals authorizes a shared file edit.
