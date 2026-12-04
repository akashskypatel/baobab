import { create } from 'zustand';
import type { PiCandidateBranch, PiCandidateSet, PiCandidateSetEvent, PiPairingClaim, PiSessionSnapshot, SessionRevision } from '../types/piSession';

export type PiSessionConnection = 'unpaired' | 'connecting' | 'connected' | 'disconnected' | 'expired' | 'revoked';

export function sessionRevisionFromState(state: Pick<PiSessionState, 'capability' | 'pairingId' | 'bridgeId' | 'sessionId' | 'pairEpoch' | 'connection' | 'snapshot'>): SessionRevision | null {
  const { snapshot } = state;
  if (!state.capability || !state.pairingId || !state.bridgeId || !state.sessionId || !state.pairEpoch || !snapshot ||
      snapshot.pairingId !== state.pairingId || snapshot.bridgeId !== state.bridgeId ||
      snapshot.sessionId !== state.sessionId || snapshot.pairEpoch !== state.pairEpoch ||
      (state.connection !== 'connecting' && state.connection !== 'connected' && state.connection !== 'disconnected')) return null;
  return {
    sessionId: state.sessionId,
    pairEpoch: state.pairEpoch,
    visibleEntryId: snapshot.state === 'sync_limited' ? null : snapshot.entries[snapshot.entries.length - 1]?.id ?? null,
    sequence: snapshot.sequence,
    connectionState: state.connection,
  };
}

interface PiSessionState {
  capability: string | null;
  pairingId: string | null;
  bridgeId: string | null;
  sessionId: string | null;
  pairEpoch: string | null;
  candidateSetGeneration: number;
  connection: PiSessionConnection;
  snapshot: PiSessionSnapshot | null;
  candidateSet: PiCandidateSet | null;
  lastReceivedAt: number | null;
  error: string | null;
  setPairing: (claim: PiPairingClaim) => void;
  setSnapshot: (snapshot: PiSessionSnapshot) => void;
  setCandidateEvent: (event: PiCandidateSetEvent) => void;
  focusCandidateBranch: (setId: string, generation: number, branchId: string) => void;
  setCandidateBranchRejected: (setId: string, generation: number, branchId: string, rejected: boolean) => void;
  setConnection: (connection: PiSessionConnection, error?: string | null, pairingId?: string) => void;
  clearPairing: (connection?: 'unpaired' | 'expired' | 'revoked', pairingId?: string) => void;
}

const TERMINAL_BRANCH_STATES = new Set(['completed', 'cancelled', 'error']);
const TERMINAL_SET_STATES = new Set(['completed', 'stopped', 'error']);
const MAX_BRANCH_BYTES = 64 * 1024;
const MAX_SET_BYTES = 128 * 1024;
const MAX_BRANCH_EVENTS = 1024;
const MAX_SET_EVENTS = 2048;

function branchFromEvent(event: PiCandidateSetEvent, previous?: PiCandidateBranch): PiCandidateBranch {
  return {
    branchId: event.branchId,
    branchIndex: event.branchIndex,
    sequence: event.branchSequence,
    state: event.state,
    cancelRequested: event.cancelRequested,
    text: event.outputExpired ? '' : event.replay ? event.text ?? '' :
      event.delta !== undefined ? (previous?.text ?? '') + event.delta : previous?.text ?? '',
    ...(event.errorCode ? { errorCode: event.errorCode } : {}),
  };
}

function eventMatchesSet(event: PiCandidateSetEvent, set: PiCandidateSet): boolean {
  return event.setId === set.setId &&
    event.setGeneration === set.generation &&
    event.pairingId === set.pairingId &&
    event.bridgeId === set.bridgeId &&
    event.sessionId === set.sessionId &&
    event.pairEpoch === set.pairEpoch &&
    event.baseEntryId === set.baseEntryId &&
    event.snapshotSequence === set.snapshotSequence &&
    event.branchCount === set.branchCount &&
    event.modelId === set.modelId &&
    event.requestedTokensPerBranch === set.requestedTokensPerBranch &&
    event.requestedTokensTotal === set.requestedTokensTotal;
}

export const usePiSessionStore = create<PiSessionState>((set) => ({
  capability: null,
  pairingId: null,
  bridgeId: null,
  sessionId: null,
  pairEpoch: null,
  candidateSetGeneration: 0,
  connection: 'unpaired',
  snapshot: null,
  candidateSet: null,
  lastReceivedAt: null,
  error: null,
  setPairing: (claim) => set({
    capability: claim.capability,
    pairingId: claim.pairingId,
    bridgeId: claim.bridgeId,
    sessionId: claim.sessionId,
    pairEpoch: claim.pairEpoch,
    candidateSetGeneration: 0,
    connection: 'connecting',
    snapshot: null,
    candidateSet: null,
    lastReceivedAt: null,
    error: null,
  }),
  setSnapshot: (snapshot) => set((state) => {
    if (snapshot.pairingId !== state.pairingId || snapshot.bridgeId !== state.bridgeId ||
        snapshot.sessionId !== state.sessionId || snapshot.pairEpoch !== state.pairEpoch) return state;
    if (state.snapshot && state.snapshot.pairingId === snapshot.pairingId &&
        state.snapshot.sequence >= snapshot.sequence) return state;
    const candidateSet = state.candidateSet &&
      (state.candidateSet.snapshotSequence !== snapshot.sequence ||
        state.candidateSet.baseEntryId !== snapshot.entries[snapshot.entries.length - 1]?.id)
      ? null
      : state.candidateSet;
    return {
      snapshot,
      candidateSet,
      lastReceivedAt: Date.now(),
      error: snapshot.state === 'sync_limited' ? 'This active branch exceeds the sync limit.' : null,
    };
  }),
  setCandidateEvent: (event) => set((state) => {
    if (event.pairingId !== state.pairingId || event.bridgeId !== state.bridgeId ||
        event.sessionId !== state.sessionId || event.pairEpoch !== state.pairEpoch || !state.snapshot ||
        event.snapshotSequence !== state.snapshot.sequence ||
        event.baseEntryId !== state.snapshot.entries[state.snapshot.entries.length - 1]?.id ||
        event.setGeneration < state.candidateSetGeneration) return state;
    let current = state.candidateSet;
    if (event.setGeneration > state.candidateSetGeneration) {
      if (event.branchIndex !== 0 || (event.state !== 'pending' && !event.replay)) return state;
      current = null;
    } else if (!current || !eventMatchesSet(event, current)) {
      return state;
    }
    if (current && TERMINAL_SET_STATES.has(current.setState) &&
        (event.setState !== current.setState || !event.replay)) return state;
    if (current && eventMatchesSet(event, current) && current.outputExpired && !event.outputExpired) return state;
    const existingAtIndex = current?.branches.find((branch) => branch.branchIndex === event.branchIndex);
    if (existingAtIndex && existingAtIndex.branchId !== event.branchId) return state;
    if (current?.stopRequested && !event.setStopRequested) return state;
    if ((event.setStopRequested || event.cancelRequested || event.outputExpired) && event.delta !== undefined) return state;
    if (event.outputExpired && (!event.replay || event.text !== '')) return state;
    const existing = current?.branches.find((branch) => branch.branchId === event.branchId);
    if (existing && existing.branchIndex !== event.branchIndex) return state;
    if (!existing && event.branchIndex > 0 && !event.replay &&
        (event.state !== 'queued' || event.branchSequence !== 0)) return state;
    if (existing) {
      if (event.branchSequence < existing.sequence) return state;
      if (event.branchSequence === existing.sequence) {
        if (!event.replay || event.state !== existing.state) return state;
      } else {
        if (TERMINAL_BRANCH_STATES.has(existing.state) ||
            (!event.replay && event.branchSequence !== existing.sequence + 1)) return state;
      }
    }
    if (existing?.cancelRequested && !event.cancelRequested && !TERMINAL_BRANCH_STATES.has(event.state)) return state;
    const branch = branchFromEvent(event, existing);
    let branches = [...(current?.branches ?? []).filter((item) => item.branchId !== event.branchId), branch]
      .sort((left, right) => left.branchIndex - right.branchIndex);
    if (event.outputExpired) branches = branches.map((item) => ({ ...item, text: '' }));
    const branchBytes = new TextEncoder().encode(branch.text).byteLength;
    const totalBytes = branches.reduce((total, item) => total + new TextEncoder().encode(item.text).byteLength, 0);
    const totalEvents = branches.reduce((total, item) => total + item.sequence + 1, 0);
    if (branchBytes > MAX_BRANCH_BYTES || totalBytes > MAX_SET_BYTES ||
        event.branchSequence >= MAX_BRANCH_EVENTS || totalEvents > MAX_SET_EVENTS) return state;
    return {
      candidateSetGeneration: Math.max(state.candidateSetGeneration, event.setGeneration),
      candidateSet: {
        pairingId: event.pairingId,
        bridgeId: event.bridgeId,
        sessionId: event.sessionId,
        pairEpoch: event.pairEpoch,
        setId: event.setId,
        generation: event.setGeneration,
        baseEntryId: event.baseEntryId,
        snapshotSequence: event.snapshotSequence,
        branchCount: event.branchCount,
        setState: event.setState,
        stopRequested: event.setStopRequested,
        outputExpired: event.outputExpired || current?.outputExpired === true,
        modelId: event.modelId,
        requestedTokensPerBranch: event.requestedTokensPerBranch,
        requestedTokensTotal: event.requestedTokensTotal,
        branches,
        reviewFocusBranchId: event.outputExpired ? null : current?.reviewFocusBranchId ?? null,
        rejectedBranchIds: event.outputExpired ? [] : current?.rejectedBranchIds ?? [],
        ...(event.errorCode ? { errorCode: event.errorCode } : {}),
      },
    };
  }),
  focusCandidateBranch: (setId, generation, branchId) => set((state) => {
    const candidateSet = state.candidateSet;
    const branch = candidateSet?.branches.find((item) => item.branchId === branchId);
    if (!candidateSet || candidateSet.pairingId !== state.pairingId || candidateSet.bridgeId !== state.bridgeId ||
        candidateSet.sessionId !== state.sessionId || candidateSet.pairEpoch !== state.pairEpoch ||
        candidateSet.setId !== setId || candidateSet.generation !== generation ||
        candidateSet.outputExpired || branch?.state !== 'completed') return state;
    return { candidateSet: { ...candidateSet, reviewFocusBranchId: branchId } };
  }),
  setCandidateBranchRejected: (setId, generation, branchId, rejected) => set((state) => {
    const candidateSet = state.candidateSet;
    const branch = candidateSet?.branches.find((item) => item.branchId === branchId);
    if (!candidateSet || candidateSet.pairingId !== state.pairingId || candidateSet.bridgeId !== state.bridgeId ||
        candidateSet.sessionId !== state.sessionId || candidateSet.pairEpoch !== state.pairEpoch ||
        candidateSet.setId !== setId || candidateSet.generation !== generation ||
        candidateSet.outputExpired || branch?.state !== 'completed') return state;
    const rejectedBranchIds = rejected
      ? Array.from(new Set([...candidateSet.rejectedBranchIds, branchId]))
      : candidateSet.rejectedBranchIds.filter((id) => id !== branchId);
    return { candidateSet: { ...candidateSet, rejectedBranchIds } };
  }),
  setConnection: (connection, error, pairingId) => set((state) => {
    if (pairingId && state.pairingId !== pairingId) return state;
    return { connection, error: error === undefined ? state.error : error,
      ...(connection === 'connected' ? { lastReceivedAt: Date.now() } : {}) };
  }),
  clearPairing: (connection = 'unpaired', pairingId) => set((state) => {
    if (pairingId && state.pairingId !== pairingId) return state;
    return {
      capability: null,
      pairingId: null,
      bridgeId: null,
      sessionId: null,
      pairEpoch: null,
      candidateSetGeneration: 0,
      connection,
      snapshot: null,
      candidateSet: null,
      lastReceivedAt: null,
      error: null,
    };
  }),
}));
