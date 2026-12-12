import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { PiSessionPanel } from '../../src/components/pi/PiSessionPanel';
import { usePiSessionStore } from '../../src/store/usePiSessionStore';
import type { PiCandidateSetEvent, PiSessionSnapshot } from '../../src/types/piSession';

export async function runSessionReplayPanelCheck(setPhase: (phase: string) => void = () => {}, mode: 'replay' | 'warnings' | 'retirement' | 'lease' | 'revoke' | 'cancelled-copy' | 'manual-reconnect' | 'reconnect-expired' | 'completed-expiry' | 'reconnect-transient-503' = 'replay') {
  setPhase('initial');
  const state = usePiSessionStore.getState;
  if (state().capability || state().snapshot || state().candidateSet || state().connection !== 'unpaired') {
    throw new Error('fixture_requires_unpaired_store');
  }

  const deadline = performance.now() + 20_000;
  const originalFetch = window.fetch;
  const originalSetTimeout = window.setTimeout;
  const originalClearTimeout = window.clearTimeout;
  let retryTimer: { callback: () => void; cancelled: boolean } | undefined;
  let retryTimerCaptured = false;
  let retryTimerArmed = false;
  const controlledRetryTimers: { id: number; delay: number; callback: () => void; cancelled: boolean; fired: boolean }[] = [];
  let transientRetryArmed = false;
  let transientStreamAttempts = 0;
  let expiryRetrySchedules = 0;
  let expiryStreamRequests = 0;
  const readExpiryStreamRequests = () => expiryStreamRequests;
  const originalSetInterval = window.setInterval;
  const originalClearInterval = window.clearInterval;
  let leaseTick: (() => void) | undefined;
  let pendingHeartbeat: ((response: Response) => void) | undefined;
  let oldHeartbeatConsumed = false;
  const streams: { controller: ReadableStreamDefaultController<Uint8Array>; pulls: number; signal: AbortSignal | null }[] = [];
  let tearingDown = false;
  let unexpectedRequests = 0;
  let heartbeatRequests = 0;
  let cancelRequests = 0;
  const deferredCancel: { resolve?: (response: Response) => void } = {};
  let revokeRequests = 0;
  let claimRequests = 0;
  let activePairingCancels = 0;
  let teardownPairingCancels = 0;
  let revokeResolve: ((response: Response) => void) | undefined;
  let claimResolve: ((response: Response) => void) | undefined;
  let commitWitness: (() => void) | undefined;
  const passed: string[] = [];
  const encoder = new TextEncoder();
  const identity = { pairingId: 'fixture-pair', bridgeId: 'fixture-bridge', sessionId: 'fixture-session', pairEpoch: 'fixture-epoch' };
  const idle: PiSessionSnapshot = {
    ...identity, protocolVersion: 1, sequence: 8, state: 'idle', entryCount: 1,
    entries: [{ id: 'V8', parentId: null, role: 'user', text: 'synthetic eight' }],
  };
  const limited: PiSessionSnapshot = { ...idle, sequence: 9, state: 'sync_limited', entryCount: 201, entries: [] };
  const advanced: PiSessionSnapshot = { ...idle, sequence: 10 };
  const candidate: PiCandidateSetEvent = {
    ...identity, type: 'candidate', setId: 'fixture-set', setGeneration: 1,
    baseEntryId: 'V8', snapshotSequence: advanced.sequence, branchId: 'fixture-branch',
    branchIndex: 0, branchCount: 1, branchSequence: 0, setState: 'active', state: 'pending',
    setStopRequested: false, outputExpired: false, cancelRequested: false,
    modelId: 'fixture-model', requestedTokensPerBranch: 1, requestedTokensTotal: 1,
  };
  const notice = 'This active branch exceeds the sync limit.';
  const cancelWarning = 'Baobab could not send the branch cancel request.';

  const host = document.createElement('div');
  const root = createRoot(host);
  function FixtureRoot() {
    const [revision, setRevision] = useState(0);
    commitWitness = () => setRevision((value) => value + 1);
    return <><PiSessionPanel onClose={() => undefined} /><span data-commit-revision={revision} /></>;
  }
  const observeCommit = async () => {
    const witness = host.querySelector('span[data-commit-revision]');
    const enqueue = commitWitness;
    const raw = witness?.getAttribute('data-commit-revision');
    const previous = raw === undefined || raw === null || !/^(0|[1-9]\d*)$/.test(raw) ? NaN : Number(raw);
    if (!witness || !enqueue || !Number.isSafeInteger(previous) || previous >= Number.MAX_SAFE_INTEGER) {
      throw new Error('commit_witness_invalid');
    }
    const now = performance.now();
    const remaining = deadline - now;
    if (remaining <= 0) throw new Error('commit_total_deadline');
    const localCap = 3_000;
    const totalLimited = remaining <= localCap;
    const timeoutCode = totalLimited ? 'commit_total_deadline' : 'commit_checkpoint_timeout';
    const limit = now + Math.min(localCap, remaining);
    await new Promise<void>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let observer: MutationObserver | undefined;
      let settled = false;
      const finish = (error?: unknown) => {
        if (settled) return;
        settled = true;
        observer?.disconnect();
        if (timer !== undefined) clearTimeout(timer);
        if (error !== undefined) reject(error); else resolve();
      };
      try {
        observer = new MutationObserver(() => {
          if (performance.now() >= limit) return finish(new Error(timeoutCode));
          if (witness.getAttribute('data-commit-revision') === String(previous + 1)) finish();
        });
        observer.observe(witness, { attributes: true, attributeFilter: ['data-commit-revision'] });
        timer = setTimeout(() => finish(new Error(timeoutCode)), Math.max(0, limit - performance.now()));
        if (performance.now() >= limit) return finish(new Error(timeoutCode));
        enqueue();
      } catch (error) {
        finish(error);
      }
    });
  };
  const waitFor = async (label: string, predicate: () => boolean) => {
    while (performance.now() < deadline) {
      if (predicate()) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(label);
  };
  const send = (index: number, event: string, data: PiSessionSnapshot | PiCandidateSetEvent) => {
    streams[index].controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
  };
  const sendAndDrain = async (index: number, event: string, data: PiSessionSnapshot | PiCandidateSetEvent) => {
    const stream = streams[index];
    const pulls = stream.pulls;
    send(index, event, data);
    await waitFor('sse_frame_not_processed', () => stream.pulls > pulls);
  };
  const reconnect = async (previous: number) => {
    const attempt = previous + 1;
    const localLimit = performance.now() + [4_000, 6_000, 8_000][previous];
    const waitForReconnect = async (stage: 'disconnect' | 'stream', predicate: () => boolean) => {
      while (performance.now() < deadline && performance.now() < localLimit) {
        if (predicate()) return;
        await new Promise<void>((resolve) => setTimeout(resolve, 20));
      }
      const total = deadline <= localLimit;
      const count = Math.min(streams.length, 4);
      const abortState = (signal: AbortSignal | null | undefined) => signal ? (signal.aborted ? 'yes' : 'no') : 'unknown';
      const previousAborted = abortState(streams[previous]?.signal);
      const latestAborted = abortState(streams[streams.length - 1]?.signal);
      throw new Error(`reconnect_${attempt}_${stage}_${total ? 'total' : 'local'}_${count}_${previousAborted}_${latestAborted}`);
    };
    streams[previous].controller.close();
    await waitForReconnect('disconnect', () => state().connection === 'disconnected' && !!state().error);
    await waitForReconnect('stream', () => streams.length === previous + 2);
  };
  const settleDeferredFailure = async () => {
    const resolve = deferredCancel.resolve;
    if (!resolve) throw new Error('deferred_cancel_missing');
    delete deferredCancel.resolve;
    let consumed = false;
    const response = new Response(null, { status: 500 });
    response.json = async () => { consumed = true; return {}; };
    resolve(response);
    await waitFor('deferred_failure_not_consumed', () => consumed);
    await new Promise<void>((done) => setTimeout(done, 0));
    await observeCommit();
  };

  const guard: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (url.origin === 'http://localhost:3001' && !url.search && !url.hash && !url.username && !url.password) {
      if (!tearingDown && mode === 'reconnect-transient-503' && url.pathname === '/api/pi/sessions/stream' && method === 'GET') {
        transientStreamAttempts += 1;
        if (transientStreamAttempts === 2) return new Response(null, { status: 503 });
      }
      if (!tearingDown && mode === 'reconnect-expired' && url.pathname === '/api/pi/sessions/stream' && method === 'GET') {
        expiryStreamRequests += 1;
        if (expiryStreamRequests > 1) return new Response(null, { status: 410 });
      }
      if (!tearingDown && url.pathname === '/api/pi/sessions/stream' && method === 'GET' && streams.length < 4) {
        const streamIndex = streams.length;
        const body = new ReadableStream<Uint8Array>({
          start(controller) { streams.push({ controller, pulls: 0, signal: init?.signal ?? null }); },
          pull() { streams[streamIndex].pulls += 1; },
        }, { highWaterMark: 0 });
        return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
      }
      if (!tearingDown && url.pathname === '/api/pi/sessions/client-heartbeat' && method === 'POST') {
        heartbeatRequests += 1;
        if (mode === 'lease' && heartbeatRequests === 1) return new Response(null, { status: 500 });
        if (mode === 'lease' && heartbeatRequests === 3) {
          return await new Promise<Response>((resolve) => { pendingHeartbeat = resolve; });
        }
        return new Response(null, { status: 204 });
      }
      if (!tearingDown && url.pathname === '/api/pi/sessions/candidates/cancel' && method === 'POST') {
        cancelRequests += 1;
        if (cancelRequests === 1) return new Response(null, { status: 500 });
        return await new Promise<Response>((resolve) => { deferredCancel.resolve = resolve; });
      }
      if (mode === 'revoke' && !tearingDown && url.pathname === '/api/pi/pairings/claim' && method === 'POST') {
        claimRequests += 1;
        return await new Promise<Response>((resolve) => { claimResolve = resolve; });
      }
      if (mode === 'revoke' && url.pathname === '/api/pi/pairings/cancel' && method === 'POST') {
        if (tearingDown) teardownPairingCancels += 1; else activePairingCancels += 1;
        return new Response(null, { status: 204 });
      }
      if (mode === 'revoke' && !tearingDown && url.pathname === '/api/pi/sessions/revoke' && method === 'POST') {
        revokeRequests += 1;
        return await new Promise<Response>((resolve) => { revokeResolve = resolve; });
      }
      if (tearingDown && url.pathname === '/api/pi/sessions/revoke' && method === 'POST') {
        revokeRequests += 1;
        return new Response(null, { status: 204 });
      }
    }
    unexpectedRequests += 1;
    throw new Error('fixture_unexpected_request');
  };

  try {
    window.fetch = guard;
    if (mode === 'manual-reconnect' || mode === 'reconnect-expired' || mode === 'reconnect-transient-503') {
      window.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
        if (mode === 'reconnect-transient-503' && transientRetryArmed && (timeout === 1_000 || timeout === 2_000) && typeof handler === 'function') {
          const id = -12400 - controlledRetryTimers.length;
          controlledRetryTimers.push({ id, delay: timeout, callback: () => handler(...args), cancelled: false, fired: false });
          return id;
        }
        if (mode === 'reconnect-expired' && retryTimerArmed && (timeout === 1_000 || timeout === 2_000)) expiryRetrySchedules += 1;
        if ((mode === 'manual-reconnect' || mode === 'reconnect-expired') && retryTimerArmed && !retryTimerCaptured && timeout === 1_000 && typeof handler === 'function') {
          retryTimerCaptured = true;
          retryTimer = { callback: () => handler(...args), cancelled: false };
          return -12346;
        }
        return originalSetTimeout(handler, timeout, ...args);
      }) as typeof window.setTimeout;
      window.clearTimeout = ((id?: number) => {
        const controlled = controlledRetryTimers.find((timer) => timer.id === id);
        if (controlled) { controlled.cancelled = true; return; }
        if (id === -12346 && retryTimer) { retryTimer.cancelled = true; return; }
        originalClearTimeout(id);
      }) as typeof window.clearTimeout;
    }
    if (mode === 'lease') {
      window.setInterval = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
        if (timeout === 30_000 && typeof handler === 'function') { leaseTick = () => handler(...args); return -12345; }
        return originalSetInterval(handler, timeout, ...args);
      }) as typeof window.setInterval;
      window.clearInterval = ((id?: number) => { if (id === -12345) { leaseTick = undefined; return; } originalClearInterval(id); }) as typeof window.clearInterval;
    }
    document.body.append(host);
    state().setPairing({ ...identity, capability: 'fixture-only', expiresAt: Date.now() + 60_000, scope: 'visible-branch-and-turn-text' });
    root.render(<FixtureRoot />);
    await waitFor('initial_stream_missing', () => streams.length === 1);
    send(0, 'snapshot', mode === 'warnings' ? advanced : idle);
    await waitFor('initial_snapshot_missing', () => state().connection === 'connected' && state().snapshot?.sequence === (mode === 'warnings' ? 10 : 8));
    const cachedIdle = state().snapshot;

    if (mode === 'replay') {
      setPhase('replay');
      await reconnect(0);
      const beforeReplay = state();
      const earlyCandidate = { ...candidate, snapshotSequence: idle.sequence, replay: true, text: '' };
      for (const snapshot of [
        { ...idle, pairEpoch: 'retired-epoch', sequence: 10 },
        { ...idle, sequence: 7 },
        { ...idle, entries: [{ ...idle.entries[0], text: 'synthetic conflict' }] },
      ]) {
        await sendAndDrain(1, 'snapshot', snapshot);
        await sendAndDrain(1, 'candidate', earlyCandidate);
        if (state() !== beforeReplay || state().connection !== 'disconnected' || state().candidateSet !== null) {
          throw new Error('invalid_replay_unlocked_stream');
        }
      }
      passed.push('stale_conflicting_and_early_replay_rejected');

      send(1, 'snapshot', idle);
      await waitFor('equivalent_idle_replay_warning', () => state().connection === 'connected' && state().error === null);
      if (state().snapshot !== cachedIdle) throw new Error('equivalent_idle_replay_replaced_snapshot');
      passed.push('equivalent_idle_clears_transport_warning');

      await reconnect(1);
      send(2, 'snapshot', limited);
      await waitFor('newer_limited_replay_notice', () =>
        state().connection === 'connected' && state().snapshot?.sequence === 9 && state().error === notice);
      passed.push('newer_limited_keeps_scope_notice');

      await reconnect(2);
      send(3, 'snapshot', limited);
      await waitFor('equivalent_limited_replay_notice', () => state().connection === 'connected' && state().error === notice);
      passed.push('equivalent_limited_restores_scope_notice');

      send(3, 'snapshot', advanced);
      await waitFor('newer_idle_replay_warning', () => state().snapshot?.sequence === 10 && state().error === null);
      passed.push('newer_idle_clears_warning');
    }

    if (mode === 'reconnect-transient-503') {
      setPhase('transient_503');
      const initialCandidate = { ...candidate, snapshotSequence: idle.sequence };
      const partialText = 'synthetic candidate retained across reconnect';
      await sendAndDrain(0, 'candidate', initialCandidate);
      await sendAndDrain(0, 'candidate', { ...initialCandidate, branchSequence: 1, state: 'streaming', delta: partialText });
      await waitFor('transient_initial_candidate_missing', () => state().candidateSet?.branches[0]?.text === partialText && host.textContent?.includes(partialText) === true);
      const cachedSnapshot = state().snapshot;
      const cachedCandidateSet = state().candidateSet;
      const cachedSyncTime = state().lastReceivedAt;
      if (!cachedSnapshot || !cachedCandidateSet || cachedSyncTime === null) throw new Error('transient_cache_precondition_missing');
      transientRetryArmed = true;
      streams[0].controller.close();
      await waitFor('transient_first_retry_wait_missing', () => state().connection === 'disconnected' && controlledRetryTimers.length === 1);
      const fireRetry = async (index: number, expectedDelay: number) => {
        const timer = controlledRetryTimers[index];
        if (!timer || timer.delay !== expectedDelay || timer.cancelled || timer.fired) throw new Error('transient_retry_timer_invalid');
        timer.fired = true;
        timer.callback();
      };
      await fireRetry(0, 1_000);
      const transportWarning = 'Baobab cannot reach the Pi session. The last snapshot may be stale.';
      await waitFor('transient_http_warning_missing', () => transientStreamAttempts === 2 && streams.length === 1 && state().connection === 'disconnected' && state().error === transportWarning && controlledRetryTimers.length === 2);
      await observeCommit();
      if (state().capability !== 'fixture-only' || state().snapshot !== cachedSnapshot || state().candidateSet !== cachedCandidateSet || state().lastReceivedAt !== cachedSyncTime ||
          !host.textContent?.includes('The view is stale. Baobab is retrying the local session stream.') || !host.textContent?.includes(transportWarning) || !host.textContent?.includes(partialText) || !host.textContent?.includes('Last sync:')) {
        throw new Error('transient_failure_did_not_retain_stale_view');
      }
      await fireRetry(1, 2_000);
      await waitFor('transient_recovery_stream_missing', () => transientStreamAttempts === 3 && streams.length === 2);
      await sendAndDrain(1, 'snapshot', idle);
      await waitFor('transient_recovery_missing', () => state().connection === 'connected' && state().error === null && host.textContent?.includes('Connected · read only') === true);
      await observeCommit();
      if (transientStreamAttempts !== 3 || state().snapshot !== cachedSnapshot || state().candidateSet !== cachedCandidateSet ||
          state().candidateSet?.branches[0]?.text !== partialText || !host.textContent?.includes(partialText) || host.textContent?.includes(transportWarning) || host.textContent?.includes('The view is stale. Baobab is retrying the local session stream.') ||
          controlledRetryTimers.length !== 2) throw new Error('transient_recovery_changed_cached_candidate');
      passed.push('transient_http_503_retains_and_recovers_cached_view');
    } else if (mode === 'completed-expiry') {
      setPhase('completed_expiry');
      const branch = { ...candidate, snapshotSequence: idle.sequence };
      const output = 'synthetic completed output';
      const reviewCopy = 'Branch complete. Review the model output before use.';
      await sendAndDrain(0, 'candidate', branch);
      await sendAndDrain(0, 'candidate', { ...branch, branchSequence: 1, state: 'streaming', delta: output });
      await sendAndDrain(0, 'candidate', { ...branch, branchSequence: 2, state: 'completed', setState: 'completed' });
      await waitFor('completed_before_expiry_missing', () => state().candidateSet?.branches[0]?.state === 'completed' && state().candidateSet?.branches[0]?.text === output && host.textContent?.includes(output) === true && host.textContent?.includes(reviewCopy) === true);
      await sendAndDrain(0, 'candidate', { ...branch, branchSequence: 2, state: 'completed', setState: 'completed', outputExpired: true, replay: true, text: '' });
      await waitFor('completed_expiry_missing', () => state().candidateSet?.outputExpired === true && state().candidateSet?.branches[0]?.state === 'completed' && state().candidateSet?.branches[0]?.text === '' && host.textContent?.includes('Candidate text expired.') === true && host.textContent?.includes('Branch complete.') === true);
      if (host.textContent?.includes(output) || host.textContent?.includes(reviewCopy)) throw new Error('completed_expiry_retains_review_claim');
      passed.push('completed_output_expiry_updates_copy');
    } else if (mode === 'reconnect-expired') {
      setPhase('reconnect_expired');
      await sendAndDrain(0, 'candidate', { ...candidate, snapshotSequence: idle.sequence });
      await waitFor('expired_initial_candidate_missing', () => !!state().candidateSet && state().lastReceivedAt !== null && host.textContent?.includes('Last sync:') === true && host.textContent?.includes('synthetic eight') === true && host.textContent?.includes('Branch 1') === true);
      retryTimerArmed = true;
      streams[0].controller.close();
      await waitFor('expired_retry_wait_missing', () => state().connection === 'disconnected' && !!retryTimer);
      const pending = retryTimer;
      if (!pending || pending.cancelled || expiryRetrySchedules !== 1 || readExpiryStreamRequests() !== 1) throw new Error('expired_retry_wait_invalid');
      pending.callback();
      await waitFor('expired_setup_missing', () => readExpiryStreamRequests() === 2 && state().connection === 'expired' && host.textContent?.includes('The previous pairing ended. Enter a new code from Pi.') === true);
      await new Promise<void>((done) => originalSetTimeout(done, 0));
      await observeCommit();
      if (state().capability || state().snapshot || state().candidateSet || state().lastReceivedAt !== null ||
          host.textContent?.includes('Last sync:') || host.textContent?.includes('synthetic eight') || host.textContent?.includes('Branch 1') ||
          expiryRetrySchedules !== 1 || readExpiryStreamRequests() !== 2) throw new Error('expired_state_or_retry_invalid');
      passed.push('reconnect_410_clears_pairing_without_retry');
    } else if (mode === 'manual-reconnect') {
      setPhase('manual_reconnect');
      const initialSignal = streams[0].signal;
      retryTimerArmed = true;
      streams[0].controller.close();
      await waitFor('manual_wait_missing', () => state().connection === 'disconnected' && !!retryTimer);
      const pending = retryTimer;
      if (!pending || pending.cancelled || !initialSignal || initialSignal.aborted) throw new Error('manual_wait_invalid');
      const button = Array.from(host.querySelectorAll('button')).find((item) => item.textContent?.trim() === 'Reconnect now');
      if (!button) throw new Error('manual_button_missing');
      button.click();
      await waitFor('manual_new_stream_missing', () => pending.cancelled && initialSignal.aborted && streams.length === 2);
      if (!streams[1].signal || streams[1].signal === initialSignal || streams[1].signal.aborted) throw new Error('manual_new_signal_invalid');
      await sendAndDrain(1, 'snapshot', idle);
      await waitFor('manual_replay_missing', () => state().connection === 'connected' && state().snapshot === cachedIdle && host.textContent?.includes('synthetic eight') === true);
      // Advance the held deadline: a cancelled timer must not invoke its callback.
      if (!pending.cancelled) pending.callback();
      await new Promise<void>((done) => originalSetTimeout(done, 0));
      await observeCommit();
      if (streams.length !== 2 || state().connection !== 'connected' || state().snapshot !== cachedIdle) throw new Error('manual_retired_wait_restarted');
      passed.push('manual_reconnect_interrupts_pending_retry');
    } else if (mode === 'cancelled-copy') {
      setPhase('cancelled_copy');
      const partialCopy = 'Branch stopped. Partial text remains in memory until the set is cleared.';
      const first = { ...candidate, snapshotSequence: idle.sequence };
      await sendAndDrain(0, 'candidate', first);
      await sendAndDrain(0, 'candidate', { ...first, branchSequence: 1, state: 'cancelled', setState: 'stopped', errorCode: 'user_cancelled' });
      await waitFor('cancelled_empty_missing', () => state().candidateSet?.branches[0]?.state === 'cancelled' && host.textContent?.includes('Branch stopped.') === true);
      if (host.textContent?.includes(partialCopy) || state().candidateSet?.branches[0]?.text !== '') throw new Error('cancelled_empty_claims_text');
      const second = { ...first, setId: 'fixture-cancelled-second', setGeneration: 2, branchId: 'fixture-cancelled-second-branch' };
      await sendAndDrain(0, 'candidate', second);
      await sendAndDrain(0, 'candidate', { ...second, branchSequence: 1, state: 'streaming', delta: 'synthetic retained partial' });
      await sendAndDrain(0, 'candidate', { ...second, branchSequence: 2, state: 'cancelled', setState: 'stopped', errorCode: 'user_cancelled' });
      await waitFor('cancelled_partial_missing', () => state().candidateSet?.branches[0]?.state === 'cancelled' && host.textContent?.includes(partialCopy) === true && host.textContent?.includes('synthetic retained partial') === true);
      await sendAndDrain(0, 'candidate', { ...second, branchSequence: 2, state: 'cancelled', setState: 'stopped', errorCode: 'user_cancelled', outputExpired: true, replay: true, text: '' });
      await waitFor('cancelled_expiry_missing', () => state().candidateSet?.outputExpired === true && state().candidateSet?.branches[0]?.state === 'cancelled' && host.textContent?.includes('Candidate text expired.') === true && host.textContent?.includes('Branch stopped.') === true);
      if (state().candidateSet?.branches[0]?.text !== '' || host.textContent?.includes(partialCopy) || host.textContent?.includes('synthetic retained partial')) throw new Error('cancelled_expiry_retains_text_claim');
      passed.push('cancelled_empty_partial_and_expired_copy');
    } else if (mode === 'revoke') {
      setPhase('revoke_current');
      const warning = 'Baobab could not confirm revocation. The Pi lease will expire if it cannot renew.';
      const button = (label: string) => Array.from(host.querySelectorAll('button')).find((item) => item.textContent?.trim() === label);
      const failRevoke = async () => {
        const resolve = revokeResolve;
        if (!resolve) throw new Error('revoke_response_missing');
        revokeResolve = undefined;
        let consumed = false;
        const response = new Response(null, { status: 500 });
        response.json = async () => { consumed = true; return {}; };
        resolve(response);
        await waitFor('revoke_response_unconsumed', () => consumed);
        await new Promise<void>((done) => setTimeout(done, 0));
        await observeCommit();
      };
      button('Revoke pairing and clear snapshot')?.click();
      await waitFor('revoke_current_request_missing', () => revokeRequests === 1 && !!revokeResolve);
      await failRevoke();
      await waitFor('revoke_current_warning_missing', () => host.textContent?.includes(warning) === true);
      state().setPairing({ ...identity, capability: 'fixture-intermediate', expiresAt: Date.now() + 60_000, scope: 'visible-branch-and-turn-text' });
      state().clearPairing('revoked', identity.pairingId);
      await new Promise<void>((done) => setTimeout(done, 0));
      await observeCommit();
      if (host.textContent?.includes(warning)) throw new Error('revoke_published_warning_after_replacement');
      state().setPairing({ ...identity, capability: 'fixture-second', expiresAt: Date.now() + 60_000, scope: 'visible-branch-and-turn-text' });
      await waitFor('revoke_second_pair_missing', () => streams.length === 2 && !!button('Revoke pairing and clear snapshot'));
      button('Revoke pairing and clear snapshot')?.click();
      await waitFor('revoke_old_request_missing', () => revokeRequests === 2 && !!revokeResolve);
      await waitFor('revoke_pair_controls_missing', () => !!host.querySelector('#pi-pairing-code') && !!host.querySelector('input[type="checkbox"]'));
      const input = host.querySelector<HTMLInputElement>('#pi-pairing-code');
      const checkbox = host.querySelector<HTMLInputElement>('input[type="checkbox"]');
      if (!input || !checkbox) throw new Error('revoke_pair_controls_missing');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'A'.repeat(32));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      checkbox.click();
      await waitFor('revoke_claim_button_missing', () => button('Approve and connect')?.disabled === false);
      button('Approve and connect')?.click();
      await waitFor('revoke_claim_missing', () => claimRequests === 1 && !!claimResolve);
      await failRevoke();
      if (host.textContent?.includes(warning)) throw new Error('revoke_warning_after_claim');
      claimResolve?.(new Response(JSON.stringify({ error: 'synthetic claim failure' }), { status: 500 }));
      claimResolve = undefined;
      await waitFor('revoke_claim_error_missing', () => host.textContent?.includes('synthetic claim failure') === true);
      state().setPairing({ ...identity, capability: 'fixture-third', expiresAt: Date.now() + 60_000, scope: 'visible-branch-and-turn-text' });
      await waitFor('revoke_third_pair_missing', () => streams.length === 3 && !!button('Revoke pairing and clear snapshot'));
      button('Revoke pairing and clear snapshot')?.click();
      await waitFor('revoke_replacement_request_missing', () => revokeRequests === 3 && !!revokeResolve);
      state().setPairing({ ...identity, capability: 'fixture-fourth', expiresAt: Date.now() + 60_000, scope: 'visible-branch-and-turn-text' });
      state().clearPairing('revoked', identity.pairingId);
      await failRevoke();
      if (host.textContent?.includes(warning)) throw new Error('revoke_warning_after_replacement');
      passed.push('current_revoke_warning_and_stale_revoke_suppression');
    } else if (mode === 'lease') {
      setPhase('lease_failure');
      const warning = 'The browser lease could not renew. The pairing may expire if renewal keeps failing.';
      await waitFor('lease_warning_missing', () => host.textContent?.includes(warning) === true && !!leaseTick);
      if (state().connection !== 'connected' || state().error !== null) throw new Error('lease_failure_changed_stream');
      await sendAndDrain(0, 'snapshot', { ...idle, sequence: 9 });
      await waitFor('lease_snapshot_missing', () => state().snapshot?.sequence === 9 && host.textContent?.includes(warning) === true);
      const syncAfterSnapshot = state().lastReceivedAt;
      leaseTick?.();
      await waitFor('lease_recovery_missing', () => heartbeatRequests === 2 && host.textContent?.includes(warning) === false);
      if (state().connection !== 'connected' || state().lastReceivedAt !== syncAfterSnapshot) throw new Error('lease_recovery_changed_stream');
      leaseTick?.();
      await waitFor('lease_old_request_missing', () => heartbeatRequests === 3 && !!pendingHeartbeat);
      state().setPairing({ ...identity, capability: 'fixture-replacement', expiresAt: Date.now() + 60_000, scope: 'visible-branch-and-turn-text' });
      await waitFor('lease_replacement_missing', () => streams.length === 2 && heartbeatRequests === 4);
      await sendAndDrain(1, 'snapshot', idle);
      await waitFor('lease_replacement_connected', () => state().connection === 'connected');
      const oldResponse = new Response(null, { status: 500 });
      oldResponse.json = async () => { oldHeartbeatConsumed = true; return {}; };
      pendingHeartbeat?.(oldResponse);
      pendingHeartbeat = undefined;
      await waitFor('lease_old_response_unconsumed', () => oldHeartbeatConsumed);
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      await observeCommit();
      if (host.textContent?.includes(warning) || state().connection !== 'connected' || state().capability !== 'fixture-replacement') throw new Error('lease_old_response_changed_replacement');
      passed.push('lease_warning_snapshot_recovery_and_replacement');
    } else if (mode === 'retirement') {
      setPhase('retirement_retry');
      await waitFor('retirement_first_heartbeat_missing', () => heartbeatRequests === 1);
      await reconnect(0);
      const oldSignal = streams[1].signal;
      if (!oldSignal || oldSignal.aborted) throw new Error('retirement_old_signal_invalid');
      state().clearPairing('revoked', identity.pairingId);
      await waitFor('retirement_old_signal_not_aborted', () => oldSignal.aborted && state().connection === 'revoked' && !state().capability);
      const replacement = { ...identity, pairingId: 'fixture-pair-b', pairEpoch: 'fixture-epoch-b' };
      state().setPairing({ ...replacement, capability: 'replacement-fixture', expiresAt: Date.now() + 60_000, scope: 'visible-branch-and-turn-text' });
      await waitFor('retirement_replacement_stream_missing', () => streams.length === 3 && heartbeatRequests === 2);
      if (!streams[2].signal || streams[2].signal === oldSignal || streams[2].signal.aborted) throw new Error('retirement_new_signal_invalid');
      setPhase('retirement_wrong_epoch');
      await sendAndDrain(2, 'snapshot', { ...idle, ...replacement, pairEpoch: identity.pairEpoch, sequence: 10 });
      if (state().connection !== 'connecting' || state().snapshot !== null || state().candidateSet !== null ||
          state().pairingId !== replacement.pairingId || state().pairEpoch !== replacement.pairEpoch) {
        throw new Error('retirement_wrong_epoch_accepted');
      }
      setPhase('retirement_accept');
      const replacementText = 'synthetic replacement epoch nine';
      const accepted = { ...idle, ...replacement, sequence: 9,
        entries: [{ id: 'V9', parentId: null, role: 'user' as const, text: replacementText }] };
      await sendAndDrain(2, 'snapshot', accepted);
      await waitFor('retirement_replacement_not_rendered', () => state().connection === 'connected' &&
        JSON.stringify(state().snapshot) === JSON.stringify(accepted) && host.textContent?.includes(replacementText) === true);
      passed.push('retired_signal_wrong_epoch_rejected_replacement_rendered');
    } else {
    setPhase('immediate_failure');
    const warningStream = mode === 'warnings' ? 0 : 3;
    send(warningStream, 'candidate', candidate);
    const cancelButton = () => Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'Cancel branch 1');
    await waitFor('candidate_cancel_button_missing', () => cancelButton()?.disabled === false);
    cancelButton()?.click();
    await waitFor('candidate_cancel_warning_missing', () => host.textContent?.includes(cancelWarning) === true);
    const beforeRejectedEvent = state();
    await sendAndDrain(warningStream, 'candidate', candidate);
    await sendAndDrain(warningStream, 'snapshot', advanced);
    await waitFor('rejection_checkpoint_missing', () => state() !== beforeRejectedEvent);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await observeCommit();
    if (state().candidateSet !== beforeRejectedEvent.candidateSet || !host.textContent?.includes(cancelWarning)) {
      throw new Error('rejected_candidate_cleared_warning');
    }
    passed.push('rejected_candidate_keeps_warning');

    send(warningStream, 'candidate', { ...candidate, branchSequence: 1, state: 'streaming', delta: 'synthetic delta' });
    await waitFor('accepted_candidate_warning_retained', () =>
      state().candidateSet?.branches[0]?.sequence === 1 && !host.textContent?.includes(cancelWarning));
    passed.push('accepted_candidate_clears_warning');

    setPhase('deferred_actionable');
    cancelButton()?.click();
    await waitFor('deferred_branch_request_missing', () => cancelRequests === 2 && !!deferredCancel.resolve);
    await settleDeferredFailure();
    await waitFor('deferred_actionable_warning_missing', () => host.textContent?.includes(cancelWarning) === true);
    passed.push('actionable_branch_reports_late_failure');
    setPhase('deferred_ack');
    cancelButton()?.click();
    await waitFor('deferred_ack_branch_request_missing', () => cancelRequests === 3 && !!deferredCancel.resolve);
    await sendAndDrain(warningStream, 'candidate', { ...candidate, branchSequence: 2, state: 'streaming', cancelRequested: true });
    await waitFor('branch_cancel_ack_missing', () => state().candidateSet?.branches[0]?.cancelRequested === true);
    await settleDeferredFailure();
    if (host.textContent?.includes(cancelWarning)) throw new Error('acknowledged_branch_shows_late_warning');
    passed.push('acknowledged_branch_ignores_late_failure');

    setPhase('deferred_replacement');
    const nextCandidate = { ...candidate, setId: 'fixture-set-2', setGeneration: 2, branchId: 'fixture-branch-2' };
    await sendAndDrain(warningStream, 'candidate', nextCandidate);
    const stopButton = () => Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'Stop all candidates');
    await waitFor('stop_button_missing', () => state().candidateSet?.setId === nextCandidate.setId && !!stopButton());
    stopButton()?.click();
    await waitFor('deferred_stop_request_missing', () => cancelRequests === 4 && !!deferredCancel.resolve);
    const replacement = { ...candidate, setId: 'fixture-set-3', setGeneration: 3, branchId: 'fixture-branch-3' };
    await sendAndDrain(warningStream, 'candidate', replacement);
    await waitFor('replacement_candidate_missing', () => state().candidateSet?.setId === replacement.setId);
    await settleDeferredFailure();
    if (host.textContent?.includes('Baobab could not send Stop all.')) throw new Error('replacement_shows_late_stop_warning');
    passed.push('replacement_ignores_late_stop_failure');
    }
  } finally {
    tearingDown = true;
    revokeResolve?.(new Response(null, { status: 204 }));
    claimResolve?.(new Response(null, { status: 500 }));
    pendingHeartbeat?.(new Response(null, { status: 500 }));
    pendingHeartbeat = undefined;
    deferredCancel.resolve?.(new Response(null, { status: 500 }));
    delete deferredCancel.resolve;
    try {
      root.unmount();
    } finally {
      try {
        for (const stream of streams) {
          try { stream.controller.close(); } catch { /* The stream may already be closed. */ }
        }
        state().clearPairing();
        host.remove();
      } finally {
        window.fetch = originalFetch;
        window.setTimeout = originalSetTimeout;
        window.clearTimeout = originalClearTimeout;
        window.setInterval = originalSetInterval;
        window.clearInterval = originalClearInterval;
      }
    }
  }

  if (streams.length !== (mode === 'reconnect-transient-503' ? 2 : mode === 'completed-expiry' ? 1 : mode === 'reconnect-expired' ? 1 : mode === 'manual-reconnect' ? 2 : mode === 'cancelled-copy' ? 1 : mode === 'revoke' ? 3 : mode === 'lease' ? 2 : mode === 'retirement' ? 3 : mode === 'warnings' ? 1 : 4) ||
      heartbeatRequests !== (mode === 'revoke' ? 3 : mode === 'lease' ? 4 : mode === 'retirement' ? 2 : 1) || cancelRequests !== (mode === 'completed-expiry' || mode === 'reconnect-transient-503' || mode === 'reconnect-expired' || mode === 'manual-reconnect' || mode === 'cancelled-copy' || mode === 'revoke' || mode === 'lease' || mode === 'retirement' ? 0 : 4) ||
      revokeRequests !== (mode === 'reconnect-expired' ? 0 : mode === 'revoke' ? 3 : 1) ||
      (mode === 'reconnect-transient-503' && (transientStreamAttempts !== 3 || controlledRetryTimers.length !== 2 || controlledRetryTimers.some((timer) => !timer.fired || timer.cancelled))) ||
      (mode === 'revoke' && (activePairingCancels !== 1 || teardownPairingCancels !== 1)) || unexpectedRequests !== 0) {
    throw new Error('fixture_request_counts_including_teardown');
  }
  if (window.fetch !== originalFetch || window.setTimeout !== originalSetTimeout || window.clearTimeout !== originalClearTimeout || window.setInterval !== originalSetInterval || window.clearInterval !== originalClearInterval || host.isConnected || state().capability || state().snapshot ||
      state().candidateSet || state().connection !== 'unpaired') throw new Error('fixture_teardown_not_restored');
  return { passed, streamRequests: streams.length, heartbeatRequests, cancelRequests, revokeRequests, unexpectedRequests, teardownRestored: true };
}
