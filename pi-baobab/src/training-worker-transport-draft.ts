import {
  acceptWorkerMessage, decodeWorkerLine, MAX_TRAINING_WORKER_LINE_BYTES,
  type WorkerIdentity,
} from './training-worker-protocol-proposal.ts';

export class JsonLineDecoder {
  private readonly pending = new Uint8Array(MAX_TRAINING_WORKER_LINE_BYTES);
  private pendingLength = 0;
  invalid = false;

  push(chunk: Uint8Array): unknown[] | null {
    if (this.invalid || !(chunk instanceof Uint8Array)) return this.fail();
    const frames: unknown[] = [];
    for (const byte of chunk) {
      if (this.pendingLength >= MAX_TRAINING_WORKER_LINE_BYTES) return this.fail();
      this.pending[this.pendingLength++] = byte;
      if (byte !== 0x0a) continue;
      const frame = this.pending.slice(0, this.pendingLength);
      const parsed = decodeWorkerLine(frame);
      if (parsed === null) return this.fail();
      frames.push(parsed);
      this.pendingLength = 0;
    }
    return frames;
  }

  end(): boolean {
    if (this.invalid || this.pendingLength !== 0) {
      this.fail();
      return false;
    }
    return true;
  }

  private fail(): null {
    this.invalid = true;
    this.pendingLength = 0;
    return null;
  }
}

export type DraftLifecycle = 'new' | 'start-sent' | 'running' | 'cancelling' | 'terminal' | 'invalid';

export class TrainingWorkerDraftSession {
  lifecycle: DraftLifecycle = 'new';
  readonly decoder = new JsonLineDecoder();
  private cancelAcknowledged = false;
  private cancelSent = false;

  constructor(readonly identity: WorkerIdentity) {}

  command(kind: 'start' | 'status' | 'cancel'): boolean {
    if (kind === 'start') {
      if (this.lifecycle !== 'new') return false;
      this.lifecycle = 'start-sent';
      return true;
    }
    if (kind === 'status') return this.lifecycle === 'running' || this.lifecycle === 'cancelling';
    if (kind !== 'cancel') return false;
    if (this.lifecycle === 'cancelling') return false; // idempotent: caller must not resend
    if (this.lifecycle !== 'running') return false; // only cancel after started acknowledgement
    this.cancelSent = true;
    this.lifecycle = 'cancelling';
    return true;
  }

  receive(chunk: Uint8Array): Array<'started' | 'progress' | 'cancel-accepted' | 'completed' | 'failed' | 'ignored-cancelled-result'> | null {
    const messages = this.decoder.push(chunk);
    if (!messages) return this.invalidate();
    const accepted: Array<'started' | 'progress' | 'cancel-accepted' | 'completed' | 'failed' | 'ignored-cancelled-result'> = [];
    for (const message of messages) {
      const result = acceptWorkerMessage({ identity: this.identity, message });
      if (result.status === 'protocol-error') return this.invalidate();
      if (result.status === 'ignored-stale') continue;
      if (result.kind === 'started') {
        if (this.lifecycle !== 'start-sent') return this.invalidate();
        this.lifecycle = 'running';
        accepted.push(result.kind);
      } else if (result.kind === 'cancel-accepted') {
        if (this.lifecycle !== 'cancelling' || !this.cancelSent || this.cancelAcknowledged) return this.invalidate();
        this.cancelAcknowledged = true;
        accepted.push(result.kind);
      } else if (result.kind === 'completed' || result.kind === 'failed') {
        if (this.lifecycle !== 'running' && this.lifecycle !== 'cancelling') return this.invalidate();
        if (this.lifecycle === 'cancelling') {
          accepted.push('ignored-cancelled-result');
          continue;
        }
        this.lifecycle = 'terminal';
        accepted.push(result.kind);
      } else {
        if (this.lifecycle !== 'running' && this.lifecycle !== 'cancelling') return this.invalidate();
        accepted.push(result.kind);
      }
    }
    return accepted;
  }

  end(): boolean {
    const clean = this.decoder.end();
    if (!clean || this.lifecycle !== 'terminal') {
      this.invalidate();
      return false;
    }
    return true;
  }

  private invalidate(): null {
    this.lifecycle = 'invalid';
    this.decoder.invalid = true;
    return null;
  }
}
