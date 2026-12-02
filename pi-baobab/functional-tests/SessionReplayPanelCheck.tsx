import { createRoot } from 'react-dom/client';
import { PiSessionPanel } from '../../src/components/pi/PiSessionPanel';
import { usePiSessionStore } from '../../src/store/usePiSessionStore';
import type { PiCandidateSetEvent, PiSessionSnapshot } from '../../src/types/piSession';

export async function runSessionReplayPanelCheck() {
  const state = usePiSessionStore.getState;
  if (state().capability || state().snapshot || state().candidateSet || state().connection !== 'unpaired') {
    throw new Error('fixture_requires_unpaired_store');
  }

  const deadline = performance.now() + 20_000;
  const originalFetch = window.fetch;
  const streams: { controller: ReadableStreamDefaultController<Uint8Array>; pulls: number }[] = [];
  let tearingDown = false;
  let unexpectedRequests = 0;
  let heartbeatRequests = 0;
  let cancelRequests = 0;
  let revokeRequests = 0;
  let frameRequest = 0;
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
    streams[previous].controller.close();
    await waitFor('disconnect_warning_missing', () => state().connection === 'disconnected' && !!state().error);
    await waitFor('reconnect_stream_missing', () => streams.length === previous + 2);
  };

  const guard: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (url.origin === 'http://localhost:3001' && !url.search && !url.hash && !url.username && !url.password) {
      if (!tearingDown && url.pathname === '/api/pi/sessions/stream' && method === 'GET' && streams.length < 4) {
        const streamIndex = streams.length;
        const body = new ReadableStream<Uint8Array>({
          start(controller) { streams.push({ controller, pulls: 0 }); },
          pull() { streams[streamIndex].pulls += 1; },
        }, { highWaterMark: 0 });
        return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
      }
      if (!tearingDown && url.pathname === '/api/pi/sessions/client-heartbeat' && method === 'POST') {
        heartbeatRequests += 1;
        return new Response(null, { status: 204 });
      }
      if (!tearingDown && url.pathname === '/api/pi/sessions/candidates/cancel' && method === 'POST') {
        cancelRequests += 1;
        return new Response(null, { status: 500 });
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
    document.body.append(host);
    state().setPairing({ ...identity, capability: 'fixture-only', expiresAt: Date.now() + 60_000, scope: 'visible-branch-and-turn-text' });
    root.render(<PiSessionPanel onClose={() => undefined} />);
    await waitFor('initial_stream_missing', () => streams.length === 1);
    send(0, 'snapshot', idle);
    await waitFor('initial_snapshot_missing', () => state().connection === 'connected' && state().snapshot?.sequence === 8);
    const cachedIdle = state().snapshot;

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

    send(3, 'candidate', candidate);
    const cancelButton = () => Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'Cancel branch 1');
    await waitFor('candidate_cancel_button_missing', () => cancelButton()?.disabled === false);
    cancelButton()?.click();
    await waitFor('candidate_cancel_warning_missing', () => host.textContent?.includes(cancelWarning) === true);
    const beforeRejectedEvent = state();
    send(3, 'candidate', candidate);
    send(3, 'snapshot', advanced);
    await waitFor('rejection_checkpoint_missing', () => state() !== beforeRejectedEvent);
    let painted = false;
    frameRequest = requestAnimationFrame(() => {
      frameRequest = requestAnimationFrame(() => { painted = true; });
    });
    await waitFor('rejection_render_missing', () => painted);
    if (state().candidateSet !== beforeRejectedEvent.candidateSet || !host.textContent?.includes(cancelWarning)) {
      throw new Error('rejected_candidate_cleared_warning');
    }
    passed.push('rejected_candidate_keeps_warning');

    send(3, 'candidate', { ...candidate, branchSequence: 1, state: 'streaming', delta: 'synthetic delta' });
    await waitFor('accepted_candidate_warning_retained', () =>
      state().candidateSet?.branches[0]?.sequence === 1 && !host.textContent?.includes(cancelWarning));
    passed.push('accepted_candidate_clears_warning');
  } finally {
    tearingDown = true;
    try {
      root.unmount();
    } finally {
      try {
        cancelAnimationFrame(frameRequest);
        for (const stream of streams) {
          try { stream.controller.close(); } catch { /* The stream may already be closed. */ }
        }
        state().clearPairing();
        host.remove();
      } finally {
        window.fetch = originalFetch;
      }
    }
  }

  if (streams.length !== 4 || heartbeatRequests !== 1 || cancelRequests !== 1 || revokeRequests !== 1 || unexpectedRequests !== 0) {
    throw new Error('fixture_request_counts_including_teardown');
  }
  if (window.fetch !== originalFetch || host.isConnected || state().capability || state().snapshot ||
      state().candidateSet || state().connection !== 'unpaired') throw new Error('fixture_teardown_not_restored');
  return { passed, streamRequests: streams.length, heartbeatRequests, cancelRequests, revokeRequests, unexpectedRequests, teardownRestored: true };
}
