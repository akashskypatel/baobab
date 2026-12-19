import { createRoot } from 'react-dom/client';
import { PiSessionPanel } from '../../src/components/pi/PiSessionPanel';
import { usePiSessionStore } from '../../src/store/usePiSessionStore';
import type { PiCandidateSetEvent, PiSessionSnapshot } from '../../src/types/piSession';

export async function runLocalCandidateDraftPanelCheck(mode: 'draft' | 'close' | 'focus-switch' | 'stale-response' = 'draft') {
  const state = usePiSessionStore.getState;
  if (state().capability || state().snapshot || state().candidateSet || state().connection !== 'unpaired') throw new Error('store_not_empty');
  const originalFetch = window.fetch;
  const host = document.createElement('div');
  const root = createRoot(host);
  const deadline = performance.now() + 20_000;
  const identity = { pairingId: 'fixture-pair', bridgeId: 'fixture-bridge', sessionId: 'fixture-session', pairEpoch: 'fixture-epoch' };
  const snapshot: PiSessionSnapshot = { ...identity, protocolVersion: 1, sequence: 8, state: 'idle', entryCount: 1,
    entries: [{ id: 'V8', parentId: null, role: 'user', text: 'synthetic input' }] };
  const candidate = (branchId: string, branchIndex: number, branchCount: 1 | 2 = 1): PiCandidateSetEvent => ({ ...identity, type: 'candidate', setId: 'fixture-set', setGeneration: 1,
    baseEntryId: 'V8', snapshotSequence: 8, branchId, branchIndex, branchCount,
    branchSequence: 0, setState: 'active', state: 'pending', setStopRequested: false, outputExpired: false,
    cancelRequested: false, modelId: 'fixture-model', requestedTokensPerBranch: 1, requestedTokensTotal: branchCount });
  const original = '<baobab-inert-marker>synthetic original</baobab-inert-marker>';
  const draft = 'synthetic edited draft';
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined;
  let tearingDown = false;
  let streamRequests = 0;
  let heartbeatRequests = 0;
  let revokeRequests = 0;
  let closeRevokes = 0;
  let closeCallbacks = 0;
  let unexpectedRequests = 0;
  const waitFor = async (label: string, predicate: () => boolean) => {
    while (performance.now() < deadline) {
      if (predicate()) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(label);
  };
  const button = (label: string) => Array.from(host.querySelectorAll('button')).find((item) =>
    (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label);
  const send = (event: string, value: PiSessionSnapshot | PiCandidateSetEvent) => {
    if (!stream) throw new Error('stream_missing');
    stream.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(value)}\n\n`));
  };
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (url.origin === 'http://localhost:3001' && !url.search && !url.hash && !url.username && !url.password) {
      if (!tearingDown && url.pathname === '/api/pi/sessions/stream' && method === 'GET' && streamRequests < (mode === 'close' ? 2 : 1)) {
        streamRequests++;
        return new Response(new ReadableStream<Uint8Array>({ start(controller) { stream = controller; } }),
          { headers: { 'content-type': 'text/event-stream' } });
      }
      if (!tearingDown && url.pathname === '/api/pi/sessions/client-heartbeat' && method === 'POST') {
        heartbeatRequests++;
        return new Response(null, { status: 204 });
      }
      if (mode === 'close' && !tearingDown && url.pathname === '/api/pi/sessions/revoke' && method === 'POST') {
        if (new Headers(init?.headers).get('Authorization') !== 'Bearer fixture-only') throw new Error('close_revoke_scope');
        closeRevokes++;
        return new Response(null, { status: 204 });
      }
      if (tearingDown && url.pathname === '/api/pi/sessions/revoke' && method === 'POST') {
        if (mode === 'close' && new Headers(init?.headers).get('Authorization') !== 'Bearer fixture-new') throw new Error('teardown_revoke_scope');
        revokeRequests++;
        return new Response(null, { status: 204 });
      }
    }
    unexpectedRequests++;
    throw new Error('unexpected_request');
  };
  try {
    document.body.append(host);
    state().setPairing({ ...identity, capability: 'fixture-only', expiresAt: Date.now() + 60_000, scope: 'visible-branch-and-turn-text' });
    root.render(<PiSessionPanel onClose={() => { closeCallbacks++; }} />);
    await waitFor('stream_missing', () => !!stream && heartbeatRequests === 1);
    send('snapshot', snapshot);
    await waitFor('snapshot_missing', () => state().connection === 'connected' && state().snapshot?.sequence === 8);
    const initialCandidate = candidate(mode === 'focus-switch' ? 'fixture-branch-a' : 'fixture-branch', 0, mode === 'focus-switch' ? 2 : 1);
    if (mode === 'stale-response') {
      send('candidate', initialCandidate);
      send('candidate', { ...initialCandidate, branchSequence: 1, state: 'streaming', delta: 'old synthetic output' });
      send('candidate', { ...initialCandidate, branchSequence: 2, state: 'completed', setState: 'completed' });
    }
    const candidateA = mode === 'stale-response'
      ? { ...initialCandidate, setId: 'fixture-replacement-set', setGeneration: 2 }
      : initialCandidate;
    send('candidate', candidateA);
    send('candidate', { ...candidateA, branchSequence: 1, state: 'streaming', delta: original });
    let originalB = '';
    let candidateB: PiCandidateSetEvent | null = null;
    if (mode === 'focus-switch') {
      originalB = 'synthetic second branch original';
      candidateB = { ...candidateA, branchId: 'fixture-branch-b', branchIndex: 1 };
      send('candidate', { ...candidateB, state: 'queued' });
      send('candidate', { ...candidateA, branchSequence: 2, state: 'completed', setState: 'active' });
      send('candidate', { ...candidateB, branchSequence: 1, state: 'pending' });
      send('candidate', { ...candidateB, branchSequence: 2, state: 'streaming', delta: originalB });
      send('candidate', { ...candidateB, branchSequence: 3, state: 'completed', setState: 'completed' });
    } else {
      send('candidate', { ...candidateA, branchSequence: 2, state: 'completed', setState: 'completed' });
    }
    await waitFor('branch_missing', () => state().candidateSet?.branches[0]?.state === 'completed' && !!button('Reject Branch 1'));
    if (!Array.from(host.querySelectorAll('div')).some((element) => element.textContent === original) ||
        host.querySelector('baobab-inert-marker')) throw new Error('candidate_text_not_inert');
    await waitFor('branch_two_missing', () => { const currentSet = state().candidateSet; return mode !== 'focus-switch' || (currentSet !== null && currentSet.branches.length === 2 && currentSet.branches[1].state === 'completed'); });
    if (mode === 'focus-switch') {
      const focusButton = (branch: number, focused: boolean) => button(`${focused ? 'Focused' : 'Focus'} Branch ${branch} for review`);
      const focusLabel = (text: string) => Array.from(host.querySelectorAll('article')).find((item) => item.textContent?.includes(text));
      button('Focus Branch 1 for review')?.click();
      await waitFor('focus_a_missing', () => state().candidateSet?.reviewFocusBranchId === 'fixture-branch-a' && focusButton(1, true)?.getAttribute('aria-pressed') === 'true' && Array.from(host.querySelectorAll('button[aria-pressed="true"]')).length === 1 && focusButton(2, false)?.getAttribute('aria-pressed') === 'false');
      const sectionA = focusLabel(original);
      const sectionB = focusLabel(originalB);
      if (!sectionA?.textContent?.includes('Focused for review') || !sectionB?.textContent?.includes('Not focused') || !host.textContent?.includes(original) || !host.textContent?.includes(originalB) || state().candidateSet?.setId !== candidateA.setId || state().candidateSet?.generation !== candidateA.setGeneration || state().candidateSet?.baseEntryId !== candidateA.baseEntryId || state().candidateSet?.snapshotSequence !== candidateA.snapshotSequence || state().candidateSet?.rejectedBranchIds.length !== 0 || state().candidateSet?.branches[0]?.text !== original || state().candidateSet?.branches[1]?.text !== originalB) throw new Error('focus_a_changed_outputs_or_identity');
      button('Focus Branch 2 for review')?.click();
      await waitFor('focus_b_missing', () => state().candidateSet?.reviewFocusBranchId === 'fixture-branch-b' && focusButton(2, true)?.getAttribute('aria-pressed') === 'true' && Array.from(host.querySelectorAll('button[aria-pressed="true"]')).length === 1 && focusButton(1, false)?.getAttribute('aria-pressed') === 'false');
      if (!sectionA.textContent?.includes('Not focused') || !sectionB.textContent?.includes('Focused for review') || !host.textContent?.includes(original) || !host.textContent?.includes(originalB) || state().candidateSet?.setId !== candidateA.setId || state().candidateSet?.generation !== candidateA.setGeneration || state().candidateSet?.baseEntryId !== candidateA.baseEntryId || state().candidateSet?.snapshotSequence !== candidateA.snapshotSequence || state().candidateSet?.rejectedBranchIds.length !== 0 || state().candidateSet?.branches[0]?.text !== original || state().candidateSet?.branches[1]?.text !== originalB) throw new Error('focus_b_changed_identity_or_outputs');
    }
    button('Reject Branch 1')?.click();
    await waitFor('rejection_missing', () => state().candidateSet?.rejectedBranchIds.includes(candidateA.branchId) === true && !!button('Edit a copy of Branch 1'));
    button('Edit a copy of Branch 1')?.click();
    await waitFor('draft_editor_missing', () => !!host.querySelector('textarea'));
    const textarea = host.querySelector('textarea');
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    if (!textarea || !setter) throw new Error('draft_editor_missing');
    await waitFor('draft_unchanged_control_missing', () => textarea.value === original && button('Keep in panel')?.disabled === true &&
      host.textContent?.includes('No changes to keep. The original remains unchanged.') === true);
    setter.call(textarea, ' \t\n');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await waitFor('draft_blank_control_missing', () => textarea.value === ' \t\n' && button('Keep in panel')?.disabled === true &&
      host.textContent?.includes('A blank draft cannot be kept. Add non-whitespace text or discard it.') === true);
    const exactBytes = 'é'.repeat(32_768);
    if (new TextEncoder().encode(exactBytes).byteLength !== 65_536) throw new Error('draft_boundary_fixture_invalid');
    setter.call(textarea, exactBytes);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await waitFor('draft_exact_boundary_missing', () => textarea.value === exactBytes && button('Keep in panel')?.disabled === false &&
      host.textContent?.includes('65536 / 65,536 UTF-8 bytes.') === true);
    setter.call(textarea, `${exactBytes}é`);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await waitFor('draft_over_limit_rejection_missing', () => textarea.value === exactBytes && button('Keep in panel')?.disabled === false &&
      Array.from(host.querySelectorAll('[role="alert"]')).some((item) => item.textContent === 'Draft exceeds 64 KiB UTF-8. That change was rejected; the last accepted draft and original are unchanged.'));
    if (state().candidateSet?.branches[0]?.text !== original || !host.textContent?.includes(original)) throw new Error('draft_boundary_original_changed');
    setter.call(textarea, draft);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await waitFor('draft_edit_missing', () => textarea.value === draft && button('Keep in panel')?.disabled === false);
    button('Keep in panel')?.click();
    await waitFor('draft_keep_missing', () => host.querySelector('[aria-label="Kept local draft for Branch 1"]')?.textContent === draft);
    if (mode === 'stale-response') {
      const replay: PiCandidateSetEvent = { ...candidateA, branchSequence: 2, state: 'completed',
        setState: 'completed', replay: true, text: original };
      const staleReplays: PiCandidateSetEvent[] = [
        { ...replay, setGeneration: 1 },
        { ...replay, setId: initialCandidate.setId },
      ];
      for (const stale of staleReplays) {
        const before = state();
        const publications: Array<{ previous: ReturnType<typeof state>; current: ReturnType<typeof state> }> = [];
        const unsubscribe = usePiSessionStore.subscribe((current, previous) => { publications.push({ previous, current }); });
        try {
          send('candidate', stale);
          send('candidate', replay);
          await waitFor('stale_response_witness_missing', () => publications.length > 0);
          if (publications.length !== 1 || publications[0].previous !== before || publications[0].current === before ||
              publications[0].current !== state()) throw new Error('stale_response_published');
          await waitFor('stale_response_draft_missing', () => host.querySelector('[aria-label="Kept local draft for Branch 1"]')?.textContent === draft &&
            host.textContent?.includes(original) === true && host.textContent?.includes('Rejected') === true);
          const current = state();
          if (current.candidateSet?.setId !== candidateA.setId || current.candidateSet.generation !== candidateA.setGeneration ||
              current.candidateSet.baseEntryId !== candidateA.baseEntryId || current.candidateSet.snapshotSequence !== candidateA.snapshotSequence ||
              current.candidateSet.branches[0]?.branchId !== candidateA.branchId || current.candidateSet.branches[0]?.text !== original ||
              !current.candidateSet.rejectedBranchIds.includes(candidateA.branchId) || host.textContent?.includes('Draft cleared because')) {
            throw new Error('stale_response_changed_draft_or_source');
          }
        } finally { unsubscribe(); }
      }
    }
    if (mode === 'close') {
      button('Close Pi session panel')?.click();
      await waitFor('close_clear_missing', () => closeCallbacks === 1 && closeRevokes === 1 && state().connection === 'revoked' &&
        !state().capability && !state().snapshot && !state().candidateSet && state().lastReceivedAt === null &&
        !host.querySelector('[aria-label="Kept local draft for Branch 1"]') && !host.textContent?.includes(draft) &&
        !host.textContent?.includes('Draft cleared because') && !!host.querySelector('#pi-pairing-code'));
      const replacement = { ...identity, pairingId: 'fixture-pair-new', pairEpoch: 'fixture-epoch-new' };
      state().setPairing({ ...replacement, capability: 'fixture-new', expiresAt: Date.now() + 60_000, scope: 'visible-branch-and-turn-text' });
      await waitFor('close_replacement_stream_missing', () => streamRequests === 2 && heartbeatRequests === 2);
      const freshSnapshot = { ...snapshot, ...replacement, entries: [{ ...snapshot.entries[0], text: 'fresh synthetic input' }] };
      send('snapshot', freshSnapshot);
      await waitFor('close_replacement_snapshot_missing', () => state().connection === 'connected' && host.textContent?.includes('fresh synthetic input') === true);
      const freshCandidate = { ...candidate('fresh-branch', 0), ...replacement, setId: 'fresh-set' };
      send('candidate', freshCandidate);
      send('candidate', { ...freshCandidate, branchSequence: 1, state: 'streaming', delta: 'fresh synthetic output' });
      send('candidate', { ...freshCandidate, branchSequence: 2, state: 'completed', setState: 'completed' });
      await waitFor('close_replacement_output_missing', () => state().candidateSet?.branches[0]?.text === 'fresh synthetic output' && host.textContent?.includes('fresh synthetic output') === true);
      if (host.textContent?.includes(draft) || host.querySelector('[aria-label="Kept local draft for Branch 1"]') || host.textContent?.includes('Draft cleared because') || closeCallbacks !== 1 || closeRevokes !== 1) throw new Error('close_stale_draft_returned');
    } else {
    button('Edit draft')?.click();
    await waitFor('draft_reopen_missing', () => host.querySelector('textarea')?.value === draft);
    if (state().candidateSet?.branches[0]?.text !== original || !state().candidateSet?.rejectedBranchIds.includes(candidateA.branchId) ||
        !host.textContent?.includes(original) || !host.textContent?.includes('Rejected')) throw new Error('original_or_rejection_changed');
    button('Discard draft')?.click();
    await waitFor('draft_discard_missing', () => !host.querySelector('textarea') &&
      !host.querySelector('[aria-label="Kept local draft for Branch 1"]') && !!button('Edit a copy of Branch 1'));
    if (state().candidateSet?.setId !== candidateA.setId || state().candidateSet?.generation !== candidateA.setGeneration ||
        state().candidateSet?.branches[0]?.branchId !== candidateA.branchId || state().candidateSet?.branches[0]?.text !== original ||
        !state().candidateSet?.rejectedBranchIds.includes(candidateA.branchId) || !host.textContent?.includes(original) ||
        !host.textContent?.includes('Rejected')) throw new Error('discard_changed_original_or_rejection');
    button('Edit a copy of Branch 1')?.click();
    await waitFor('fresh_copy_missing', () => host.querySelector('textarea')?.value === original);
    send('snapshot', { ...snapshot, sequence: 9 });
    await waitFor('draft_invalidation_missing', () => state().snapshot?.sequence === 9 && state().candidateSet === null &&
      !host.querySelector('textarea') && !host.querySelector('[aria-label="Local draft for Branch 1"]') &&
      host.textContent?.includes('Draft cleared because') === true);
    }
  } finally {
    tearingDown = true;
    try { root.unmount(); } finally {
      try { stream?.close(); } catch { /* It may already be closed. */ }
      state().clearPairing();
      host.remove();
      window.fetch = originalFetch;
    }
  }
  if (streamRequests !== (mode === 'close' ? 2 : 1) || heartbeatRequests !== (mode === 'close' ? 2 : 1) || revokeRequests !== 1 || closeRevokes !== (mode === 'close' ? 1 : 0) || closeCallbacks !== (mode === 'close' ? 1 : 0) || unexpectedRequests !== 0) throw new Error('request_counts');
  if (window.fetch !== originalFetch || host.isConnected || state().capability || state().snapshot || state().candidateSet || state().connection !== 'unpaired') throw new Error('teardown');
}
