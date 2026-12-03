import { createHash } from 'node:crypto';

/** Local integrity check over the exact artifact bytes supplied by the caller. */
export type AdapterIntegrityResult = 'invalid-input' | 'artifact-mismatch' | 'base-mismatch' | 'matches';

const canonicalSha256 = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

export function checkAdapterIntegrity(input: {
  artifactBytes: Uint8Array;
  declaredArtifactDigest: unknown;
  expectedBaseDigest: unknown;
  declaredBaseDigest: unknown;
}): AdapterIntegrityResult {
  if (!(input.artifactBytes instanceof Uint8Array) || !canonicalSha256(input.declaredArtifactDigest) ||
      !canonicalSha256(input.expectedBaseDigest) || !canonicalSha256(input.declaredBaseDigest)) return 'invalid-input';
  const actualDigest = createHash('sha256').update(input.artifactBytes).digest('hex');
  if (actualDigest !== input.declaredArtifactDigest) return 'artifact-mismatch';
  if (input.expectedBaseDigest !== input.declaredBaseDigest) return 'base-mismatch';
  return 'matches';
}
