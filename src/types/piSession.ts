export type PiSessionState = 'idle' | 'running' | 'sync_limited';

/**
 * Public revision for an authenticated current pairing after its snapshot is
 * accepted. `connected` requires reconciliation on the current stream. No
 * revision exists before snapshot acceptance or after revoke, expiry, or
 * pairing replacement. See `pi-baobab/functional-tests/session-replay-fixtures.md`
 * for replay and rejection examples.
 */
export interface SessionRevision {
  sessionId: string;
  pairEpoch: string;
  visibleEntryId: string | null;
  sequence: number;
  connectionState: 'connecting' | 'connected' | 'disconnected';
}

export interface PiSessionEntry {
  id: string;
  parentId: string | null;
  role: 'user' | 'assistant';
  text: string;
}

export interface PiSessionSnapshot {
  protocolVersion: 1;
  pairingId: string;
  bridgeId: string;
  sessionId: string;
  pairEpoch: string;
  sequence: number;
  state: PiSessionState;
  entryCount: number;
  entries: PiSessionEntry[];
}

export interface PiPairingClaim {
  capability: string;
  expiresAt: number;
  pairingId: string;
  bridgeId: string;
  sessionId: string;
  pairEpoch: string;
  scope: 'visible-branch-and-turn-text';
}

export type PiCandidateSetState = 'active' | 'stopping' | 'completed' | 'stopped' | 'error';
export type PiCandidateBranchState = 'queued' | 'pending' | 'streaming' | 'completed' | 'cancelled' | 'error';

export type PiCandidateErrorCode =
  | 'endpoint_unavailable'
  | 'model_unavailable'
  | 'context_limit'
  | 'capability_unavailable'
  | 'provider_error'
  | 'output_limit'
  | 'request_timeout'
  | 'branch_timeout'
  | 'set_timeout'
  | 'stale_session'
  | 'user_cancelled';

export interface PiCandidateSetEvent {
  type: 'candidate';
  pairingId: string;
  bridgeId: string;
  sessionId: string;
  pairEpoch: string;
  setId: string;
  setGeneration: number;
  baseEntryId: string;
  snapshotSequence: number;
  branchId: string;
  branchIndex: number;
  branchCount: 1 | 2;
  branchSequence: number;
  setState: PiCandidateSetState;
  state: PiCandidateBranchState;
  setStopRequested: boolean;
  outputExpired: boolean;
  cancelRequested: boolean;
  modelId: string;
  requestedTokensPerBranch: number;
  requestedTokensTotal: number;
  delta?: string;
  text?: string;
  errorCode?: PiCandidateErrorCode;
  setErrorCode?: PiCandidateErrorCode;
  replay?: boolean;
}

export interface PiCandidateBranch {
  branchId: string;
  branchIndex: number;
  sequence: number;
  state: PiCandidateBranchState;
  cancelRequested: boolean;
  text: string;
  errorCode?: PiCandidateErrorCode;
}

export interface PiCandidateSet {
  pairingId: string;
  bridgeId: string;
  sessionId: string;
  pairEpoch: string;
  setId: string;
  generation: number;
  baseEntryId: string;
  snapshotSequence: number;
  branchCount: 1 | 2;
  setState: PiCandidateSetState;
  stopRequested: boolean;
  outputExpired: boolean;
  modelId: string;
  requestedTokensPerBranch: number;
  requestedTokensTotal: number;
  branches: PiCandidateBranch[];
  reviewFocusBranchId: string | null;
  rejectedBranchIds: string[];
  errorCode?: PiCandidateErrorCode;
}

export type PiSessionStreamEvent =
  | { type: 'snapshot'; snapshot: PiSessionSnapshot }
  | { type: 'revoked'; pairingId: string; reason: string }
  | PiCandidateSetEvent;
