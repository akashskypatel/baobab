/** Provisional pure guards; these shapes do not define JobTransition v1. */
export interface JobAttemptSnapshot {
  jobId: string;
  scope: string;
  attempt: number;
  state: 'running' | 'cancelled' | 'failed' | 'completed';
}

export interface WorkerCompletionReport {
  jobId: string;
  scope: string;
  attempt: number;
}

export interface CheckpointBinding {
  scope: string;
  baseDigest: string;
  parentAdapter: string | null;
  datasetVersion: string;
  method: string;
  configurationDigest: string;
}

/** True only when IDs match the current running attempt; this is not publication eligibility. */
export function matchesCurrentRunningAttempt(current: JobAttemptSnapshot, report: WorkerCompletionReport): boolean {
  return current.state === 'running' && current.jobId === report.jobId &&
    current.scope === report.scope && current.attempt === report.attempt;
}

/** Exact binding equality is required to resume; this does not verify the checkpoint artifact itself. */
export function checkpointMatches(expected: CheckpointBinding, stored: CheckpointBinding): boolean {
  return expected.scope === stored.scope && expected.baseDigest === stored.baseDigest &&
    expected.parentAdapter === stored.parentAdapter && expected.datasetVersion === stored.datasetVersion &&
    expected.method === stored.method && expected.configurationDigest === stored.configurationDigest;
}
