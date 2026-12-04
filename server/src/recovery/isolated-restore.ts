import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import Database from 'better-sqlite3';

// Synthetic fixture only. The expected descriptor comes from a separate fresh
// database created with this DDL, never from the candidate package database.
export const PROJECT_FILES_DDL = `CREATE TABLE IF NOT EXISTS project_files (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  extracted_text TEXT,
  storage_path TEXT NOT NULL,
  created_at INTEGER NOT NULL
)`;

export function structuralDescriptor(db: Database.Database): string {
  const tables = db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master ORDER BY type,name").all();
  const columns = db.pragma('table_info(project_files)');
  const indexes = db.pragma('index_list(project_files)') as Array<{ name: string }>;
  const indexColumns = indexes.map(({ name }) => ({ name, columns: db.pragma(`index_info(${JSON.stringify(name)})`) }));
  const foreignKeys = db.pragma('foreign_key_list(project_files)');
  return JSON.stringify({ tables, columns, indexes, indexColumns, foreignKeys });
}

export function sha256(bytes: Uint8Array): string {
  return 'sha256:' + createHash('sha256').update(bytes).digest('hex');
}

export function checkedSegment(value: unknown, filename = false): value is string {
  if (typeof value !== 'string') return false;
  const pattern = filename ? /^[a-z0-9][a-z0-9._-]{0,62}$/ : /^[a-z0-9][a-z0-9-]{0,62}$/;
  return pattern.test(value) && !value.includes('..') && !value.endsWith('.')
    && !/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/.test(value);
}

// Only fixture-owned directories are accepted. No symlink component is followed.
export function checkedDirectory(path: string): string {
  const absolute = resolve(path);
  const root = parse(absolute).root;
  let current = root;
  for (const component of absolute.slice(root.length).split(sep).filter(Boolean)) {
    current = join(current, component);
    const stat = lstatSync(current);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('unsafe-directory');
  }
  if (realpathSync(absolute) !== absolute) throw new Error('noncanonical-directory');
  return absolute;
}

export function disjoint(a: string, b: string): boolean {
  const within = (parent: string, child: string) => {
    const path = relative(parent, child);
    return path === '' || (!isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep));
  };
  return !within(a, b) && !within(b, a);
}

export function readRegular(path: string, maximum: number): Buffer {
  const stat = lstatSync(path);
  if (stat.isSymbolicLink() || !stat.isFile() || stat.size > maximum) throw new Error('invalid-file');
  const bytes = readFileSync(path);
  if (bytes.length !== stat.size || bytes.length > maximum) throw new Error('file-changed');
  return bytes;
}

export function exactNames(path: string, expected: string[]): void {
  const actual = readdirSync(path).sort();
  if (JSON.stringify(actual) !== JSON.stringify([...expected].sort())) throw new Error('unexpected-package-entry');
}

export type FixtureLineage = {
  backupId: string; snapshotId: string; restorePointId: string;
  capturedAtMs: number; schemaPinId: string; projectId: string; eligibleFileIds: string[];
};
type Artifact = {
  fileId: string; projectId: string; filename: string; mimeType: string;
  sizeBytes: number; sha256: string; artifactPath: string; createdAtMs: number;
  extractedTextSha256: string | null;
};
type Manifest = {
  format: string; version: number; fixtureBoundary: string;
  database: { path: string; sizeBytes: number; sha256: string };
  restorePoint: { backupId: string; snapshotId: string; restorePointId: string; capturedAtMs: number; schemaPinId: string };
  scope: { projectFilesTable: string; eligibleProjectId: string; eligibleFileIds: string[] };
  integrity: { algorithm: string; artifactDigestScope: string; manifestDigestLocation: string };
  artifacts: Artifact[];
};

function keys(value: unknown, expected: string[]): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && JSON.stringify(Object.keys(value).sort()) === JSON.stringify([...expected].sort());
}
function natural(value: unknown, limit = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= limit;
}
function isDigest(value: unknown): value is string {
  return typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value);
}

// Require an exact parse/stringify byte round-trip, rejecting duplicate keys,
// alternate escaping, BOM, whitespace and noncanonical number forms; object key order is not fixed.
export function parseManifest(bytes: Buffer, trustedDigest: string, expected: FixtureLineage): Manifest {
  if (bytes.length > 65536 || !isDigest(trustedDigest) || sha256(bytes) !== trustedDigest) throw new Error('manifest-digest');
  const text = bytes.toString('utf8');
  const parsed: unknown = JSON.parse(text);
  if (JSON.stringify(parsed) !== text || !Buffer.from(text, 'utf8').equals(bytes)) throw new Error('manifest-canonical');
  if (!keys(parsed, ['format','version','fixtureBoundary','database','restorePoint','scope','integrity','artifacts'])
    || parsed.format !== 'baobab.isolated-restore.manifest' || parsed.version !== 1
    || parsed.fixtureBoundary !== 'one-project-closed-sqlite-blob-v1') throw new Error('manifest-shape');
  const {database, restorePoint, scope, integrity, artifacts} = parsed;
  if (!keys(database,['path','sizeBytes','sha256']) || database.path !== 'db/baobab.db'
    || !natural(database.sizeBytes, 8 * 1024 * 1024) || !isDigest(database.sha256)) throw new Error('database-manifest');
  if (!keys(restorePoint,['backupId','snapshotId','restorePointId','capturedAtMs','schemaPinId'])
    || restorePoint.backupId !== expected.backupId || restorePoint.snapshotId !== expected.snapshotId
    || restorePoint.restorePointId !== expected.restorePointId || restorePoint.capturedAtMs !== expected.capturedAtMs
    || restorePoint.schemaPinId !== expected.schemaPinId) throw new Error('restore-lineage');
  if (!keys(scope,['projectFilesTable','eligibleProjectId','eligibleFileIds'])
    || scope.projectFilesTable !== 'project_files' || scope.eligibleProjectId !== expected.projectId
    || JSON.stringify(scope.eligibleFileIds) !== JSON.stringify(expected.eligibleFileIds)) throw new Error('restore-scope');
  if (!keys(integrity,['algorithm','artifactDigestScope','manifestDigestLocation'])
    || integrity.algorithm !== 'sha256' || integrity.artifactDigestScope !== 'payload-bytes'
    || integrity.manifestDigestLocation !== 'external-trusted-input') throw new Error('manifest-integrity');
  if (!Array.isArray(artifacts) || artifacts.length < 1 || artifacts.length > 8
    || artifacts.length !== expected.eligibleFileIds.length) throw new Error('artifact-count');
  let total = database.sizeBytes;
  for (let index = 0; index < artifacts.length; index++) {
    const a: unknown = artifacts[index];
    if (!keys(a,['fileId','projectId','filename','mimeType','sizeBytes','sha256','artifactPath','createdAtMs','extractedTextSha256'])
      || a.fileId !== expected.eligibleFileIds[index] || a.projectId !== expected.projectId
      || !checkedSegment(a.fileId) || !checkedSegment(a.projectId) || !checkedSegment(a.filename,true)
      || (a.mimeType !== 'text/plain' && a.mimeType !== 'application/octet-stream')
      || !natural(a.sizeBytes, 1024 * 1024) || !natural(a.createdAtMs) || !isDigest(a.sha256)
      || (a.extractedTextSha256 !== null && !isDigest(a.extractedTextSha256))
      || a.artifactPath !== `blobs/${a.projectId}/${a.fileId}/${a.filename}`) throw new Error('artifact-manifest');
    total += a.sizeBytes;
  }
  if (total + bytes.length > 16 * 1024 * 1024 || !checkedSegment(expected.projectId)
    || !expected.eligibleFileIds.every(id => checkedSegment(id))
    || new Set(expected.eligibleFileIds).size !== expected.eligibleFileIds.length
    || [...expected.eligibleFileIds].sort().some((id, i) => id !== expected.eligibleFileIds[i])) throw new Error('manifest-bounds');
  return parsed as unknown as Manifest;
}

type ProjectRow = {
  id: string; project_id: string; filename: string; mime_type: string; size_bytes: number;
  extracted_text: string | null; storage_path: string; created_at: number;
};
export type ValidatedPackage = { manifest: Manifest; dbBytes: Buffer; blobBytes: Buffer[] };

// The caller must own an exclusive, closed fixture package for the whole call.
// The database's storage_path is never read, interpreted or dereferenced.
export function validatePackage(packagePath: string, trustedDigest: string, lineage: FixtureLineage,
  expectedDescriptor: string): ValidatedPackage {
  const root = checkedDirectory(packagePath);
  exactNames(root, ['manifest.json','db','blobs']);
  const manifest = parseManifest(readRegular(join(root,'manifest.json'), 65536), trustedDigest, lineage);
  const dbDir = checkedDirectory(join(root,'db'));
  exactNames(dbDir,['baobab.db']);
  const dbPath = join(dbDir,'baobab.db');
  const dbBytes = readRegular(dbPath, 8 * 1024 * 1024);
  if (dbBytes.length !== manifest.database.sizeBytes || sha256(dbBytes) !== manifest.database.sha256) throw new Error('database-digest');
  const blobRoot = checkedDirectory(join(root,'blobs'));
  exactNames(blobRoot,[lineage.projectId]);
  const projectRoot = checkedDirectory(join(blobRoot,lineage.projectId));
  exactNames(projectRoot,lineage.eligibleFileIds);
  const blobBytes = manifest.artifacts.map(a => {
    const dir = checkedDirectory(join(projectRoot,a.fileId));
    exactNames(dir,[a.filename]);
    const bytes = readRegular(join(dir,a.filename), 1024 * 1024);
    if (bytes.length !== a.sizeBytes || sha256(bytes) !== a.sha256) throw new Error('blob-digest');
    return bytes;
  });
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    if (db.pragma('integrity_check', { simple: true }) !== 'ok'
      || structuralDescriptor(db) !== expectedDescriptor) throw new Error('database-schema');
    const rows = db.prepare<[],ProjectRow>('SELECT id,project_id,filename,mime_type,size_bytes,extracted_text,created_at FROM project_files ORDER BY id').all();
    if (rows.length !== manifest.artifacts.length) throw new Error('row-count');
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], artifact = manifest.artifacts[i];
      if (row.id !== artifact.fileId || row.project_id !== artifact.projectId || row.filename !== artifact.filename
        || row.mime_type !== artifact.mimeType || row.size_bytes !== artifact.sizeBytes || row.created_at !== artifact.createdAtMs
        || (row.extracted_text === null ? null : sha256(Buffer.from(row.extracted_text, 'utf8'))) !== artifact.extractedTextSha256)
        throw new Error('row-mismatch');
    }
  } finally { db.close(); }
  return {manifest, dbBytes, blobBytes};
}

export type RestoreInput = {
  packageRoot: string; restoreRoot: string; trustedManifestSha256: string; sentinelSha256: string;
  lineage: FixtureLineage; expectedDescriptor: string; generationId: string; attemptId: string;
};
export type RestoreResult = {
  status: 'restored' | 'rejected' | 'failed' | 'published-verification-failed';
  postPublishVerification: 'pass' | 'fail' | null; error: string | null;
  backupId?: string; snapshotId?: string; restorePointId?: string; generationId?: string;
  affectedRecords?: number; restoredBlobs?: number; rejected?: null; cleanupError?: string;
};

// Exclusive fixture root is a precondition; no concurrent writer may create the
// target between the existence check and rename. No crash-durability is claimed.
export function restoreSynthetic(input: RestoreInput): RestoreResult {
  let stage: string | undefined;
  let canonicalTarget: string | undefined;
  let published = false;
  try {
    if (!checkedSegment(input.generationId) || !checkedSegment(input.attemptId)
      || !isDigest(input.sentinelSha256)) throw new Error('invalid-input');
    const source = checkedDirectory(input.packageRoot);
    const target = checkedDirectory(input.restoreRoot);
    canonicalTarget = target;
    if (!disjoint(source,target)) throw new Error('overlap');
    exactNames(target,['sentinel.bin']);
    const sentinel = join(target,'sentinel.bin');
    if (sha256(readRegular(sentinel,1024 * 1024)) !== input.sentinelSha256) throw new Error('sentinel');
    const candidate = validatePackage(source,input.trustedManifestSha256,input.lineage,input.expectedDescriptor);
    const finalDir = join(target,input.generationId);
    const proposedStage = join(target,'.stage-' + input.attemptId);
    if (existsSync(finalDir) || existsSync(proposedStage)) throw new Error('target-exists');
    mkdirSync(proposedStage);
    stage = proposedStage;
    const stageDb = join(stage,'baobab.db');
    writeFileSync(stageDb,candidate.dbBytes,{flag:'wx'});
    const stagedInput = readRegular(stageDb,8 * 1024 * 1024);
    if (stagedInput.length !== candidate.manifest.database.sizeBytes
      || sha256(stagedInput) !== candidate.manifest.database.sha256) throw new Error('staged-database');
    const filesDir = join(stage,'files');
    mkdirSync(filesDir);
    const projectDir = join(filesDir,input.lineage.projectId);
    mkdirSync(projectDir);
    const db = new Database(stageDb, { fileMustExist: true });
    try {
      db.transaction(() => {
        const update = db.prepare<[string,string]>('UPDATE project_files SET storage_path=? WHERE id=?');
        candidate.manifest.artifacts.forEach((a,i) => {
          const name = a.fileId + '_' + a.filename;
          const finalPath = join(finalDir,'files',input.lineage.projectId,name);
          if (update.run(finalPath,a.fileId).changes !== 1) throw new Error('rewrite-count');
          writeFileSync(join(projectDir,name),candidate.blobBytes[i],{flag:'wx'});
        });
      }).immediate();
    } finally { db.close(); }
    const verify = (dir: string) => {
      exactNames(dir,['baobab.db','files']);
      exactNames(join(dir,'files'),[input.lineage.projectId]);
      const project = join(dir,'files',input.lineage.projectId);
      exactNames(project,candidate.manifest.artifacts.map(a => a.fileId + '_' + a.filename));
      const verifyDb = new Database(join(dir,'baobab.db'),{readonly:true,fileMustExist:true});
      try {
        if (verifyDb.pragma('integrity_check',{simple:true}) !== 'ok'
          || structuralDescriptor(verifyDb) !== input.expectedDescriptor) throw new Error('staged-schema');
        const paths = verifyDb.prepare<[],ProjectRow>('SELECT id,project_id,filename,mime_type,size_bytes,extracted_text,storage_path,created_at FROM project_files ORDER BY id').all();
        if (paths.length !== candidate.manifest.artifacts.length) throw new Error('staged-rows');
        candidate.manifest.artifacts.forEach((a,i) => {
          const name = a.fileId + '_' + a.filename;
          if (paths[i].id !== a.fileId || paths[i].project_id !== a.projectId || paths[i].filename !== a.filename
            || paths[i].mime_type !== a.mimeType || paths[i].size_bytes !== a.sizeBytes || paths[i].created_at !== a.createdAtMs
            || (paths[i].extracted_text === null ? null : sha256(Buffer.from(paths[i].extracted_text!, 'utf8'))) !== a.extractedTextSha256
            || paths[i].storage_path !== join(finalDir,'files',input.lineage.projectId,name)
            || sha256(readRegular(join(project,name),1024 * 1024)) !== a.sha256) throw new Error('staged-content');
        });
      } finally { verifyDb.close(); }
    };
    verify(stage);
    if (sha256(readRegular(sentinel,1024 * 1024)) !== input.sentinelSha256 || existsSync(finalDir)) throw new Error('prepublish');
    renameSync(stage,finalDir);
    published = true;
    verify(finalDir);
    if (sha256(readRegular(sentinel,1024 * 1024)) !== input.sentinelSha256) throw new Error('sentinel');
    return {status:'restored',postPublishVerification:'pass',error:null,
      backupId:input.lineage.backupId,snapshotId:input.lineage.snapshotId,restorePointId:input.lineage.restorePointId,
      generationId:input.generationId,affectedRecords:candidate.manifest.artifacts.length,
      restoredBlobs:candidate.blobBytes.length,rejected:null};
  } catch (error) {
    if (published) return {status:'published-verification-failed',postPublishVerification:'fail',error:String(error)};
    if (stage && existsSync(stage)) {
      try {
        if (!canonicalTarget) throw new Error('missing-owned-root');
        const quarantine = join(canonicalTarget,'.quarantine');
        if (!existsSync(quarantine)) mkdirSync(quarantine);
        checkedDirectory(quarantine);
        const quarantineTarget = join(quarantine,input.attemptId);
        if (existsSync(quarantineTarget)) throw new Error('quarantine-target-exists');
        renameSync(stage,quarantineTarget);
      } catch (cleanupError) {
        // The original failure and the failed quarantine move are distinct.
        return {status:'failed',postPublishVerification:null,error:String(error),cleanupError:String(cleanupError)};
      }
      return {status:'failed',postPublishVerification:null,error:String(error)};
    }
    return {status:'rejected',postPublishVerification:null,error:String(error)};
  }
}
