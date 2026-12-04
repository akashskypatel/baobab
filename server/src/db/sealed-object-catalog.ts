import { createHash } from 'node:crypto';
import type Database from 'better-sqlite3';

// Unconnected catalog: callbacks represent trusted authority/seal verification;
// no actual filesystem seal, entitlement, startup wiring or GC is provided.
// Trusted synchronous callbacks must only read authoritative facts through the supplied connection in its transaction/snapshot: no writes, transaction control, PRAGMAs, external or async I/O. This capability does not sandbox callbacks;
// A production adapter must establish these obligations.
// Each version ID is a separately preallocated immutable generation identity, never a path or mutable slot. A new generation requires a new ID;
// Catalog revision is independent.
export type Inventory = { scope: string;
  opId: string;
  kind: 'dataset.publish';
  datasetId: string;
  releaseId: string;
  releaseVersionId: string;
  splitRole: 'train' | 'validation' | 'evaluation';
  splitVersionId: string;
  lineageId: string;
  sourceVersionId: string;
  extractVersionId: string;
  successorRef: string;
  receiptId: string };
export type Seal = { version: 'seal-v1';
  role: 'source' | 'extract';
  versionId: string;
  digestProfile: 'sha256-raw-v1';
  digest: string;
  length: number;
  sealId: string;
  sealerRef: string };
type Db = Database.Database;
type Authority = { status: 'allow';
  authorizerRef: string;
  policyRevision: string } | { status: 'deny' | 'unavailable' };
export type Resolver = (input: { db: Db;
  phase: 'begin' | 'seal' | 'publish';
  inventory: Inventory;
  source: Seal | null;
  extract: Seal | null }) => Authority;
export type SealVerifier = (input: { db: Db;
  inventory: Inventory;
  source: Seal;
  extract: Seal }) => boolean;
export type Observer = (input: { db: Db;
  scope: string;
  opId: string;
  inventoryFingerprint: string;
  finalFingerprint?: string;
  successorRef:string;
  receiptId:string }) => 'allow' | 'deny' | 'unavailable';
type Result = { status: 'committed' | 'invalid' | 'denied' | 'conflict' | 'busy' | 'rolled-back' | 'unknown' };
type Receipt = { version: 'catalog-receipt-v1';
  inventory: Inventory;
  source: Seal;
  extract: Seal;
  inventoryFingerprint: string;
  finalFingerprint: string;
  authorizerRef: string;
  policyRevision: string };
type Observation = { status: 'confirmed';
  receipt: Receipt } | { status: 'absent' | 'unresolved' | 'conflict' | 'denied' | 'unavailable' };
const id = (x: unknown): x is string => typeof x === 'string' && /^[\x21-\x7e]{1,256}$/.test(x);
const hash = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v), 'utf8').digest('hex');
const inventoryFields = (i: Inventory) => [i.scope,i.opId,i.kind,i.datasetId,i.releaseId,i.releaseVersionId,i.splitRole,i.splitVersionId,i.lineageId,i.sourceVersionId,i.extractVersionId,i.successorRef,i.receiptId];
const sealFields = (s: Seal) => [s.version,s.role,s.versionId,s.digestProfile,s.digest,s.length,s.sealId,s.sealerRef];
const validInventory = (i: Inventory) => !!i && i.kind === 'dataset.publish' && ['train','validation','evaluation'].includes(i.splitRole) && inventoryFields(i).every(id) && i.sourceVersionId !== i.extractVersionId;
const validSeal = (s: Seal, role: Seal['role'], version: string) => !!s && s.version === 'seal-v1' && s.role === role && s.versionId === version && s.digestProfile === 'sha256-raw-v1' && hash(s.digest) && Number.isSafeInteger(s.length) && s.length >= 0 && id(s.sealId) && id(s.sealerRef);
export function inventoryFingerprintV1(i: Inventory): string { if (!validInventory(i)) throw new Error('invalid-inventory');
  return digest(['sealed-inventory-v1',...inventoryFields(i)]);
  }
export function publicationFingerprintV1(i: Inventory, source: Seal, extract: Seal): string { if (!validInventory(i)
    ||  !validSeal(source,'source',i.sourceVersionId)
    ||  !validSeal(extract,'extract',i.extractVersionId)) throw new Error('invalid-seals');
  return digest(['sealed-publication-v1',inventoryFingerprintV1(i),sealFields(source),sealFields(extract)]);
  }

export const sealedCatalogSchema = `
CREATE TABLE IF NOT EXISTS sealed_catalog_ops_v1 (
  scope TEXT NOT NULL,
  op_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind='dataset.publish'),
  dataset_id TEXT NOT NULL,
  release_id TEXT NOT NULL,
  release_version_id TEXT NOT NULL,
  split_role TEXT NOT NULL CHECK(split_role IN ('train','validation','evaluation')),
  split_version_id TEXT NOT NULL,
  lineage_id TEXT NOT NULL,
  source_version_id TEXT NOT NULL,
  extract_version_id TEXT NOT NULL,
  successor_ref TEXT NOT NULL,
  receipt_id TEXT NOT NULL,
  inventory_hash TEXT NOT NULL,
  final_hash TEXT,
  state TEXT NOT NULL CHECK(state IN ('staging','sealed','published')),
  revision INTEGER NOT NULL,
  PRIMARY KEY(scope,op_id),
  UNIQUE(scope,successor_ref),
  UNIQUE(scope,receipt_id),
  CHECK(source_version_id <> extract_version_id),
  CHECK((state='staging' AND revision=0 AND final_hash IS NULL) OR (state='sealed' AND revision=1 AND final_hash IS NOT NULL) OR (state='published' AND revision=2 AND final_hash IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS sealed_catalog_pins_v1 (
  scope TEXT NOT NULL,
  op_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('source','extract')),
  version_id TEXT NOT NULL,
  digest_profile TEXT NOT NULL CHECK(digest_profile='sha256-raw-v1'),
  digest TEXT NOT NULL,
  byte_length INTEGER NOT NULL CHECK(byte_length>=0),
  seal_id TEXT NOT NULL,
  sealer_ref TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('held','successor')),
  PRIMARY KEY(scope,op_id,role),
  UNIQUE(scope,op_id,version_id),
  FOREIGN KEY(scope,op_id) REFERENCES sealed_catalog_ops_v1 (
  scope,op_id)
);
CREATE TABLE IF NOT EXISTS sealed_catalog_receipts_v1 (
  scope TEXT NOT NULL,
  op_id TEXT NOT NULL,
  successor_ref TEXT NOT NULL,
  receipt_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  dataset_id TEXT NOT NULL,
  release_id TEXT NOT NULL,
  release_version_id TEXT NOT NULL,
  split_role TEXT NOT NULL CHECK(split_role IN ('train','validation','evaluation')),
  split_version_id TEXT NOT NULL,
  lineage_id TEXT NOT NULL,
  source_version_id TEXT NOT NULL,
  source_digest_profile TEXT NOT NULL,
  source_digest TEXT NOT NULL,
  source_length INTEGER NOT NULL,
  source_seal_id TEXT NOT NULL,
  source_sealer_ref TEXT NOT NULL,
  extract_version_id TEXT NOT NULL,
  extract_digest_profile TEXT NOT NULL,
  extract_digest TEXT NOT NULL,
  extract_length INTEGER NOT NULL,
  extract_seal_id TEXT NOT NULL,
  extract_sealer_ref TEXT NOT NULL,
  inventory_hash TEXT NOT NULL,
  final_hash TEXT NOT NULL,
  authorizer_ref TEXT NOT NULL,
  policy_revision TEXT NOT NULL,
  PRIMARY KEY(scope,op_id),
  UNIQUE(scope,successor_ref),
  UNIQUE(scope,receipt_id),
  FOREIGN KEY(scope,op_id) REFERENCES sealed_catalog_ops_v1 (
  scope,op_id)
);
CREATE TABLE IF NOT EXISTS sealed_catalog_audit_v1 (
  scope TEXT NOT NULL,
  op_id TEXT NOT NULL,
  phase TEXT NOT NULL CHECK(phase IN ('begin','seal','publish')),
  result TEXT NOT NULL CHECK(result='committed'),
  inventory_hash TEXT NOT NULL,
  final_hash TEXT,
  authorizer_ref TEXT NOT NULL,
  policy_revision TEXT NOT NULL,
  PRIMARY KEY(scope,op_id,phase),
  FOREIGN KEY(scope,op_id) REFERENCES sealed_catalog_ops_v1 (
  scope,op_id)
); `;
function ready(db: Db): boolean { if (db.inTransaction
    ||  db.memory
    ||  db.readonly
    ||  db.pragma('foreign_keys', {simple:true}) !== 1) return false;
  const journal=db.pragma('journal_mode',{simple:true});
  const sync=db.pragma('synchronous',{simple:true});
  return (journal==='wal'
    || journal==='delete') && (sync===2
    || sync===3);
  }
export function initializeCatalog(db: Db): void {
  if (!ready(db)) throw new Error('catalog-settings-required');
  db.transaction(() => {
    db.exec(sealedCatalogSchema);
    for (const statement of sealedCatalogSchema.split(';').map(s => s.trim()).filter(Boolean)) {
      const name = /^CREATE TABLE IF NOT EXISTS (\w+)/i.exec(statement)?.[1];
      if (!name) throw new Error('invalid-catalog-schema');
      const row = db.prepare<[string], { sql: string | null }>(
        "SELECT sql FROM sqlite_schema WHERE type='table' AND name=?",
      ).get(name);
      const normalize = (sql: string) => sql.replace(/\bIF NOT EXISTS\b/gi, '').replace(/\s+/g, ' ').trim();
      if (!row?.sql
    ||  normalize(row.sql) !== normalize(statement)) throw new Error('incompatible-catalog-schema');
    }
  }).immediate();
}
class Conflict extends Error {} class Denied extends Error {} class Unavailable extends Error {}
function write(db: Db, action: () => void): Result {
 if (!ready(db)) return {status:'invalid'};
 try { db.exec('BEGIN IMMEDIATE');
  } catch (e) { return {status:(e as {code?:string}).code === 'SQLITE_BUSY' ? 'busy' : 'unknown'};
  }
 try { action();
  if (!db.inTransaction) return {status:'unknown'};
  try { db.exec('COMMIT');
  return {status:'committed'};
  } catch { try { if (db.inTransaction) db.exec('ROLLBACK');
  } catch {} return {status:'unknown'};
  } }
 catch (e) { if (!db.inTransaction) return {status:'unknown'};
  try { db.exec('ROLLBACK');
  } catch { return {status:'unknown'};
  } return {status:e instanceof Denied ? 'denied' : e instanceof Conflict ? 'conflict' : e instanceof Unavailable ? 'unknown' : 'rolled-back'};
  }
}
function authority(resolver: Resolver, input: Parameters<Resolver>[0]) { const a=resolver(input);
  if (!input.db.inTransaction) throw new Unavailable();
  if (!a
    ||  a.status === 'unavailable') throw new Unavailable();
  if (a.status !== 'allow'
    ||  !id(a.authorizerRef)
    ||  !id(a.policyRevision)) throw new Denied();
  return {status:'allow' as const,authorizerRef:a.authorizerRef,policyRevision:a.policyRevision};
  }
function audit(db: Db,i: Inventory,phase: string,ih: string,fh: string|null,a: Extract<Authority,{status:'allow'}>) { if (db.prepare<[string,string,string,string,string|null,string,string]>(`INSERT INTO sealed_catalog_audit_v1 (scope,
      op_id,
      phase,
      result,
      inventory_hash,
      final_hash,
      authorizer_ref,
      policy_revision) VALUES (?,
      ?,
      ?,
      'committed',
      ?,
      ?,
      ?,
      ?)`).run(i.scope,i.opId,phase,ih,fh,a.authorizerRef,a.policyRevision).changes !== 1) throw new Conflict();
  }
type Op = { scope:string;
  op_id:string;
  kind:'dataset.publish';
  dataset_id:string;
  release_id:string;
  release_version_id:string;
  split_role:Inventory['splitRole'];
  split_version_id:string;
  lineage_id:string;
  source_version_id:string;
  extract_version_id:string;
  successor_ref:string;
  receipt_id:string;
  inventory_hash:string;
  final_hash:string|null;
  state:string;
  revision:number };
function inventoryFromRow(r: Op): Inventory {
  return {scope:r.scope,opId:r.op_id,kind:r.kind,datasetId:r.dataset_id,releaseId:r.release_id,releaseVersionId:r.release_version_id,splitRole:r.split_role,splitVersionId:r.split_version_id,lineageId:r.lineage_id,sourceVersionId:r.source_version_id,extractVersionId:r.extract_version_id,successorRef:r.successor_ref,receiptId:r.receipt_id};
}
function op(db: Db,scope: string,opId: string): Op | undefined { return db.prepare<[string,string],Op>(`SELECT scope,
      op_id,
      kind,
      dataset_id,
      release_id,
      release_version_id,
      split_role,
      split_version_id,
      lineage_id,
      source_version_id,
      extract_version_id,
      successor_ref,
      receipt_id,
      inventory_hash,
      final_hash,
      state,
      revision FROM sealed_catalog_ops_v1 WHERE scope=? AND op_id=?`).get(scope,opId);
  }
function seals(db: Db, i: Inventory, state: string): [Seal, Seal] {
  type Pin = {role:'source'|'extract';version_id:string;digest_profile:'sha256-raw-v1';digest:string;byte_length:number;seal_id:string;sealer_ref:string;state:string};
  const rows = db.prepare<[string,string],Pin>('SELECT role,version_id,digest_profile,digest,byte_length,seal_id,sealer_ref,state FROM sealed_catalog_pins_v1 WHERE scope=? AND op_id=?').all(i.scope,i.opId);
  if (rows.length !== 2) throw new Conflict();
  const make = (role: Seal['role'], version: string): Seal => {
    const row=rows.find(r=>r.role===role);
    if (!row
    ||  row.state!==state) throw new Conflict();
    const seal: Seal={version:'seal-v1',role,versionId:row.version_id,digestProfile:row.digest_profile,digest:row.digest,length:row.byte_length,sealId:row.seal_id,sealerRef:row.sealer_ref};
    if (!validSeal(seal,role,version)) throw new Conflict();
    return seal;
  };
  return [make('source',i.sourceVersionId),make('extract',i.extractVersionId)];
}
type BeginInput = { db: Db; inventory: Inventory; resolveAuthority: Resolver };
type SealInput = {
  db: Db; scope: string; opId: string; inventoryFingerprint: string;
  expectedRevision: 0; sourceSeal: Seal; extractSeal: Seal;
  resolveAuthority: Resolver; verifySeals: SealVerifier;
};
type PublishInput = {
  db: Db; scope: string; opId: string; inventoryFingerprint: string;
  finalFingerprint: string; expectedRevision: 1; resolveAuthority: Resolver;
};
type SettlementInput = {
  db: Db; scope: string; opId: string; inventoryFingerprint: string;
  successorRef: string; receiptId: string;
};
type StoredReceipt = {
  successor_ref: string; receipt_id: string; kind: string; dataset_id: string;
  release_id: string; release_version_id: string; split_role: Inventory['splitRole'];
  split_version_id: string; lineage_id: string; source_version_id: string;
  source_digest_profile: string; source_digest: string; source_length: number;
  source_seal_id: string; source_sealer_ref: string; extract_version_id: string;
  extract_digest_profile: string; extract_digest: string; extract_length: number;
  extract_seal_id: string; extract_sealer_ref: string; inventory_hash: string;
  final_hash: string; authorizer_ref: string; policy_revision: string;
};
type ReconcileInput = {
  db: Db; scope: string; opId: string; expectedInventoryFingerprint: string;
  expectedFinalFingerprint?: string; successorRef: string; receiptId: string;
  resolveSettlement: (input: SettlementInput) => boolean; resolveObservation: Observer;
};
export function beginIntent(input: BeginInput): Result {
  const x = {...input};
  const {db}=x;
  const i=Object.freeze({...x.inventory});
  if(!validInventory(i)
    || typeof x.resolveAuthority!=='function') return {status:'invalid'};
  return write(db, () => {
      const a = authority(x.resolveAuthority,{db,phase:'begin',inventory:i,source:null,extract:null});
    if(op(db,i.scope,i.opId)) throw new Conflict();
    const h=inventoryFingerprintV1(i);
    if(db.prepare<[string,string,string,string,string,string,string,string,string,string,string,string,string,string]>(`INSERT INTO sealed_catalog_ops_v1 (scope,
        op_id,
        kind,
        dataset_id,
        release_id,
        release_version_id,
        split_role,
        split_version_id,
        lineage_id,
        source_version_id,
        extract_version_id,
        successor_ref,
        receipt_id,
        inventory_hash,
        final_hash,
        state,
        revision) VALUES (?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        NULL,
        'staging',
        0)`).run(i.scope,i.opId,i.kind,i.datasetId,i.releaseId,i.releaseVersionId,i.splitRole,i.splitVersionId,i.lineageId,i.sourceVersionId,i.extractVersionId,i.successorRef,i.receiptId,h).changes!==1) throw new Conflict();
    audit(db,i,'begin',h,null,a);
  });
}
export function recordSealedPair(input: SealInput): Result {
  const x = {...input};
  if(!id(x.scope)
    || !id(x.opId)
    || !hash(x.inventoryFingerprint)
    || x.expectedRevision!==0
    || typeof x.resolveAuthority!=='function'
    || typeof x.verifySeals!=='function') return {status:'invalid'};
  const source=Object.freeze({...x.sourceSeal}), extract=Object.freeze({...x.extractSeal});
  return write(x.db, () => {
      const row = op(x.db,x.scope,x.opId);
    if(!row) throw new Conflict();
    const i=Object.freeze(inventoryFromRow(row));
    if(!validInventory(i)) throw new Conflict();
    const a = authority(x.resolveAuthority,{db:x.db,phase:'seal',inventory:i,source,extract});
    if(row.state!=='staging'
      || row.revision!==x.expectedRevision
      || row.inventory_hash!==x.inventoryFingerprint
      || inventoryFingerprintV1(i)!==row.inventory_hash
      || !validSeal(source,'source',i.sourceVersionId)
      || !validSeal(extract,'extract',i.extractVersionId)) throw new Conflict();
    const verified=x.verifySeals({db:x.db,inventory:i,source,extract});
    if(!x.db.inTransaction) throw new Unavailable();
    if(verified!==true) throw new Denied();
    const fh=publicationFingerprintV1(i,source,extract);
    for(const s of [source,extract]) if(x.db.prepare<[string,string,string,string,string,string,number,string,string]>(`INSERT INTO sealed_catalog_pins_v1 (scope,
        op_id,
        role,
        version_id,
        digest_profile,
        digest,
        byte_length,
        seal_id,
        sealer_ref,
        state) VALUES (?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        'held')`).run(i.scope,i.opId,s.role,s.versionId,s.digestProfile,s.digest,s.length,s.sealId,s.sealerRef).changes!==1) throw new Conflict();
    if(x.db.prepare<[string,string,string,string]>(`UPDATE sealed_catalog_ops_v1 SET state='sealed',
        revision=1,
        final_hash=? WHERE scope=? AND op_id=? AND state='staging' AND revision=0 AND inventory_hash=?`).run(fh,i.scope,i.opId,row.inventory_hash).changes!==1) throw new Conflict();
    audit(x.db,i,'seal',row.inventory_hash,fh,a);
  });
}
export function commitExactReference(input: PublishInput): Result {
  const x = {...input};
  if(!id(x.scope)
    || !id(x.opId)
    || !hash(x.inventoryFingerprint)
    || !hash(x.finalFingerprint)
    || x.expectedRevision!==1
    || typeof x.resolveAuthority!=='function') return {status:'invalid'};
  return write(x.db, () => {
      const row = op(x.db,x.scope,x.opId);
    if(!row) throw new Conflict();
    const i=Object.freeze(inventoryFromRow(row));
    if(!validInventory(i)) throw new Conflict();
    const pair=seals(x.db,i,row.state==='published'?'successor':'held');
    const source=Object.freeze(pair[0]), extract=Object.freeze(pair[1]);
    const a = authority(x.resolveAuthority,{db:x.db,phase:'publish',inventory:i,source,extract});
    if(row.state!=='sealed'
      || row.revision!==1
      || row.inventory_hash!==x.inventoryFingerprint
      || inventoryFingerprintV1(i)!==row.inventory_hash
      || row.final_hash!==x.finalFingerprint
      || publicationFingerprintV1(i,source,extract)!==row.final_hash) throw new Conflict();
    const receipt:Receipt={version:'catalog-receipt-v1',inventory:i,source,extract,inventoryFingerprint:row.inventory_hash,finalFingerprint:x.finalFingerprint,authorizerRef:a.authorizerRef,policyRevision:a.policyRevision};
    if(x.db.prepare<[string,string,string,string,string,string,string,string,string,string,string,string,string,string,number,string,string,string,string,string,number,string,string,string,string,string,string]>(`INSERT INTO sealed_catalog_receipts_v1 (scope,
        op_id,
        successor_ref,
        receipt_id,
        kind,
        dataset_id,
        release_id,
        release_version_id,
        split_role,
        split_version_id,
        lineage_id,
        source_version_id,
        source_digest_profile,
        source_digest,
        source_length,
        source_seal_id,
        source_sealer_ref,
        extract_version_id,
        extract_digest_profile,
        extract_digest,
        extract_length,
        extract_seal_id,
        extract_sealer_ref,
        inventory_hash,
        final_hash,
        authorizer_ref,
        policy_revision) VALUES (?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?,
        ?)`).run(i.scope,i.opId,i.successorRef,i.receiptId,i.kind,i.datasetId,i.releaseId,i.releaseVersionId,i.splitRole,i.splitVersionId,i.lineageId,source.versionId,source.digestProfile,source.digest,source.length,source.sealId,source.sealerRef,extract.versionId,extract.digestProfile,extract.digest,extract.length,extract.sealId,extract.sealerRef,receipt.inventoryFingerprint,receipt.finalFingerprint,receipt.authorizerRef,receipt.policyRevision).changes!==1) throw new Conflict();
    if(x.db.prepare<[string,string]>("UPDATE sealed_catalog_pins_v1 SET state='successor' WHERE scope=? AND op_id=? AND state='held'").run(i.scope,i.opId).changes!==2) throw new Conflict();
    if(x.db.prepare<[string,string,string,string]>(`UPDATE sealed_catalog_ops_v1 SET state='published',
        revision=2 WHERE scope=? AND op_id=? AND state='sealed' AND revision=1 AND inventory_hash=? AND final_hash=?`).run(i.scope,i.opId,x.inventoryFingerprint,x.finalFingerprint).changes!==1) throw new Conflict();
    audit(x.db,i,'publish',row.inventory_hash,x.finalFingerprint,a);
  });
}
export function reconcileOperation(input: ReconcileInput): Observation {
  const x = {...input};
  if(!id(x.scope)
    || !id(x.opId)
    || !hash(x.expectedInventoryFingerprint)
    || (x.expectedFinalFingerprint!==undefined&&!hash(x.expectedFinalFingerprint))
    || !id(x.successorRef)
    || !id(x.receiptId)
    || typeof x.resolveSettlement!=='function'
    || typeof x.resolveObservation!=='function') return {status:'denied'};
  if(!ready(x.db)) return {status:'unresolved'};
  try {
    return x.db.transaction((): Observation => {
      const auth=x.resolveObservation({db:x.db,scope:x.scope,opId:x.opId,inventoryFingerprint:x.expectedInventoryFingerprint,finalFingerprint:x.expectedFinalFingerprint,successorRef:x.successorRef,receiptId:x.receiptId});
      if(!x.db.inTransaction) return {status:'unavailable'} as Observation;
      if(auth==='deny') return {status:'denied'} as Observation;
      if(auth!=='allow') return {status:'unavailable'} as Observation;
      const row=op(x.db,x.scope,x.opId);
      if (!row) {
        const references = x.db
          .prepare<[{scope:string;opId:string;successorRef:string;receiptId:string}],{n:number}>(`SELECT (SELECT COUNT(*) FROM sealed_catalog_receipts_v1 WHERE scope=@scope AND (op_id=@opId OR successor_ref=@successorRef OR receipt_id=@receiptId)) + (SELECT COUNT(*) FROM sealed_catalog_ops_v1 WHERE scope=@scope AND (op_id=@opId OR successor_ref=@successorRef OR receipt_id=@receiptId)) AS n`)
          .get({scope:x.scope,opId:x.opId,successorRef:x.successorRef,receiptId:x.receiptId});
        if(!references
          ||  references.n!==0
          ||  x.resolveSettlement({db:x.db,scope:x.scope,opId:x.opId,inventoryFingerprint:x.expectedInventoryFingerprint,successorRef:x.successorRef,receiptId:x.receiptId})!==true
          ||  !x.db.inTransaction) return {status:'unresolved'} as Observation;
        return {status:'absent'} as Observation;
      }
      if(row.successor_ref!==x.successorRef
        || row.receipt_id!==x.receiptId) return {status:'conflict'} as Observation;
      if(row.inventory_hash!==x.expectedInventoryFingerprint) return {status:'conflict'} as Observation;
      if(row.state!=='published'
        || !x.expectedFinalFingerprint) return {status:'unresolved'} as Observation;
      if(row.final_hash!==x.expectedFinalFingerprint) return {status:'conflict'} as Observation;
      const stored=x.db.prepare<[string,string],StoredReceipt>(`SELECT successor_ref,
      receipt_id,
      kind,
      dataset_id,
      release_id,
      release_version_id,
      split_role,
      split_version_id,
      lineage_id,
      source_version_id,
      source_digest_profile,
      source_digest,
      source_length,
      source_seal_id,
      source_sealer_ref,
      extract_version_id,
      extract_digest_profile,
      extract_digest,
      extract_length,
      extract_seal_id,
      extract_sealer_ref,
      inventory_hash,
      final_hash,
      authorizer_ref,
      policy_revision FROM sealed_catalog_receipts_v1 WHERE scope=? AND op_id=?`).get(x.scope,x.opId);
      if(!stored
        ||  row.revision!==2) return {status:'unavailable'} as Observation;
      const i=inventoryFromRow(row);
      const [source,extract]=seals(x.db,i,'successor');
      if(!validInventory(i)
        || i.scope!==x.scope
        || i.opId!==x.opId
        || stored.successor_ref!==i.successorRef
        || stored.receipt_id!==i.receiptId
        || stored.kind!==i.kind
        || stored.dataset_id!==i.datasetId
        || stored.release_id!==i.releaseId
        || stored.release_version_id!==i.releaseVersionId
        || stored.split_role!==i.splitRole
        || stored.split_version_id!==i.splitVersionId
        || stored.lineage_id!==i.lineageId
        || stored.source_version_id!==source.versionId
        || stored.source_digest_profile!==source.digestProfile
        || stored.source_digest!==source.digest
        || stored.source_length!==source.length
        || stored.source_seal_id!==source.sealId
        || stored.source_sealer_ref!==source.sealerRef
        || stored.extract_version_id!==extract.versionId
        || stored.extract_digest_profile!==extract.digestProfile
        || stored.extract_digest!==extract.digest
        || stored.extract_length!==extract.length
        || stored.extract_seal_id!==extract.sealId
        || stored.extract_sealer_ref!==extract.sealerRef
        || inventoryFingerprintV1(i)!==row.inventory_hash
        || publicationFingerprintV1(i,source,extract)!==row.final_hash
        || stored.inventory_hash!==row.inventory_hash
        || stored.final_hash!==row.final_hash
        || !id(stored.authorizer_ref)
        || !id(stored.policy_revision)) return {status:'unavailable'} as Observation;
      const receipt:Receipt={version:'catalog-receipt-v1',inventory:i,source,extract,inventoryFingerprint:stored.inventory_hash,finalFingerprint:stored.final_hash,authorizerRef:stored.authorizer_ref,policyRevision:stored.policy_revision};
      return {status:'confirmed',receipt};
    }).deferred();
  } catch {
    return {status:'unavailable'};
  }
}
