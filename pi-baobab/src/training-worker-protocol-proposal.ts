/** Learning-only protocol proposal. Not a shared or approved worker contract. */
export const TRAINING_WORKER_PROTOCOL = 'baobab-training-worker';
export const TRAINING_WORKER_VERSION = 1;
export const MAX_TRAINING_WORKER_LINE_BYTES = 1_048_576;

export interface WorkerEnvelope {
  protocol: typeof TRAINING_WORKER_PROTOCOL;
  version: typeof TRAINING_WORKER_VERSION;
  sessionId: string;
  jobId: string;
  attempt: number;
  sequence: number;
  kind: 'started' | 'progress' | 'cancel-accepted' | 'completed' | 'failed';
  payload: Record<string, unknown>;
}

export interface WorkerIdentity {
  sessionId: string;
  jobId: string;
  attempt: number;
  nextSequence: number;
}

export type WorkerMessageResult =
  | { status: 'accepted'; kind: WorkerEnvelope['kind'] }
  | { status: 'ignored-stale' }
  | { status: 'protocol-error' };

const validId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && new TextEncoder().encode(value).length <= 128 && value.trim() === value;

export function decodeWorkerLine(frame: Uint8Array): unknown | null {
  if (!(frame instanceof Uint8Array) || frame.length < 2 || frame.length > MAX_TRAINING_WORKER_LINE_BYTES ||
      frame[frame.length - 1] !== 0x0a || frame.subarray(0, -1).includes(0x0a) ||
      frame.subarray(0, -1).includes(0x0d)) return null;
  try {
    const line = new TextDecoder('utf-8', { fatal: true }).decode(frame.subarray(0, frame.length - 1));
    return JSON.parse(line) as unknown;
  } catch {
    return null;
  }
}

/** Validates a decoded JSONL message against launcher-owned attempt identity and strict sequence. */
export function acceptWorkerMessage(input: {
  identity: WorkerIdentity;
  message: unknown;
}): WorkerMessageResult {
  const message = input.message as Partial<WorkerEnvelope> | null;
  if (!message || typeof message !== 'object' || message.protocol !== TRAINING_WORKER_PROTOCOL ||
      message.version !== TRAINING_WORKER_VERSION || !validId(message.sessionId) || !validId(message.jobId) ||
      !Number.isSafeInteger(message.attempt) || Number(message.attempt) <= 0 ||
      !Number.isSafeInteger(message.sequence) || Number(message.sequence) < 0 ||
      !message.payload || typeof message.payload !== 'object' || Array.isArray(message.payload) ||
      typeof message.kind !== 'string' ||
      !['started', 'progress', 'cancel-accepted', 'completed', 'failed'].includes(message.kind)) {
    return { status: 'protocol-error' };
  }
  if (message.sessionId !== input.identity.sessionId || message.jobId !== input.identity.jobId ||
      message.attempt !== input.identity.attempt) return { status: 'ignored-stale' };
  if (message.sequence !== input.identity.nextSequence || message.sequence === Number.MAX_SAFE_INTEGER) {
    return { status: 'protocol-error' };
  }
  input.identity.nextSequence++;
  return { status: 'accepted', kind: message.kind as WorkerEnvelope['kind'] };
}

export function mayReleaseWorkerReservation(evidence: {
  preStartFailure: boolean;
  sessionId: string;
  jobId: string;
  attempt: number;
  expected: WorkerIdentity;
  processTreeStopped: boolean;
}): boolean {
  // `preStartFailure` and `processTreeStopped` must come from the trusted launcher/supervisor, never the worker.
  const exactAttempt = evidence.sessionId === evidence.expected.sessionId && evidence.jobId === evidence.expected.jobId &&
    evidence.attempt === evidence.expected.attempt;
  return exactAttempt && (evidence.preStartFailure || evidence.processTreeStopped);
}
