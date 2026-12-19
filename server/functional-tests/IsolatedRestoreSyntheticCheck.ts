import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { PROJECT_FILES_DDL, checkedSegment, disjoint, restoreSynthetic, sha256, structuralDescriptor } from '../src/recovery/isolated-restore.js';

// These constants are independent of every candidate package manifest.
export const FIXTURE_LINEAGE = Object.freeze({
  backupId: 'backup-fixture-001',
  snapshotId: 'snap-fixture-001',
  restorePointId: 'rp-fixture-001',
  capturedAtMs: 1760000000000,
  schemaPinId: 'baobab.project-files.pinned-ddl.v1',
  projectId: 'project-fixture-1',
  eligibleFileIds: ['file-fixture-001', 'file-fixture-002'],
});

const root = mkdtempSync(join(tmpdir(), 'isolated-restore-fixture-'));
try {
  const expectedDb = new Database(join(root, 'expected.sqlite'));
  expectedDb.exec(PROJECT_FILES_DDL);
  const expectedDescriptor = structuralDescriptor(expectedDb);
  expectedDb.close();
  assert.ok(expectedDescriptor.length > 0);
  assert.equal(checkedSegment('notes.txt', true), true);
  assert.equal(checkedSegment('../notes.txt', true), false);
  assert.equal(checkedSegment('con.txt', true), false);
  assert.equal(disjoint(join(root, 'package'), join(root, 'restore')), true);
  assert.equal(disjoint(root, join(root, 'restore')), false);
  const packageRoot = join(root,'package'), restoreRoot = join(root,'restore');
  mkdirSync(join(packageRoot,'db'),{recursive:true});
  mkdirSync(join(packageRoot,'blobs',FIXTURE_LINEAGE.projectId),{recursive:true});
  mkdirSync(restoreRoot);
  const sentinel = Buffer.from('prior destination sentinel');
  writeFileSync(join(restoreRoot,'sentinel.bin'),sentinel);
  const dbPath = join(packageRoot,'db','baobab.db');
  const source = new Database(dbPath);
  source.exec(PROJECT_FILES_DDL);
  const insert = source.prepare('INSERT INTO project_files (id,project_id,filename,mime_type,size_bytes,extracted_text,storage_path,created_at) VALUES (?,?,?,?,?,?,?,?)');
  const contents = [Buffer.from('hello'),Buffer.from('world')];
  const artifacts = FIXTURE_LINEAGE.eligibleFileIds.map((fileId,i) => {
    const filename = `file-${i}.txt`;
    const dir = join(packageRoot,'blobs',FIXTURE_LINEAGE.projectId,fileId);
    mkdirSync(dir);
    writeFileSync(join(dir,filename),contents[i]);
    insert.run(fileId,FIXTURE_LINEAGE.projectId,filename,'text/plain',contents[i].length,null,'/untrusted/never-dereference',1760000000000);
    return {fileId,projectId:FIXTURE_LINEAGE.projectId,filename,mimeType:'text/plain',sizeBytes:contents[i].length,
      sha256:sha256(contents[i]),artifactPath:`blobs/${FIXTURE_LINEAGE.projectId}/${fileId}/${filename}`,
      createdAtMs:1760000000000,extractedTextSha256:null};
  });
  source.close();
  const dbBytes=readFileSync(dbPath);
  const manifest={format:'baobab.isolated-restore.manifest',version:1,fixtureBoundary:'one-project-closed-sqlite-blob-v1',
    database:{path:'db/baobab.db',sizeBytes:dbBytes.length,sha256:sha256(dbBytes)},
    restorePoint:{backupId:FIXTURE_LINEAGE.backupId,snapshotId:FIXTURE_LINEAGE.snapshotId,restorePointId:FIXTURE_LINEAGE.restorePointId,
      capturedAtMs:FIXTURE_LINEAGE.capturedAtMs,schemaPinId:FIXTURE_LINEAGE.schemaPinId},
    scope:{projectFilesTable:'project_files',eligibleProjectId:FIXTURE_LINEAGE.projectId,eligibleFileIds:FIXTURE_LINEAGE.eligibleFileIds},
    integrity:{algorithm:'sha256',artifactDigestScope:'payload-bytes',manifestDigestLocation:'external-trusted-input'},artifacts};
  const manifestBytes=Buffer.from(JSON.stringify(manifest));
  writeFileSync(join(packageRoot,'manifest.json'),manifestBytes);
  const input={packageRoot,restoreRoot,trustedManifestSha256:sha256(manifestBytes),sentinelSha256:sha256(sentinel),
    lineage:FIXTURE_LINEAGE,expectedDescriptor,generationId:'generation-1',attemptId:'attempt-1'};
  assert.equal(restoreSynthetic({...input,trustedManifestSha256:sha256(Buffer.from('wrong'))}).status,'rejected');
  assert.equal(restoreSynthetic({...input,generationId:'../bad'}).status,'rejected');
  assert.equal(restoreSynthetic({...input,expectedDescriptor:'wrong'}).status,'rejected');
  const rejectManifest = (value: unknown) => {
    const bytes=Buffer.from(JSON.stringify(value));
    writeFileSync(join(packageRoot,'manifest.json'),bytes);
    assert.equal(restoreSynthetic({...input,trustedManifestSha256:sha256(bytes)}).status,'rejected');
    writeFileSync(join(packageRoot,'manifest.json'),manifestBytes);
    assert.deepEqual(readFileSync(join(restoreRoot,'sentinel.bin')),sentinel);
  };
  rejectManifest({...manifest,database:{...manifest.database,sha256:sha256(Buffer.from('wrong'))}});
  rejectManifest({...manifest,restorePoint:{...manifest.restorePoint,snapshotId:'different'}});
  rejectManifest({...manifest,artifacts:[{...artifacts[0],artifactPath:'../escape'},artifacts[1]]});
  // A valid, trusted manifest must still agree with its independently pinned database rows.
  const mismatchManifest = Buffer.from(JSON.stringify({ ...manifest, artifacts: [
    { ...artifacts[0], createdAtMs: artifacts[0].createdAtMs + 1 }, artifacts[1],
  ] }));
  writeFileSync(join(packageRoot,'manifest.json'),mismatchManifest);
  const mismatchDbBefore = readFileSync(dbPath);
  const mismatchBlobsBefore = artifacts.map(a => readFileSync(join(packageRoot,a.artifactPath)));
  const mismatchSentinelBefore = readFileSync(join(restoreRoot,'sentinel.bin'));
  assert.deepEqual(restoreSynthetic({...input,trustedManifestSha256:sha256(mismatchManifest)}), {
    status:'rejected', postPublishVerification:null, error:'Error: row-mismatch',
  }, 'valid manifest metadata conflicting with DB row is rejected');
  assert.deepEqual(readFileSync(join(packageRoot,'manifest.json')),mismatchManifest, 'mismatched manifest remains byte-exact');
  assert.deepEqual(readFileSync(dbPath),mismatchDbBefore, 'source DB remains byte-exact after row mismatch');
  artifacts.forEach((a,i) => assert.deepEqual(readFileSync(join(packageRoot,a.artifactPath)),mismatchBlobsBefore[i],
    'source blob remains byte-exact after row mismatch'));
  assert.deepEqual(readdirSync(restoreRoot),['sentinel.bin'], 'row mismatch adds no destination entries');
  assert.deepEqual(readFileSync(join(restoreRoot,'sentinel.bin')),mismatchSentinelBefore, 'destination sentinel remains byte-exact');
  writeFileSync(join(packageRoot,'manifest.json'),manifestBytes);
  // A closed artifact directory cannot contain an undeclared extra file.
  const extraBlob = join(packageRoot,'blobs',FIXTURE_LINEAGE.projectId,artifacts[0].fileId,'extra.txt');
  const extraBytes = Buffer.from('unlisted fixture blob');
  writeFileSync(extraBlob,extraBytes,{flag:'wx'});
  const extraManifestBefore = readFileSync(join(packageRoot,'manifest.json'));
  const extraDbBefore = readFileSync(dbPath);
  const declaredBlobsBefore = artifacts.map(a => readFileSync(join(packageRoot,a.artifactPath)));
  const extraSentinelBefore = readFileSync(join(restoreRoot,'sentinel.bin'));
  assert.deepEqual(restoreSynthetic(input), {
    status:'rejected', postPublishVerification:null, error:'Error: unexpected-package-entry',
  }, 'unlisted artifact entry is rejected before staging');
  assert.deepEqual(readFileSync(join(packageRoot,'manifest.json')),extraManifestBefore, 'manifest remains byte-exact');
  assert.deepEqual(readFileSync(dbPath),extraDbBefore, 'source DB remains byte-exact');
  artifacts.forEach((a,i) => assert.deepEqual(readFileSync(join(packageRoot,a.artifactPath)),declaredBlobsBefore[i],
    'declared blob remains byte-exact'));
  assert.deepEqual(readFileSync(extraBlob),extraBytes, 'unlisted fixture file remains byte-exact');
  assert.deepEqual(readdirSync(restoreRoot),['sentinel.bin'], 'no destination entry or stage is created');
  assert.deepEqual(readFileSync(join(restoreRoot,'sentinel.bin')),extraSentinelBefore, 'sentinel remains byte-exact');
  unlinkSync(extraBlob);
  writeFileSync(join(packageRoot,'db','baobab.db-wal'),Buffer.from('sidecar'));
  assert.equal(restoreSynthetic(input).status,'rejected');
  unlinkSync(join(packageRoot,'db','baobab.db-wal'));
  assert.equal(restoreSynthetic({...input,restoreRoot:packageRoot}).status,'rejected');
  assert.deepEqual(readdirSync(restoreRoot),['sentinel.bin']);
  // The candidate is genuinely incompatible, but its manifest and trusted
  // digest match its exact bytes. The expected schema remains independent.
  const incompatible = new Database(dbPath, { fileMustExist: true });
  incompatible.exec('CREATE TABLE unexpected_schema (id TEXT)');
  incompatible.close();
  const incompatibleBytes = readFileSync(dbPath);
  const incompatibleManifest = Buffer.from(JSON.stringify({
    ...manifest,
    database: { ...manifest.database, sizeBytes: incompatibleBytes.length, sha256: sha256(incompatibleBytes) },
  }));
  writeFileSync(join(packageRoot,'manifest.json'),incompatibleManifest);
  assert.deepEqual(restoreSynthetic({...input,trustedManifestSha256:sha256(incompatibleManifest)}), {
    status:'rejected', postPublishVerification:null, error:'Error: database-schema',
  });
  assert.deepEqual(readFileSync(dbPath),incompatibleBytes, 'incompatible source DB remains byte-exact');
  assert.deepEqual(readFileSync(join(packageRoot,'manifest.json')),incompatibleManifest, 'candidate manifest remains byte-exact');
  assert.deepEqual(readdirSync(restoreRoot),['sentinel.bin'], 'no destination entries added');
  assert.deepEqual(readFileSync(join(restoreRoot,'sentinel.bin')),sentinel, 'destination sentinel remains byte-exact');
  writeFileSync(dbPath,dbBytes);
  writeFileSync(join(packageRoot,'manifest.json'),manifestBytes);
  const blob0=join(packageRoot,'blobs',FIXTURE_LINEAGE.projectId,artifacts[0].fileId,artifacts[0].filename);
  unlinkSync(blob0);
  assert.equal(restoreSynthetic(input).status,'rejected');
  writeFileSync(blob0,Buffer.from('wrong'));
  assert.equal(restoreSynthetic(input).status,'rejected');
  writeFileSync(blob0,contents[0]);
  const duplicate=Buffer.from(manifestBytes.toString('utf8').replace('{','{"format":"duplicate",'));
  writeFileSync(join(packageRoot,'manifest.json'),duplicate);
  assert.equal(restoreSynthetic({...input,trustedManifestSha256:sha256(duplicate)}).status,'rejected');
  writeFileSync(join(packageRoot,'manifest.json'),manifestBytes);
  const occupiedGeneration=join(restoreRoot,'generation-1');
  mkdirSync(occupiedGeneration);
  writeFileSync(join(occupiedGeneration,'marker'),Buffer.from('preserve'));
  assert.equal(restoreSynthetic(input).status,'rejected');
  assert.equal(readFileSync(join(occupiedGeneration,'marker'),'utf8'),'preserve');
  rmSync(occupiedGeneration,{recursive:true});
  const occupiedStage=join(restoreRoot,'.stage-attempt-1');
  mkdirSync(occupiedStage);
  writeFileSync(join(occupiedStage,'marker'),Buffer.from('preserve'));
  assert.equal(restoreSynthetic(input).status,'rejected');
  assert.equal(readFileSync(join(occupiedStage,'marker'),'utf8'),'preserve');
  rmSync(occupiedStage,{recursive:true});
  assert.deepEqual(readdirSync(restoreRoot),['sentinel.bin']);
  assert.equal(restoreSynthetic(input).status,'restored');
  assert.equal(sha256(readFileSync(dbPath)),sha256(dbBytes));
  assert.deepEqual(readFileSync(join(restoreRoot,'sentinel.bin')),sentinel);
  const restored = new Database(join(restoreRoot,'generation-1','baobab.db'),{readonly:true});
  const restoredPaths = restored.prepare('SELECT id,storage_path FROM project_files ORDER BY id').all() as Array<{id:string;storage_path:string}>;
  restored.close();
  assert.equal(restoredPaths.length,2);
  for (let i=0;i<artifacts.length;i++) {
    const name=artifacts[i].fileId + '_' + artifacts[i].filename;
    assert.equal(restoredPaths[i].storage_path,join(restoreRoot,'generation-1','files',FIXTURE_LINEAGE.projectId,name));
    assert.deepEqual(readFileSync(restoredPaths[i].storage_path),contents[i]);
  }
  console.log('PASS IsolatedRestoreSyntheticCheck');
} finally {
  rmSync(root, { recursive: true, force: true });
}
