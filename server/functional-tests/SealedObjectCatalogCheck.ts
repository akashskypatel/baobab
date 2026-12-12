import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initializeCatalog, beginIntent, recordSealedPair, commitExactReference, reconcileOperation, inventoryFingerprintV1, publicationFingerprintV1, type Inventory, type Seal, type Resolver } from '../src/db/sealed-object-catalog.js';

const dir=mkdtempSync(join(tmpdir(),'sealed-catalog-')); let a:Database.Database|undefined, b:Database.Database|undefined; let assertions=0;
function check(actual:unknown, expected:unknown) { assertions++; assert.deepEqual(actual, expected, 'fixture assertion ' + assertions + ' at ' + (new Error().stack?.split('\n')[2] ?? 'unknown'));  }
try {
 a=new Database(join(dir,'db.sqlite'),{timeout:0}); b=new Database(join(dir,'db.sqlite'),{timeout:0});
 for(const db of [a,b]) { db.pragma('journal_mode = WAL'); db.pragma('synchronous = FULL'); db.pragma('foreign_keys = ON'); }
 initializeCatalog(a);
 initializeCatalog(b);
 b.pragma('foreign_keys = OFF');
 check(reconcileOperation({db:b,scope:'scope-a',opId:'op-1',expectedInventoryFingerprint:'a'.repeat(64),successorRef:'ref-1',receiptId:'receipt-1',resolveSettlement:()=>true,resolveObservation:()=>'allow'}),{status:'unresolved'});
 b.pragma('foreign_keys = ON');
 const allow:Resolver=()=>({status:'allow',authorizerRef:'authority-1',policyRevision:'policy-1'});
 const inventory:Inventory={scope:'scope-a',opId:'op-1',kind:'dataset.publish',datasetId:'dataset',releaseId:'release',releaseVersionId:'rv1',splitRole:'train',splitVersionId:'sv1',lineageId:'lineage',sourceVersionId:'src-v1',extractVersionId:'ext-v1',successorRef:'ref-1',receiptId:'receipt-1'};
 const source:Seal={version:'seal-v1',role:'source',versionId:'src-v1',digestProfile:'sha256-raw-v1',digest:'a'.repeat(64),length:4,sealId:'seal-source',sealerRef:'sealer'};
 const extract:Seal={version:'seal-v1',role:'extract',versionId:'ext-v1',digestProfile:'sha256-raw-v1',digest:'a'.repeat(64),length:4,sealId:'seal-extract',sealerRef:'sealer'};
 const ih=inventoryFingerprintV1(inventory), fh=publicationFingerprintV1(inventory,source,extract);
 const observe={db:b,scope:inventory.scope,opId:inventory.opId,expectedInventoryFingerprint:ih,expectedFinalFingerprint:fh,successorRef:inventory.successorRef,receiptId:inventory.receiptId,resolveSettlement:()=>true,resolveObservation:()=>'allow' as const};
 check(reconcileOperation({...observe,scope:'empty',resolveSettlement:undefined as unknown as typeof observe.resolveSettlement}),{status:'denied'});
 check(reconcileOperation({...observe,scope:'empty',resolveSettlement:()=>false}),{status:'unresolved'});
 check(b.prepare('SELECT COUNT(*) AS n FROM sealed_catalog_ops_v1 WHERE scope=?').get('empty'),{n:0});
 check(b.prepare('SELECT COUNT(*) AS n FROM sealed_catalog_receipts_v1 WHERE scope=?').get('empty'),{n:0});
 let deniedSettlementCalls=0;
 check(reconcileOperation({...observe,scope:'empty',resolveObservation:()=>'deny',resolveSettlement:()=>{deniedSettlementCalls++;return true;}}),{status:'denied'});
 check(deniedSettlementCalls,0);
 check(reconcileOperation({...observe,scope:'empty',resolveSettlement:()=>true}),{status:'absent'});
 check(beginIntent({db:a,inventory:{...inventory,splitRole:'invalid' as 'train'},resolveAuthority:allow}).status,'invalid');
 check(reconcileOperation({...observe,successorRef:'wrong',resolveObservation:request => request.successorRef === inventory.successorRef && request.receiptId === inventory.receiptId ? 'allow' : 'deny'}),{status:'denied'});
 check(reconcileOperation({...observe,receiptId:'wrong',resolveObservation:request => request.successorRef === inventory.successorRef && request.receiptId === inventory.receiptId ? 'allow' : 'deny'}),{status:'denied'});
 check(reconcileOperation({...observe,scope:'empty',resolveSettlement:()=>undefined as unknown as boolean}),{status:'unresolved'});
 check(beginIntent({db:a,inventory,resolveAuthority:allow}).status,'committed');
 // Distinct operation keys cannot reuse a scoped successor or receipt identity.
 const collisionSnapshot = () => ({
   ops: b!.prepare('SELECT * FROM sealed_catalog_ops_v1 ORDER BY scope,op_id').all(),
   pins: b!.prepare('SELECT * FROM sealed_catalog_pins_v1 ORDER BY scope,op_id,role').all(),
   receipts: b!.prepare('SELECT * FROM sealed_catalog_receipts_v1 ORDER BY scope,op_id').all(),
   audit: b!.prepare('SELECT * FROM sealed_catalog_audit_v1 ORDER BY scope,op_id,phase').all(),
 });
 const beforeCollisions = collisionSnapshot();
 const collisions: Inventory[] = [
   { ...inventory, opId: 'op-successor-collision', receiptId: 'receipt-unique' },
   { ...inventory, opId: 'op-receipt-collision', successorRef: 'ref-unique' },
 ];
 for (const candidate of collisions) {
   check(beginIntent({ db: a, inventory: candidate, resolveAuthority: allow }), { status: 'rolled-back' });
   check(collisionSnapshot(), beforeCollisions);
   check(reconcileOperation({ db: b, scope: candidate.scope, opId: candidate.opId,
     expectedInventoryFingerprint: inventoryFingerprintV1(candidate), successorRef: candidate.successorRef,
     receiptId: candidate.receiptId, resolveSettlement: () => true, resolveObservation: () => 'allow' }),
     { status: 'unresolved' });
   check(collisionSnapshot(), beforeCollisions);
 }

 check(beginIntent({db:a,inventory,resolveAuthority:allow}).status,'conflict');
 check(beginIntent({db:a,inventory:{...inventory,successorRef:'ref-changed'},resolveAuthority:allow}).status,'conflict');
 check(beginIntent({db:a,inventory:{...inventory,receiptId:'receipt-changed'},resolveAuthority:allow}).status,'conflict');
 check(reconcileOperation(observe).status,'unresolved');
 const base={db:a,scope:inventory.scope,opId:inventory.opId,inventoryFingerprint:ih,expectedRevision:0 as const,sourceSeal:source,extractSeal:extract,resolveAuthority:allow,verifySeals:()=>true};
 check(recordSealedPair({...base,sourceSeal:{...source,versionId:'src-v2'}}).status,'conflict');
 check(recordSealedPair({...base,sourceSeal:{...source,role:'extract'}}).status,'conflict');
 check(recordSealedPair({...base,sourceSeal:extract,extractSeal:source}).status,'conflict');
 check(recordSealedPair({...base,verifySeals:()=>false}).status,'denied');
 check(recordSealedPair({...base,verifySeals:({inventory: received,source: receivedSource})=>{
   check(Object.isFrozen(received),true);
   check(Object.isFrozen(receivedSource),true);
   return false;
 }}).status,'denied');
 check(recordSealedPair({...base,expectedRevision:1 as 0}).status,'invalid');
 check(recordSealedPair({...base,scope:'wrong'}).status,'conflict');
 check(recordSealedPair(base).status,'committed');
 const commit={db:a,scope:inventory.scope,opId:inventory.opId,inventoryFingerprint:ih,finalFingerprint:fh,expectedRevision:1 as const,resolveAuthority:allow};
 check(commitExactReference({...commit,finalFingerprint:'f'.repeat(64)}).status,'conflict');
 check(commitExactReference({...commit,expectedRevision:0 as 1}).status,'invalid');
 const priorPins=b.prepare('SELECT role,version_id,digest_profile,digest,byte_length,seal_id,sealer_ref,state FROM sealed_catalog_pins_v1 ORDER BY role').all();
 const priorAudit=b.prepare('SELECT scope,op_id,phase,result,inventory_hash,final_hash,authorizer_ref,policy_revision FROM sealed_catalog_audit_v1 ORDER BY phase').all();
 a.exec("CREATE TRIGGER fail_publish BEFORE INSERT ON sealed_catalog_audit_v1 WHEN NEW.phase='publish' BEGIN SELECT RAISE(ABORT,'fixture'); END");
 check(commitExactReference(commit).status,'rolled-back');
 check(b.prepare('SELECT state,revision FROM sealed_catalog_ops_v1 WHERE scope=? AND op_id=?').get(inventory.scope,inventory.opId),{state:'sealed',revision:1});
 check(b.prepare('SELECT state FROM sealed_catalog_pins_v1 WHERE scope=? AND op_id=? ORDER BY role').all(inventory.scope,inventory.opId),[{state:'held'},{state:'held'}]);
 check(b.prepare('SELECT COUNT(*) AS n FROM sealed_catalog_receipts_v1').get(),{n:0});
 check(b.prepare('SELECT COUNT(*) AS n FROM sealed_catalog_audit_v1').get(),{n:2});
 check(b.prepare('SELECT role,version_id,digest_profile,digest,byte_length,seal_id,sealer_ref,state FROM sealed_catalog_pins_v1 ORDER BY role').all(),priorPins);
 check(b.prepare('SELECT scope,op_id,phase,result,inventory_hash,final_hash,authorizer_ref,policy_revision FROM sealed_catalog_audit_v1 ORDER BY phase').all(),priorAudit);
 a.exec('DROP TRIGGER fail_publish');
 b.exec('BEGIN IMMEDIATE'); check(commitExactReference(commit).status,'busy'); b.exec('ROLLBACK');
 check(b.prepare('SELECT COUNT(*) AS n FROM sealed_catalog_receipts_v1').get(),{n:0});
 check(b.prepare('SELECT role,version_id,digest_profile,digest,byte_length,seal_id,sealer_ref,state FROM sealed_catalog_pins_v1 ORDER BY role').all(),priorPins);
 check(b.prepare('SELECT scope,op_id,phase,result,inventory_hash,final_hash,authorizer_ref,policy_revision FROM sealed_catalog_audit_v1 ORDER BY phase').all(),priorAudit);
 // Only this fixture intercepts the real connection COMMIT after forwarding it.
 const real=a; let lost=false;
 const proxy=new Proxy(real,{get(target,key){ if(key==='exec') return (sql:string)=>{ const result=target.exec(sql); if(sql==='COMMIT'&&!lost){lost=true; throw new Error('lost-ack');} return result; }; const value=Reflect.get(target,key,target); return typeof value==='function'?value.bind(target):value; }}) as Database.Database;
 check(commitExactReference({...commit,db:proxy}),{status:'unknown'});
 check(lost,true);
 check(b.prepare('SELECT state,revision FROM sealed_catalog_ops_v1 WHERE scope=? AND op_id=?').get(inventory.scope,inventory.opId),{state:'published',revision:2});
 check(b.prepare('SELECT state FROM sealed_catalog_pins_v1 WHERE scope=? AND op_id=? ORDER BY role').all(inventory.scope,inventory.opId),[{state:'successor'},{state:'successor'}]);
 check(b.prepare('SELECT COUNT(*) AS n FROM sealed_catalog_receipts_v1').get(),{n:1});
 check(b.prepare('SELECT COUNT(*) AS n FROM sealed_catalog_audit_v1 WHERE phase=?').get('publish'),{n:1});
 check(b.prepare('SELECT successor_ref,receipt_id,source_version_id,extract_version_id,inventory_hash,final_hash FROM sealed_catalog_receipts_v1').get(),{successor_ref:inventory.successorRef,receipt_id:inventory.receiptId,source_version_id:source.versionId,extract_version_id:extract.versionId,inventory_hash:ih,final_hash:fh});
 check(commitExactReference(commit).status,'conflict');
 check(b.prepare('SELECT COUNT(*) AS n FROM sealed_catalog_audit_v1').get(),{n:3});
 check(b.prepare('SELECT COUNT(*) AS n FROM sealed_catalog_receipts_v1').get(),{n:1});
 check(reconcileOperation({...observe,resolveObservation:()=>'deny'}),{status:'denied'});
 check(reconcileOperation({...observe,resolveObservation:()=>'unavailable'}),{status:'unavailable'});
 check(reconcileOperation({...observe,expectedFinalFingerprint:undefined}),{status:'unresolved'});
 check(reconcileOperation({...observe,successorRef:'wrong'}),{status:'conflict'});
 check(reconcileOperation({...observe,receiptId:'wrong'}),{status:'conflict'});
 check(reconcileOperation({...observe,expectedFinalFingerprint:'f'.repeat(64)}),{status:'conflict'});
 check(reconcileOperation({...observe,opId:'other-op'}),{status:'unresolved'});
 const currentEligibility:Resolver=()=>({status:'deny'});
 check(commitExactReference({...commit,resolveAuthority:currentEligibility}).status,'denied');
 const result=reconcileOperation(observe); check(result.status,'confirmed'); if(result.status==='confirmed'){check(result.receipt.inventory,inventory);check(result.receipt.source,source);check(result.receipt.extract,extract);check(result.receipt.policyRevision,'policy-1');}
 check(reconcileOperation({...observe,scope:'other',resolveSettlement:()=>false}),{status:'unresolved'});
 check(reconcileOperation({...observe,scope:'other',resolveSettlement:()=>true}),{status:'absent'});
 const other={...inventory,scope:'other'}; check(beginIntent({db:a,inventory:other,resolveAuthority:allow}).status,'committed');
 check(reconcileOperation({...observe,scope:'other'}),{status:'conflict'}); // Different scope has a different inventory fingerprint.
 check(reconcileOperation({...observe,scope:'other',expectedInventoryFingerprint:inventoryFingerprintV1(other),expectedFinalFingerprint:undefined}),{status:'unresolved'}); // Exact other-scope operation is still staging.
 console.log(`PASS SealedObjectCatalogCheck (${assertions} assertions)`);
} finally { a?.close(); b?.close(); rmSync(dir,{recursive:true,force:true}); }
