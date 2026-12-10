import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link2, PlugZap, ShieldAlert, X } from 'lucide-react';
import {
  cancelPiPairingCode,
  cancelPiCandidate,
  claimPiPairingCode,
  PiSessionApiError,
  readPiSessionStream,
  revokePiSession,
  sendPiSessionHeartbeat,
} from '../../api/piSessions';
import { usePiSessionStore } from '../../store/usePiSessionStore';
import type { PiCandidateBranch, PiCandidateSet, PiSessionSnapshot, PiSessionStreamEvent } from '../../types/piSession';

interface PiSessionPanelProps {
  onClose: () => void;
}

function sameVisibleSnapshot(current: PiSessionSnapshot, replay: PiSessionSnapshot): boolean {
  return current.state === replay.state && current.entryCount === replay.entryCount &&
    current.entries.length === replay.entries.length && current.entries.every((entry, index) => {
      const next = replay.entries[index];
      return entry.id === next.id && entry.parentId === next.parentId &&
        entry.role === next.role && entry.text === next.text;
    });
}

type LocalCandidateDraftMode = 'editing' | 'kept';

interface LocalCandidateDraft {
  pairingId: string;
  bridgeId: string;
  sessionId: string;
  pairEpoch: string;
  setId: string;
  generation: number;
  baseEntryId: string;
  snapshotSequence: number;
  branchId: string;
  originalText: string;
  draftText: string;
  mode: LocalCandidateDraftMode;
}

type LocalCandidateDraftNotice = { kind: 'status' | 'alert'; text: string };
type LocalCandidateDraftOpenDecision = 'start' | 'reopen-kept' | 'already-editing' | 'discard-current-first' | 'stale-draft' | 'stale-source' | 'empty-source' | 'oversize-source';
type PiSessionStoreState = ReturnType<typeof usePiSessionStore.getState>;

const MAX_LOCAL_CANDIDATE_DRAFT_BYTES = 64 * 1024;

function localCandidateDraftUtf8Bytes(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function localCandidateDraftMatchesCandidate(
  draft: LocalCandidateDraft,
  set: PiCandidateSet | null,
  branch: PiCandidateBranch | undefined,
): boolean {
  return !!set && !!branch && !set.outputExpired && branch.state === 'completed' &&
    set.pairingId === draft.pairingId && set.bridgeId === draft.bridgeId &&
    set.sessionId === draft.sessionId && set.pairEpoch === draft.pairEpoch &&
    set.setId === draft.setId && set.generation === draft.generation &&
    set.baseEntryId === draft.baseEntryId && set.snapshotSequence === draft.snapshotSequence &&
    branch.branchId === draft.branchId && branch.text === draft.originalText;
}

function localCandidateDraftMatchesStore(draft: LocalCandidateDraft, state: PiSessionStoreState): boolean {
  const set = state.candidateSet;
  const branch = set?.branches.find((item) => item.branchId === draft.branchId);
  const snapshot = state.snapshot;
  return !!snapshot && state.pairingId === draft.pairingId && state.bridgeId === draft.bridgeId &&
    state.sessionId === draft.sessionId && state.pairEpoch === draft.pairEpoch &&
    snapshot.pairingId === draft.pairingId && snapshot.bridgeId === draft.bridgeId &&
    snapshot.sessionId === draft.sessionId && snapshot.pairEpoch === draft.pairEpoch &&
    snapshot.state === 'idle' &&
    snapshot.sequence === draft.snapshotSequence &&
    snapshot.entries[snapshot.entries.length - 1]?.id === draft.baseEntryId &&
    localCandidateDraftMatchesCandidate(draft, set, branch);
}

function localCandidateDraftForStoreTransition(
  draft: LocalCandidateDraft | null,
  state: PiSessionStoreState,
): LocalCandidateDraft | null {
  return draft && localCandidateDraftMatchesStore(draft, state) ? draft : null;
}

function localCandidateDraftSourceIsCurrent(
  set: PiCandidateSet,
  branch: PiCandidateBranch,
  state: PiSessionStoreState,
): boolean {
  const currentSet = state.candidateSet;
  const currentBranch = currentSet?.branches.find((item) => item.branchId === branch.branchId);
  const snapshot = state.snapshot;
  return !!currentSet && !!currentBranch && !!snapshot &&
    currentSet.pairingId === set.pairingId && currentSet.bridgeId === set.bridgeId &&
    currentSet.sessionId === set.sessionId && currentSet.pairEpoch === set.pairEpoch &&
    currentSet.setId === set.setId && currentSet.generation === set.generation &&
    currentSet.baseEntryId === set.baseEntryId && currentSet.snapshotSequence === set.snapshotSequence &&
    !set.outputExpired && !currentSet.outputExpired && branch.state === 'completed' &&
    currentBranch.state === 'completed' && currentBranch.text === branch.text &&
    state.pairingId === set.pairingId && state.bridgeId === set.bridgeId &&
    state.sessionId === set.sessionId && state.pairEpoch === set.pairEpoch &&
    snapshot.pairingId === set.pairingId && snapshot.bridgeId === set.bridgeId &&
    snapshot.sessionId === set.sessionId && snapshot.pairEpoch === set.pairEpoch &&
    snapshot.state === 'idle' &&
    snapshot.sequence === set.snapshotSequence &&
    snapshot.entries[snapshot.entries.length - 1]?.id === set.baseEntryId;
}

function localCandidateDraftOpenDecision(
  existing: LocalCandidateDraft | null,
  set: PiCandidateSet,
  branch: PiCandidateBranch,
  state: PiSessionStoreState,
): LocalCandidateDraftOpenDecision {
  if (!localCandidateDraftSourceIsCurrent(set, branch, state)) return 'stale-source';
  if (branch.text.length === 0) return 'empty-source';
  if (localCandidateDraftUtf8Bytes(branch.text) > MAX_LOCAL_CANDIDATE_DRAFT_BYTES) return 'oversize-source';
  if (!existing) return 'start';
  if (!localCandidateDraftMatchesStore(existing, state)) return 'stale-draft';
  if (localCandidateDraftMatchesCandidate(existing, set, branch)) {
    return existing.mode === 'kept' ? 'reopen-kept' : 'already-editing';
  }
  return 'discard-current-first';
}

function localCandidateDraftTextIssue(draftText: string, originalText: string): 'oversize' | 'blank' | 'unchanged' | null {
  if (localCandidateDraftUtf8Bytes(draftText) > MAX_LOCAL_CANDIDATE_DRAFT_BYTES) return 'oversize';
  if (draftText.trim().length === 0) return 'blank';
  if (draftText === originalText) return 'unchanged';
  return null;
}

function sameLocalCandidateDraftSource(left: LocalCandidateDraft, right: LocalCandidateDraft): boolean {
  return left.pairingId === right.pairingId && left.bridgeId === right.bridgeId &&
    left.sessionId === right.sessionId && left.pairEpoch === right.pairEpoch &&
    left.setId === right.setId && left.generation === right.generation &&
    left.baseEntryId === right.baseEntryId && left.snapshotSequence === right.snapshotSequence &&
    left.branchId === right.branchId && left.originalText === right.originalText;
}

function formatSessionId(value: string | null): string {
  if (!value) return 'Waiting for Pi';
  return value.length > 12 ? `…${value.slice(-8)}` : value;
}

function candidateErrorText(code: string | undefined): string {
  switch (code) {
    case 'endpoint_unavailable': return 'The configured local server is not available.';
    case 'model_unavailable': return 'The selected model is not available from this server.';
    case 'context_limit': return 'The visible branch and output limit exceed the configured server context.';
    case 'capability_unavailable': return 'The server does not support a required candidate check.';
    case 'output_limit': return 'The candidate reached its output limit.';
    case 'request_timeout': return 'The candidate request reached its time limit.';
    case 'branch_timeout': return 'This branch reached its time limit.';
    case 'set_timeout': return 'The candidate set reached its total time limit.';
    case 'stale_session': return 'The Pi session or branch changed. Start a new candidate.';
    case 'user_cancelled': return 'The candidate was cancelled.';
    default: return 'The local model could not complete this candidate.';
  }
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      reject(signal.reason);
    }
    signal.addEventListener('abort', abort, { once: true });
  });
}

export function PiSessionPanel({ onClose }: PiSessionPanelProps) {
  const capability = usePiSessionStore((s) => s.capability);
  const sessionId = usePiSessionStore((s) => s.sessionId);
  const connection = usePiSessionStore((s) => s.connection);
  const snapshot = usePiSessionStore((s) => s.snapshot);
  const candidateSet = usePiSessionStore((s) => s.candidateSet);
  const lastReceivedAt = usePiSessionStore((s) => s.lastReceivedAt);
  const error = usePiSessionStore((s) => s.error);
  const setPairing = usePiSessionStore((s) => s.setPairing);
  const setSnapshot = usePiSessionStore((s) => s.setSnapshot);
  const setConnection = usePiSessionStore((s) => s.setConnection);
  const clearPairing = usePiSessionStore((s) => s.clearPairing);
  const pairingId = usePiSessionStore((s) => s.pairingId);

  const mounted = useRef(false);
  const streamAttempt = useRef(0);
  const claimController = useRef<AbortController | null>(null);
  const revokeOperation = useRef(0);
  const streamController = useRef<AbortController | null>(null);
  const heartbeatController = useRef<AbortController | null>(null);
  const pairingCodeRef = useRef('');
  const [pairingCode, setPairingCodeValue] = useState('');
  const [consent, setConsent] = useState(false);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pairingError, setPairingError] = useState<string | null>(null);
  const [candidateError, setCandidateError] = useState<string | null>(null);
  const [leaseWarning, setLeaseWarning] = useState<{ pairingId: string; capability: string } | null>(null);
  const [localCandidateDraft, setLocalCandidateDraftState] = useState<LocalCandidateDraft | null>(null);
  const [localCandidateDraftNotice, setLocalCandidateDraftNotice] = useState<LocalCandidateDraftNotice | null>(null);
  const [retryNumber, setRetryNumber] = useState(0);
  const localCandidateDraftRef = useRef<LocalCandidateDraft | null>(null);
  const normalizedCode = pairingCode.trim().replace(/[-\s]/g, '').toUpperCase();
  const codeIsValid = /^[0-9A-F]{32}$/.test(normalizedCode);

  const updateLocalCandidateDraft = (draft: LocalCandidateDraft | null) => {
    localCandidateDraftRef.current = draft;
    setLocalCandidateDraftState(draft);
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      revokeOperation.current += 1;
      claimController.current?.abort();
      claimController.current = null;
      streamController.current?.abort();
      heartbeatController.current?.abort();
      localCandidateDraftRef.current = null;
      const current = usePiSessionStore.getState();
      if (current.capability && current.pairingId) {
        current.clearPairing('revoked', current.pairingId);
        void revokePiSession(current.capability).catch(() => undefined);
      }
      const pendingCode = pairingCodeRef.current.trim().replace(/[-\s]/g, '').toUpperCase();
      if (/^[0-9A-F]{32}$/.test(pendingCode)) {
        void cancelPiPairingCode(pendingCode).catch(() => undefined);
      }
      pairingCodeRef.current = '';
    };
  }, []);

  useLayoutEffect(() => {
    const unsubscribe = usePiSessionStore.subscribe((state, previous) => {
      if (state.capability && (state.capability !== previous.capability || state.pairingId !== previous.pairingId)) {
        revokeOperation.current += 1;
        setPairingError((error) => error === 'Baobab could not confirm revocation. The Pi lease will expire if it cannot renew.' ? null : error);
      }
      const draft = localCandidateDraftRef.current;
      if (!draft) return;
      const currentDraft = localCandidateDraftForStoreTransition(draft, state);
      if (currentDraft === draft) return;
      localCandidateDraftRef.current = currentDraft;
      setLocalCandidateDraftState(currentDraft);
      setLocalCandidateDraftNotice({
        kind: 'alert',
        text: 'Draft cleared because its candidate identity or source text changed, the idle snapshot changed, or the output expired. The original remains unchanged.',
      });
    });
    return () => {
      unsubscribe();
      localCandidateDraftRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!capability || !pairingId) return;
    const controller = new AbortController();
    const attempt = ++streamAttempt.current;
    const isCurrentAttempt = () => {
      const current = usePiSessionStore.getState();
      return streamAttempt.current === attempt && !controller.signal.aborted && mounted.current &&
        current.pairingId === pairingId && current.capability === capability;
    };
    streamController.current = controller;
    let stopAfterStream = false;
    let retryDelay = 1_000;

    const run = async () => {
      while (isCurrentAttempt() && !stopAfterStream) {
        let receiving = true;
        let replayAccepted = false;
        let replayAcceptedAt: number | null = null;
        const onEvent = (event: PiSessionStreamEvent) => {
          if (!receiving || !isCurrentAttempt()) return;
          const current = usePiSessionStore.getState();
          if (event.type === 'revoked') {
            if (event.pairingId !== pairingId) return;
            stopAfterStream = true;
            clearPairing('revoked', pairingId);
            return;
          }

          const incoming = event.type === 'snapshot' ? event.snapshot : event;
          if (incoming.pairingId !== pairingId || incoming.bridgeId !== current.bridgeId ||
              incoming.sessionId !== current.sessionId || incoming.pairEpoch !== current.pairEpoch) return;

          if (event.type === 'candidate') {
            if (!replayAccepted) return;
            current.setCandidateEvent(event);
            if (usePiSessionStore.getState().candidateSet !== current.candidateSet) setCandidateError(null);
            return;
          }

          const replay = event.snapshot;
          if (current.snapshot && replay.sequence <= current.snapshot.sequence) {
            if (replay.sequence !== current.snapshot.sequence || !sameVisibleSnapshot(current.snapshot, replay)) return;
          } else {
            setSnapshot(replay);
            if (usePiSessionStore.getState().snapshot !== replay) return;
          }
          if (!isCurrentAttempt()) return;
          replayAccepted = true;
          if (replayAcceptedAt === null) replayAcceptedAt = performance.now();
          setConnection('connected', replay.state === 'sync_limited' ? 'This active branch exceeds the sync limit.' : null, pairingId);
        };

        try {
          await readPiSessionStream(capability, controller.signal, onEvent);
          if (stopAfterStream || !isCurrentAttempt()) return;
          setConnection('disconnected', 'The Pi connection closed. The last snapshot may be stale.', pairingId);
        } catch (caught) {
          if (!isCurrentAttempt()) return;
          if (caught instanceof PiSessionApiError && [401, 403, 410].includes(caught.statusCode ?? 0)) {
            clearPairing('expired', pairingId);
            return;
          }
          setConnection('disconnected', 'Baobab cannot reach the Pi session. The last snapshot may be stale.', pairingId);
        } finally {
          receiving = false;
        }
        if (replayAcceptedAt !== null && performance.now() - replayAcceptedAt >= 30_000) retryDelay = 1_000;
        try {
          await wait(retryDelay, controller.signal);
        } catch {
          return;
        }
        retryDelay = Math.min(retryDelay * 2, 30_000);
      }
    };

    void run();
    return () => {
      if (streamController.current === controller) streamController.current = null;
      if (streamAttempt.current === attempt) streamAttempt.current += 1;
      controller.abort();
    };
  }, [capability, pairingId, retryNumber, setConnection, setSnapshot, clearPairing]);

  useEffect(() => {
    if (!capability || !pairingId) return;
    const controller = new AbortController();
    heartbeatController.current = controller;
    let heartbeatPending = false;
    const isCurrent = () => {
      const current = usePiSessionStore.getState();
      return !controller.signal.aborted && mounted.current && current.pairingId === pairingId && current.capability === capability;
    };
    const heartbeat = async () => {
      if (heartbeatPending || controller.signal.aborted) return;
      heartbeatPending = true;
      try {
        await sendPiSessionHeartbeat(capability, controller.signal);
        if (isCurrent()) setLeaseWarning(null);
      } catch (caught) {
        if (!isCurrent()) return;
        if (caught instanceof PiSessionApiError && [401, 403, 410].includes(caught.statusCode ?? 0)) {
          clearPairing('expired', pairingId);
        } else {
          setLeaseWarning({ pairingId, capability });
        }
      } finally {
        heartbeatPending = false;
      }
    };
    void heartbeat();
    const timer = setInterval(() => void heartbeat(), 30_000);
    return () => {
      clearInterval(timer);
      setLeaseWarning(null);
      if (heartbeatController.current === controller) heartbeatController.current = null;
      controller.abort();
    };
  }, [capability, pairingId, clearPairing]);

  const handlePair = async () => {
    if (!codeIsValid || !consent || pairingBusy) return;
    revokeOperation.current += 1;
    setPairingBusy(true);
    setPairingError(null);
    const controller = new AbortController();
    claimController.current = controller;
    try {
      const result = await claimPiPairingCode(normalizedCode, controller.signal);
      if (controller.signal.aborted || !mounted.current || claimController.current !== controller) {
        void revokePiSession(result.capability).catch(() => undefined);
        void cancelPiPairingCode(normalizedCode).catch(() => undefined);
        return;
      }
      setPairing(result);
      setCandidateError(null);
      setPairingCodeValue('');
      pairingCodeRef.current = '';
      setConsent(false);
    } catch (caught) {
      void cancelPiPairingCode(normalizedCode).catch(() => undefined);
      if (!controller.signal.aborted && mounted.current) {
        setPairingError(caught instanceof Error ? caught.message : 'Pairing failed.');
      }
    } finally {
      if (claimController.current === controller) claimController.current = null;
      if (!controller.signal.aborted && mounted.current) setPairingBusy(false);
    }
  };

  const handleRevoke = () => {
    const current = usePiSessionStore.getState();
    if (!current.capability || !current.pairingId) return;
    const capability = current.capability;
    const operation = ++revokeOperation.current;
    setPairingError(null);
    setCandidateError(null);
    updateLocalCandidateDraft(null);
    setLocalCandidateDraftNotice({ kind: 'status', text: 'Local draft cleared with pairing revocation. Original output was not modified.' });
    streamController.current?.abort();
    heartbeatController.current?.abort();
    clearPairing('revoked', current.pairingId);
    void revokePiSession(capability).catch(() => {
      const latest = usePiSessionStore.getState();
      if (mounted.current && revokeOperation.current === operation && !latest.capability && latest.connection === 'revoked') {
        setPairingError('Baobab could not confirm revocation. The Pi lease will expire if it cannot renew.');
      }
    });
  };

  const handleCancelBranch = async (branchId: string) => {
    const current = usePiSessionStore.getState();
    if (!current.capability || !current.pairingId || !current.pairEpoch || !current.candidateSet) return;
    setCandidateError(null);
    try {
      await cancelPiCandidate(current.capability, current.pairingId, current.candidateSet.setId,
        current.candidateSet.generation, current.pairEpoch, branchId);
    } catch {
      const latest = usePiSessionStore.getState();
      const set = latest.candidateSet;
      const branch = set?.branches.find((item) => item.branchId === branchId);
      if (mounted.current &&
          latest.capability === current.capability && latest.pairingId === current.pairingId &&
          latest.bridgeId === current.bridgeId && latest.sessionId === current.sessionId && latest.pairEpoch === current.pairEpoch &&
          set?.setId === current.candidateSet.setId && set.generation === current.candidateSet.generation &&
          set.snapshotSequence === current.candidateSet.snapshotSequence && set.baseEntryId === current.candidateSet.baseEntryId &&
          !set.stopRequested && !branch?.cancelRequested && branch && ['queued', 'pending', 'streaming'].includes(branch.state)) {
        setCandidateError('Baobab could not send the branch cancel request. The branch remains bounded by its time limit.');
      }
    }
  };

  const handleFocusCandidateBranch = (setId: string, generation: number, branchId: string) => {
    usePiSessionStore.getState().focusCandidateBranch(setId, generation, branchId);
  };

  const handleRejectCandidateBranch = (setId: string, generation: number, branchId: string, rejected: boolean) => {
    usePiSessionStore.getState().setCandidateBranchRejected(setId, generation, branchId, rejected);
  };

  const handleStopCandidateSet = async () => {
    const current = usePiSessionStore.getState();
    if (!current.capability || !current.pairingId || !current.pairEpoch || !current.candidateSet) return;
    setCandidateError(null);
    try {
      await cancelPiCandidate(current.capability, current.pairingId, current.candidateSet.setId,
        current.candidateSet.generation, current.pairEpoch, undefined, true);
    } catch {
      const latest = usePiSessionStore.getState();
      const set = latest.candidateSet;
      if (mounted.current &&
          latest.capability === current.capability && latest.pairingId === current.pairingId &&
          latest.bridgeId === current.bridgeId && latest.sessionId === current.sessionId && latest.pairEpoch === current.pairEpoch &&
          set?.setId === current.candidateSet.setId && set.generation === current.candidateSet.generation &&
          set.snapshotSequence === current.candidateSet.snapshotSequence && set.baseEntryId === current.candidateSet.baseEntryId &&
          !set.stopRequested && ['active', 'stopping'].includes(set.setState)) {
        setCandidateError('Baobab could not send Stop all. The set remains bounded by its total time limit.');
      }
    }
  };

  const handleOpenLocalCandidateDraft = (set: PiCandidateSet, branch: PiCandidateBranch) => {
    const current = usePiSessionStore.getState();
    const existing = localCandidateDraftRef.current;
    const decision = localCandidateDraftOpenDecision(existing, set, branch, current);
    if (decision === 'stale-source') {
      if (existing && !localCandidateDraftMatchesStore(existing, current)) updateLocalCandidateDraft(null);
      setLocalCandidateDraftNotice({
        kind: 'alert',
        text: 'This candidate changed. The old draft was cleared; review the current output before starting another copy.',
      });
      return;
    }
    if (decision === 'empty-source') {
      setLocalCandidateDraftNotice({ kind: 'alert', text: 'There is no candidate text to copy.' });
      return;
    }
    if (decision === 'oversize-source') {
      setLocalCandidateDraftNotice({ kind: 'alert', text: 'Candidate output exceeds 64 KiB UTF-8 and cannot be copied.' });
      return;
    }
    if (decision === 'stale-draft') {
      updateLocalCandidateDraft(null);
      setLocalCandidateDraftNotice({
        kind: 'alert',
        text: 'The previous draft was cleared because its source changed or expired. Choose Edit a copy again to start from the current output.',
      });
      return;
    }
    if (decision === 'discard-current-first') {
      setLocalCandidateDraftNotice({
        kind: 'alert',
        text: 'Discard the current local draft before copying a different branch.',
      });
      return;
    }
    if (decision === 'already-editing') {
      setLocalCandidateDraftNotice({ kind: 'status', text: 'This branch already has an editing copy open.' });
      return;
    }
    if (decision === 'reopen-kept') {
      if (!existing) {
        setLocalCandidateDraftNotice({ kind: 'alert', text: 'The draft state changed. Review the branch and start a new copy.' });
        return;
      }
      updateLocalCandidateDraft({ ...existing, mode: 'editing' });
      setLocalCandidateDraftNotice(null);
      return;
    }

    const currentSet = current.candidateSet;
    const currentBranch = currentSet?.branches.find((item) => item.branchId === branch.branchId);
    if (!currentSet || !currentBranch || !localCandidateDraftSourceIsCurrent(set, branch, current)) {
      setLocalCandidateDraftNotice({
        kind: 'alert',
        text: 'This candidate changed before the copy could start. Review the current output and try again.',
      });
      return;
    }
    updateLocalCandidateDraft({
      pairingId: currentSet.pairingId,
      bridgeId: currentSet.bridgeId,
      sessionId: currentSet.sessionId,
      pairEpoch: currentSet.pairEpoch,
      setId: currentSet.setId,
      generation: currentSet.generation,
      baseEntryId: currentSet.baseEntryId,
      snapshotSequence: currentSet.snapshotSequence,
      branchId: currentBranch.branchId,
      originalText: currentBranch.text,
      draftText: currentBranch.text,
      mode: 'editing',
    });
    setLocalCandidateDraftNotice(null);
  };

  const handleChangeLocalCandidateDraft = (renderedDraft: LocalCandidateDraft, draftText: string) => {
    const current = usePiSessionStore.getState();
    const active = localCandidateDraftRef.current;
    if (!active || !sameLocalCandidateDraftSource(active, renderedDraft) ||
        !localCandidateDraftMatchesStore(active, current)) {
      if (active && sameLocalCandidateDraftSource(active, renderedDraft)) updateLocalCandidateDraft(null);
      setLocalCandidateDraftNotice({
        kind: 'alert',
        text: 'The draft source changed or expired. The original remains unchanged and no text was sent.',
      });
      return;
    }
    if (active.mode !== 'editing') {
      setLocalCandidateDraftNotice({ kind: 'status', text: 'This draft is kept. Choose Edit draft before changing it.' });
      return;
    }
    if (localCandidateDraftUtf8Bytes(draftText) > MAX_LOCAL_CANDIDATE_DRAFT_BYTES) {
      setLocalCandidateDraftNotice({
        kind: 'alert',
        text: 'Draft exceeds 64 KiB UTF-8. That change was rejected; the last accepted draft and original are unchanged.',
      });
      return;
    }
    updateLocalCandidateDraft({ ...active, draftText, mode: 'editing' });
    setLocalCandidateDraftNotice(null);
  };

  const handleKeepLocalCandidateDraft = (renderedDraft: LocalCandidateDraft) => {
    const current = usePiSessionStore.getState();
    const active = localCandidateDraftRef.current;
    if (!active || !sameLocalCandidateDraftSource(active, renderedDraft) ||
        !localCandidateDraftMatchesStore(active, current)) {
      if (active && sameLocalCandidateDraftSource(active, renderedDraft)) updateLocalCandidateDraft(null);
      setLocalCandidateDraftNotice({
        kind: 'alert',
        text: 'The draft source changed or expired. The original remains unchanged and the draft was cleared.',
      });
      return;
    }
    if (active.mode !== 'editing') {
      setLocalCandidateDraftNotice({ kind: 'status', text: 'This draft is already kept in this panel.' });
      return;
    }
    const issue = localCandidateDraftTextIssue(active.draftText, active.originalText);
    if (issue === 'oversize') {
      setLocalCandidateDraftNotice({ kind: 'alert', text: 'Draft exceeds 64 KiB UTF-8; reduce it before keeping.' });
      return;
    }
    if (issue === 'blank') {
      setLocalCandidateDraftNotice({
        kind: 'alert',
        text: 'A blank draft cannot be kept. Add non-whitespace text or discard it; no text is trimmed or normalized.',
      });
      return;
    }
    if (issue === 'unchanged') {
      setLocalCandidateDraftNotice({ kind: 'status', text: 'No changes to keep. The original remains unchanged.' });
      return;
    }
    updateLocalCandidateDraft({ ...active, mode: 'kept' });
    setLocalCandidateDraftNotice({
      kind: 'status',
      text: 'Kept in this panel only. No model request, API write, or Pi session update occurred.',
    });
  };

  const handleDiscardLocalCandidateDraft = (renderedDraft: LocalCandidateDraft) => {
    const active = localCandidateDraftRef.current;
    if (!active || !sameLocalCandidateDraftSource(active, renderedDraft)) return;
    if (!localCandidateDraftMatchesStore(active, usePiSessionStore.getState())) {
      updateLocalCandidateDraft(null);
      setLocalCandidateDraftNotice({
        kind: 'alert',
        text: 'The candidate source changed or expired. The draft was cleared and the original remains unchanged.',
      });
      return;
    }
    updateLocalCandidateDraft(null);
    setLocalCandidateDraftNotice({ kind: 'status', text: 'Draft discarded. The original candidate output remains unchanged.' });
  };

  const renderCandidateBranch = (set: PiCandidateSet, branch: PiCandidateBranch) => {
    const current = usePiSessionStore.getState();
    const draftMatchesBranch = localCandidateDraft &&
      localCandidateDraftMatchesCandidate(localCandidateDraft, set, branch) &&
      localCandidateDraftMatchesStore(localCandidateDraft, current)
      ? localCandidateDraft
      : null;
    const hasDraftForAnotherBranch = !!localCandidateDraft && !draftMatchesBranch &&
      localCandidateDraftMatchesStore(localCandidateDraft, current);
    const draftTextIssue = draftMatchesBranch?.mode === 'editing'
      ? localCandidateDraftTextIssue(draftMatchesBranch.draftText, draftMatchesBranch.originalText)
      : null;
    const draftTextIssueMessage = draftTextIssue === 'oversize'
      ? 'Draft exceeds the 64 KiB UTF-8 limit.'
      : draftTextIssue === 'blank'
        ? 'A blank draft cannot be kept. Add non-whitespace text or discard it.'
        : draftTextIssue === 'unchanged'
          ? 'No changes to keep. The original remains unchanged.'
          : null;
    const draftBytes = draftMatchesBranch?.mode === 'editing'
      ? localCandidateDraftUtf8Bytes(draftMatchesBranch.draftText)
      : 0;
    const draftId = `pi-candidate-draft-${set.generation}-${branch.branchIndex}`;
    return (
      <article key={branch.branchId} className="rounded-md border border-[var(--color-border)] bg-[var(--color-card)] p-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold text-[var(--color-text-secondary)]">Branch {branch.branchIndex + 1}</span>
          <span className="text-[10px] text-[var(--color-text-muted)]">
            {branch.cancelRequested ? 'Cancelling' : branch.state}
          </span>
        </div>
        {branch.text && <div className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-[var(--color-bg-secondary)] p-2 text-xs leading-relaxed text-[var(--color-text)]">{branch.text}</div>}
        {branch.state === 'queued' && <p className="mt-2 text-[10px] text-[var(--color-text-muted)]">Waiting for the active branch to stop or finish.</p>}
        {branch.state === 'pending' && <p className="mt-2 text-[10px] text-[var(--color-text-muted)]">Checking the configured local model and context limit.</p>}
        {branch.state === 'streaming' && <p className="mt-2 text-[10px] text-[var(--color-text-muted)]">Candidate text is streaming.</p>}
        {branch.state === 'completed' && <p className="mt-2 text-[10px] text-[var(--color-text-muted)]">{set.outputExpired ? 'Branch complete.' : 'Branch complete. Review the model output before use.'}</p>}
        {branch.state === 'cancelled' && <p className="mt-2 text-[10px] text-[var(--color-text-muted)]">{branch.errorCode === 'set_timeout' ? 'The set deadline expired; this branch did not start or continue.' : !set.outputExpired && branch.text ? 'Branch stopped. Partial text remains in memory until the set is cleared.' : 'Branch stopped.'}</p>}
        {branch.state === 'error' && <p role="alert" className="mt-2 text-[10px] text-[var(--color-warning)]">{candidateErrorText(branch.errorCode)}</p>}
        {branch.state === 'completed' && !set.outputExpired && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-[10px] text-[var(--color-text-muted)]">
              {set.reviewFocusBranchId === branch.branchId ? 'Focused for review' : 'Not focused'}
              {set.rejectedBranchIds.includes(branch.branchId) ? ' · Rejected' : ''}
            </span>
            <button type="button" onClick={() => handleFocusCandidateBranch(set.setId, set.generation, branch.branchId)}
              aria-label={`${set.reviewFocusBranchId === branch.branchId ? 'Focused' : 'Focus'} Branch ${branch.branchIndex + 1} for review`}
              aria-pressed={set.reviewFocusBranchId === branch.branchId}
              className="rounded-md border border-[var(--color-border)] px-2 py-1 text-[10px] font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-secondary)]">
              {set.reviewFocusBranchId === branch.branchId ? 'Focused' : 'Focus for review'}
            </button>
            <button type="button" onClick={() => handleRejectCandidateBranch(set.setId, set.generation, branch.branchId, !set.rejectedBranchIds.includes(branch.branchId))}
              aria-label={`${set.rejectedBranchIds.includes(branch.branchId) ? 'Undo rejection for' : 'Reject'} Branch ${branch.branchIndex + 1}`}
              aria-pressed={set.rejectedBranchIds.includes(branch.branchId)}
              className="rounded-md border border-[var(--color-border)] px-2 py-1 text-[10px] font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-secondary)]">
              {set.rejectedBranchIds.includes(branch.branchId) ? 'Undo rejection' : 'Reject'}
            </button>
            <p className="w-full text-[10px] text-[var(--color-text-muted)]">Review focus and rejection do not change generation status, output text, or the Pi session.</p>
            {draftMatchesBranch ? (
              <div className="w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-2" aria-label={`Local draft for Branch ${branch.branchIndex + 1}`}>
                <div className="text-[10px] font-semibold text-[var(--color-text-secondary)]">Local draft copy</div>
                <p className="mt-1 text-[10px] text-[var(--color-text-muted)]">The original output above is read only. This copy stays in this panel and is not sent to a model or Pi. It clears if the source changes, output expires, pairing is revoked, or this panel closes.</p>
                {draftMatchesBranch.mode === 'editing' ? (
                  <>
                    <label htmlFor={draftId} className="mt-2 block text-[10px] font-semibold text-[var(--color-text-secondary)]">Draft copy for Branch {branch.branchIndex + 1}</label>
                    <textarea id={draftId} aria-describedby={draftTextIssue ? `${draftId}-limit ${draftId}-issue` : `${draftId}-limit`} value={draftMatchesBranch.draftText}
                      onChange={(event) => handleChangeLocalCandidateDraft(draftMatchesBranch, event.currentTarget.value)}
                      className="mt-1 min-h-28 w-full resize-y rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-2 py-1.5 text-xs leading-relaxed text-[var(--color-text)] outline-none focus:ring-2 focus:ring-[var(--color-accent)]" />
                    <p id={`${draftId}-limit`} className="mt-1 text-[10px] text-[var(--color-text-muted)]">{draftBytes} / 65,536 UTF-8 bytes. Empty or unchanged text cannot be kept; text is not trimmed or normalized.</p>
                    {draftTextIssueMessage && <p id={`${draftId}-issue`} role="status" aria-live="polite" className="mt-1 text-[10px] text-[var(--color-text-secondary)]">{draftTextIssueMessage}</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => handleKeepLocalCandidateDraft(draftMatchesBranch)} disabled={draftTextIssue !== null}
                        className="rounded-md border border-[var(--color-border)] px-2 py-1 text-[10px] font-semibold text-[var(--color-text-secondary)] disabled:cursor-not-allowed disabled:opacity-50">Keep in panel</button>
                      <button type="button" onClick={() => handleDiscardLocalCandidateDraft(draftMatchesBranch)}
                        className="rounded-md border border-[var(--color-border)] px-2 py-1 text-[10px] font-semibold text-[var(--color-text-secondary)]">Discard draft</button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="mt-2 max-h-32 overflow-y-auto whitespace-pre-wrap break-words rounded-md bg-[var(--color-card)] p-2 text-xs leading-relaxed text-[var(--color-text)]" aria-label={`Kept local draft for Branch ${branch.branchIndex + 1}`}>{draftMatchesBranch.draftText}</div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => handleOpenLocalCandidateDraft(set, branch)}
                        className="rounded-md border border-[var(--color-border)] px-2 py-1 text-[10px] font-semibold text-[var(--color-text-secondary)]">Edit draft</button>
                      <button type="button" onClick={() => handleDiscardLocalCandidateDraft(draftMatchesBranch)}
                        className="rounded-md border border-[var(--color-border)] px-2 py-1 text-[10px] font-semibold text-[var(--color-text-secondary)]">Discard draft</button>
                    </div>
                    <p role="status" className="mt-1 text-[10px] text-[var(--color-text-muted)]">Kept in this panel only; it clears on source change or expiry, pairing revoke, or panel close. No model request, API write, or Pi session update occurred.</p>
                  </>
                )}
              </div>
            ) : (
              <div className="w-full">
                <button type="button" disabled={hasDraftForAnotherBranch} onClick={() => handleOpenLocalCandidateDraft(set, branch)}
                  aria-label={hasDraftForAnotherBranch ? `Discard the current draft before editing Branch ${branch.branchIndex + 1}` : `Edit a copy of Branch ${branch.branchIndex + 1}`}
                  className="rounded-md border border-[var(--color-border)] px-2 py-1 text-[10px] font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-secondary)] disabled:cursor-not-allowed disabled:opacity-50">
                  {hasDraftForAnotherBranch ? 'Discard current draft first' : 'Edit a copy'}
                </button>
                {hasDraftForAnotherBranch && <p className="mt-1 text-[10px] text-[var(--color-text-muted)]">One draft slot is available. Discard its copy before editing another branch.</p>}
              </div>
            )}
          </div>
        )}
        {!set.stopRequested && !branch.cancelRequested && ['queued', 'pending', 'streaming'].includes(branch.state) && (
          <button type="button" onClick={() => void handleCancelBranch(branch.branchId)}
            className="mt-2 rounded-md border border-[var(--color-border)] px-2 py-1 text-[10px] font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-secondary)]">
            Cancel branch {branch.branchIndex + 1}
          </button>
        )}
      </article>
    );
  };

  const handleClose = () => {
    claimController.current?.abort();
    claimController.current = null;
    if (codeIsValid) void cancelPiPairingCode(normalizedCode).catch(() => undefined);
    pairingCodeRef.current = '';
    localCandidateDraftRef.current = null;
    setLocalCandidateDraftState(null);
    setLocalCandidateDraftNotice(null);
    streamController.current?.abort();
    heartbeatController.current?.abort();
    const current = usePiSessionStore.getState();
    if (current.capability && current.pairingId) {
      clearPairing('revoked', current.pairingId);
      void revokePiSession(current.capability).catch(() => undefined);
    }
    onClose();
  };

  const statusLabel = connection === 'connected'
    ? 'Connected · read only'
    : connection === 'connecting'
      ? 'Connecting'
      : connection === 'disconnected'
        ? 'Disconnected'
        : connection === 'expired' || connection === 'revoked'
          ? 'Pairing ended'
          : 'Not paired';

  return (
    <aside className="h-full w-[340px] shrink-0 border-l border-[var(--color-border-soft)] bg-[var(--color-bg)] flex flex-col">
      <div className="flex items-center justify-between border-b border-[var(--color-border-soft)] px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text)]">
          <Link2 size={14} /> Pi session
        </div>
        <button
          type="button"
          onClick={handleClose}
          className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--color-text-muted)] hover:bg-[var(--color-bg-secondary)]"
          aria-label="Close Pi session panel"
        >
          <X size={14} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        <div className="mb-4 flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${connection === 'connected' ? 'bg-[var(--color-reply-target)]' : connection === 'disconnected' ? 'bg-[var(--color-warning)]' : 'bg-[var(--color-text-muted)]'}`} />
          <span className="text-xs font-semibold text-[var(--color-text-secondary)]">{statusLabel}</span>
          {connection === 'connected' && <span className="ml-auto rounded-full bg-[var(--color-bg-secondary)] px-2 py-1 text-[10px] text-[var(--color-text-muted)]">Local · read only</span>}
        </div>

        {!capability ? (
          <>
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3">
              <div className="text-[10px] font-bold uppercase tracking-wide text-[var(--color-text-muted)]">Pair this Pi session</div>
              <p className="mt-2 text-xs leading-relaxed text-[var(--color-text-secondary)]">
                In Pi, run <code>/baobab pair</code>. Enter the one-time code shown in the Pi TUI. The code authorizes only that Pi session.
              </p>
              <label htmlFor="pi-pairing-code" className="mt-3 block text-[10px] font-semibold text-[var(--color-text-secondary)]">One-time pairing code</label>
              <input
                id="pi-pairing-code"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={pairingCode}
                onChange={(event) => {
                  setPairingCodeValue(event.target.value);
                  pairingCodeRef.current = event.target.value;
                }}
                placeholder="32 hexadecimal characters"
                className="mt-1 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-2.5 py-2 font-mono text-xs text-[var(--color-text)] outline-none focus:ring-2 focus:ring-[var(--color-accent)]"
              />
              <p className="mt-1 text-[10px] text-[var(--color-text-muted)]">The code expires after five minutes and works once. It is not saved in browser storage.</p>
            </div>

            <div className="mt-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-3">
              <div className="flex items-center gap-2 text-[10px] font-semibold text-[var(--color-text)]"><ShieldAlert size={13} /> Sharing scope</div>
              <p className="mt-2 text-[11px] leading-relaxed text-[var(--color-text-secondary)]">
                After approval, Baobab receives visible user and assistant text from the active branch and later turns. System messages, tool calls/results, and non-text attachments are excluded. Paths and secrets in text may still be shared.
              </p>
              <p className="mt-2 text-[11px] leading-relaxed text-[var(--color-warning)]">Visible text can contain secrets or private data. Review this scope before you approve.</p>
            </div>

            <label className="mt-3 flex items-start gap-2 text-[11px] leading-relaxed text-[var(--color-text-secondary)]">
              <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-0.5 accent-[var(--color-accent)]" />
              <span>I approve sending visible text from this Pi session to local Baobab.</span>
            </label>

            {pairingError && <div role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800">{pairingError}</div>}
            {connection === 'expired' && <div className="mt-3 rounded-md bg-[var(--color-warning-bg)] px-3 py-2 text-xs text-[var(--color-warning)]">The previous pairing ended. Enter a new code from Pi.</div>}
            {connection === 'revoked' && <div className="mt-3 rounded-md bg-[var(--color-bg-secondary)] px-3 py-2 text-xs text-[var(--color-text-secondary)]">The pairing was revoked and the cached snapshot was cleared.</div>}

            <button
              type="button"
              onClick={handlePair}
              disabled={!codeIsValid || !consent || pairingBusy}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--color-accent)] px-3 py-2.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45 hover:bg-[var(--color-accent-hover)]"
            >
              <PlugZap size={14} /> {pairingBusy ? 'Pairing…' : 'Approve and connect'}
            </button>
          </>
        ) : (
          <>
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] p-3">
              <div className="text-[10px] font-bold uppercase tracking-wide text-[var(--color-text-muted)]">Paired session</div>
              <div className="mt-2 font-mono text-xs text-[var(--color-text)]">{formatSessionId(sessionId)}</div>
              <div className="mt-1 text-[10px] text-[var(--color-text-muted)]">Capability remains in memory only.</div>
            </div>

            {connection === 'disconnected' && (
              <div className="mt-3 rounded-lg border border-[var(--color-warning)] bg-[var(--color-warning-bg)] p-3 text-[11px] leading-relaxed text-[var(--color-text-secondary)]">
                <div>The view is stale. Baobab is retrying the local session stream. Revoke the pairing to clear this snapshot.</div>
                <button type="button" onClick={() => setRetryNumber((value) => value + 1)} className="mt-2 rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-2 py-1 text-[10px] font-semibold text-[var(--color-text-secondary)]">Reconnect now</button>
              </div>
            )}

            {leaseWarning?.pairingId === pairingId && leaseWarning.capability === capability && <div role="status" className="mt-3 rounded-md bg-[var(--color-warning-bg)] px-3 py-2 text-xs text-[var(--color-warning)]">The browser lease could not renew. The pairing may expire if renewal keeps failing.</div>}
            {error && <div role="status" className="mt-3 rounded-md bg-[var(--color-warning-bg)] px-3 py-2 text-xs text-[var(--color-warning)]">{error}</div>}

            <section className="mt-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-3" aria-label="Pi candidate set">
              <div className="flex items-center justify-between gap-2">
                <div className="text-[10px] font-bold uppercase tracking-wide text-[var(--color-text-muted)]">Candidate set</div>
                {candidateSet && <span className="text-[10px] text-[var(--color-text-muted)]">{candidateSet.setState}</span>}
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-[var(--color-text-secondary)]">
                In Pi, run <code>/baobab candidate &lt;local-server-url&gt; &lt;model-id&gt; &lt;output-tokens&gt; [--branches 1|2]</code>. Branches use one captured visible snapshot and run sequentially. The token value is a requested limit per branch; the set is capped at 256 requested tokens total. Pi <code>/baobab cancel</code> stops the whole set. Cancel branch below affects only that branch.
              </p>
              <p className="mt-2 text-[10px] leading-relaxed text-[var(--color-text-muted)]">
                Limits: 120 seconds and 64 KiB of text per branch; 240 seconds and 128 KiB across the set.
              </p>
              <p className="mt-2 text-[10px] leading-relaxed text-[var(--color-text-muted)]">
                Candidate text is model output, not hidden reasoning. Structural filtering omits system and tool metadata but cannot remove secrets from visible text. Output stays temporary, is not written to Pi, and cannot run tools. This visible-text slice does not preserve full Pi context.
              </p>
              {candidateSet && (
                <>
                  {candidateSet.outputExpired && <p role="status" className="mt-2 text-[10px] text-[var(--color-text-muted)]">Candidate text expired. Branch status remains until the pairing closes or a new set starts.</p>}
                  <div className="mt-3 flex items-center justify-between gap-2 text-[10px] text-[var(--color-text-muted)]">
                    <span>Base entry {candidateSet.baseEntryId.slice(-8)}</span>
                    <span className="font-mono">{candidateSet.modelId}</span>
                  </div>
                  <p className="mt-1 text-[10px] text-[var(--color-text-muted)]">
                    Requested output limit: {candidateSet.requestedTokensTotal} tokens total across {candidateSet.branchCount} branch{candidateSet.branchCount === 1 ? '' : 'es'}.
                  </p>
                  <div className="mt-3 space-y-2">
                    {candidateSet.branches.map((branch) => renderCandidateBranch(candidateSet, branch))}
                  </div>
                  {candidateSet.setState === 'stopping' && <p className="mt-2 text-[10px] text-[var(--color-text-secondary)]">Stopping the active request. Queued branches will not start.</p>}
                  {candidateSet.setState === 'error' && candidateSet.errorCode && <p role="alert" className="mt-2 text-[10px] text-[var(--color-warning)]">{candidateErrorText(candidateSet.errorCode)}</p>}
                  {!candidateSet.stopRequested && ['active', 'stopping'].includes(candidateSet.setState) && (
                    <button type="button" onClick={() => void handleStopCandidateSet()} className="mt-3 w-full rounded-md border border-[var(--color-warning)] px-2 py-1.5 text-[10px] font-semibold text-[var(--color-warning)] hover:bg-[var(--color-warning-bg)]">Stop all candidates</button>
                  )}
                </>
              )}
              {candidateError && <p role="alert" className="mt-2 text-[10px] text-[var(--color-warning)]">{candidateError}</p>}
              {localCandidateDraftNotice && <p role={localCandidateDraftNotice.kind} aria-live={localCandidateDraftNotice.kind === 'alert' ? 'assertive' : 'polite'} className="mt-2 text-[10px] text-[var(--color-text-secondary)]">{localCandidateDraftNotice.text}</p>}
            </section>

            {!snapshot ? (
              <div className="mt-4 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-3 text-xs text-[var(--color-text-secondary)]">
                Waiting for the first approved snapshot. No session text was transferred before approval.
              </div>
            ) : snapshot.state === 'sync_limited' ? (
              <div className="mt-4 rounded-lg border border-[var(--color-warning)] bg-[var(--color-warning-bg)] p-3 text-xs text-[var(--color-warning)]">
                This branch exceeds the sync limit. Baobab received no partial snapshot.
              </div>
            ) : (
              <div className="mt-4 space-y-2">
                <div className="flex items-center justify-between text-[10px] text-[var(--color-text-muted)]">
                  <span>{snapshot.entryCount} visible entries</span>
                  <span>{snapshot.state === 'running' ? 'Pi is running' : 'Pi is idle'}</span>
                </div>
                <div className="max-h-[420px] space-y-2 overflow-y-auto">
                  {snapshot.entries.map((entry) => (
                    <article key={entry.id} className={`rounded-lg border border-[var(--color-border)] p-3 ${entry.role === 'user' ? 'bg-[var(--color-user-card)]' : 'bg-[var(--color-card)]'}`}>
                      <div className="mb-1 text-[10px] font-semibold text-[var(--color-text-secondary)]">Pi · {entry.role}</div>
                      <div className="whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--color-text)]">{entry.text}</div>
                    </article>
                  ))}
                </div>
                <p className="text-[10px] leading-relaxed text-[var(--color-text-muted)]">Visible text may contain secrets. Pi remains the source of truth. Baobab does not run Pi tools from this panel.</p>
              </div>
            )}

            {lastReceivedAt && <div className="mt-3 text-[10px] text-[var(--color-text-muted)]">Last sync: {new Date(lastReceivedAt).toLocaleTimeString()}</div>}
            <button
              type="button"
              onClick={handleRevoke}
              className="mt-4 w-full rounded-lg border border-[var(--color-border)] px-3 py-2 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-secondary)]"
            >
              Revoke pairing and clear snapshot
            </button>
          </>
        )}
      </div>
    </aside>
  );
}
