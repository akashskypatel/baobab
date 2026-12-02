import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ReactFlowProvider } from '@xyflow/react';
import { GitBranch, List, Search, X, ChevronUp, ChevronDown, FlaskConical } from 'lucide-react';
import { TreeView } from '../tree/TreeView';
import { NodeDetailPanel } from '../tree/NodeDetailPanel';
import { MultiSelectPanel } from '../tree/MultiSelectPanel';
import { WelcomeScreen } from '../tree/WelcomeScreen';
import { ThreadView } from '../thread/ThreadView';
import { ResearchView } from '../research/ResearchView';
import { ResearchConfigModal } from '../research/ResearchConfigModal';
import { ChatInput } from '../chat/ChatInput';
import { DuplicateEditModal } from '../tree/DuplicateEditModal';
import { ManualNodeModal } from '../tree/ManualNodeModal';
import { TagInput } from '../shared/TagInput';
import { ProjectAssignDropdown } from '../shared/ProjectAssignDropdown';
import { useTreeStore } from '../../store/useTreeStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import { useSearchStore } from '../../store/useSearchStore';
import { useResearchStore } from '../../store/useResearchStore';
import { usePiSessionStore } from '../../store/usePiSessionStore';
import {
  discardConversationEnrollment,
  enrollConversationResource,
  reconcileConversationEnrollment,
  retryPendingConversationEnrollmentActivation,
  type ConversationEnrollmentDiscardResult,
  type ConversationEnrollmentReconciliationResult,
  type ConversationEnrollmentResult,
  type PendingEnrollmentActivationRetryResult,
} from '../../api/conversationEnrollment';
import { recoverOrphanedResearchRuns } from '../../agents/research/researchRunner';
import { getConversationCost, formatCost, formatTokenCount } from '../../lib/pricing';
import { abbreviateModelName } from '../../lib/models';

type ConversationEnrollmentUiResult = ConversationEnrollmentResult | ConversationEnrollmentReconciliationResult |
  ConversationEnrollmentDiscardResult | PendingEnrollmentActivationRetryResult;
type ConversationEnrollmentFeedback =
  | { conversationId: string; result: ConversationEnrollmentUiResult }
  | { conversationId: string; error: true };

function conversationEnrollmentMessage(result: ConversationEnrollmentUiResult): string {
  switch (result.kind) {
    case 'active': return 'This conversation is linked to a Pi resource. This does not change visible-text sharing.';
    case 'pending': return result.retryAvailable
      ? 'The server reports pending. The original Pi pairing is connected, so you can retry activation.'
      : 'The server reports pending. Activation retry is unavailable because the original pairing is not connected.';
    case 'terminal-awaiting-explicit-discard':
    case 'terminal-preserved': return `The server verified this proof as ${result.status}. You can explicitly discard the local proof.`;
    case 'reserved-without-proof': return 'An enrollment response was lost before proof was saved. No request was retried; you can discard this local reservation.';
    case 'attempt-already-exists': return result.state === 'reserved'
      ? 'A local enrollment reservation already exists. Check status or discard the reservation explicitly.'
      : 'A local proof is saved. Check status to continue recovery.';
    case 'already-enrolled': return 'This conversation already has a local resource capability.';
    case 'challenge-unknown': return 'The challenge result is unknown. No issue request was retried.';
    case 'issuance-unknown': return 'The issue result is unknown. The local reservation was kept; no issue retry occurred.';
    case 'activation-unknown': return 'Activation may have completed. The proof remains saved; check status before retrying.';
    case 'proof-stored-awaiting-activation': return 'The proof is saved. The pairing changed, so activation was not sent.';
    case 'proof-storage-unknown':
    case 'proof-storage-failed': return 'The proof could not be confirmed in local storage. Activation was not sent.';
    case 'no-local-attempt': return 'There is no local enrollment to recover.';
    case 'no-pending-proof': return 'There is no saved pending proof to activate.';
    case 'pair-not-connected': return 'Connect the Pi session before enrolling this conversation.';
    case 'pair-not-current': return 'Activation retry is unavailable because the original pairing is not connected.';
    case 'context-changed':
    case 'reserved-context-changed': return 'The conversation or Pi pairing changed. No further request was sent.';
    case 'pending-preserved': return 'The server still reports pending. The proof remains saved.';
    case 'active-preserved': return 'The server reports active. The local proof was kept for reconciliation.';
    case 'reserved-discarded': return 'The local reservation was discarded. No server issue retry occurred.';
    case 'terminal-discarded': return 'The verified terminal local proof was discarded.';
    case 'operation-in-progress': return 'An enrollment action is already in progress.';
    case 'promotion-conflict':
    case 'discard-conflict': return 'The local enrollment changed. Check status again before taking another action.';
    case 'promotion-unknown': return 'The local activation update is uncertain. Check status to recover.';
    case 'status-unknown': return 'The enrollment status is unknown. The local proof was kept.';
    case 'local-state-unavailable':
    case 'local-state-unknown': return 'Local enrollment state could not be read. No new request was sent.';
    case 'reservation-unavailable': return 'A local reservation could not be created. No issue request was sent.';
    case 'invalid-action': return 'The enrollment action is invalid.';
    default: return 'Enrollment could not continue. No secret was exposed.';
  }
}

export function ConversationView() {
  const { conversationId } = useParams<{ conversationId: string }>();
  const navigate = useNavigate();
  const activeConversationIdRef = useRef(conversationId);
  activeConversationIdRef.current = conversationId;
  const [loading, setLoading] = useState(true);
  const [showChatSearch, setShowChatSearch] = useState(false);
  const [duplicateModalNodeId, setDuplicateModalNodeId] = useState<string | null>(null);
  const [createChildParentId, setCreateChildParentId] = useState<string | null>(null);
  const [researchModalNodeId, setResearchModalNodeId] = useState<string | null>(null);
  const chatSearchRef = useRef<HTMLInputElement>(null);
  const enrollmentBusyIds = useRef(new Set<string>());
  const [enrollmentBusyId, setEnrollmentBusyId] = useState<string | null>(null);
  const [enrollmentFeedback, setEnrollmentFeedback] = useState<ConversationEnrollmentFeedback | null>(null);
  const [enrollmentConsentBinding, setEnrollmentConsentBinding] = useState<{
    conversationId: string;
    pairingId: string;
    pairEpoch: string;
  } | null>(null);
  const [enrollmentConsentChecked, setEnrollmentConsentChecked] = useState(false);
  const enrollmentDialogRef = useRef<HTMLDialogElement>(null);
  const piConnection = usePiSessionStore((state) => state.connection);
  const piHasCapability = usePiSessionStore((state) => !!state.capability);
  const piPairingId = usePiSessionStore((state) => state.pairingId);
  const piPairEpoch = usePiSessionStore((state) => state.pairEpoch);

  const selectedNodeId = useTreeStore((s) => s.selectedNodeId);
  const currentConversation = useTreeStore((s) => s.currentConversation);
  const isRouteConversationCurrent = !!conversationId && currentConversation?.id === conversationId;
  const conversations = useTreeStore((s) => s.conversations);
  const viewMode = useTreeStore((s) => s.viewMode);
  const setViewMode = useTreeStore((s) => s.setViewMode);
  const addTag = useTreeStore((s) => s.addTag);
  const removeTag = useTreeStore((s) => s.removeTag);
  const replyTargetNodeId = useTreeStore((s) => s.replyTargetNodeId);
  const nodes = useTreeStore((s) => s.nodes);
  const selectNode = useTreeStore((s) => s.selectNode);
  const multiSelectIds = useTreeStore((s) => s.multiSelectIds);

  const enrollmentResult = enrollmentFeedback && 'result' in enrollmentFeedback &&
      enrollmentFeedback.conversationId === conversationId && currentConversation?.id === conversationId
    ? enrollmentFeedback.result
    : null;
  const enrollmentActionError = !!enrollmentFeedback && 'error' in enrollmentFeedback &&
    enrollmentFeedback.conversationId === conversationId && currentConversation?.id === conversationId;
  const enrollmentConsentIsCurrent = !!enrollmentConsentBinding &&
    enrollmentConsentBinding.conversationId === conversationId &&
    isRouteConversationCurrent && piConnection === 'connected' && piHasCapability &&
    piPairingId === enrollmentConsentBinding.pairingId && piPairEpoch === enrollmentConsentBinding.pairEpoch;

  useEffect(() => {
    setEnrollmentFeedback(null);
    setEnrollmentConsentBinding(null);
    setEnrollmentConsentChecked(false);
  }, [conversationId]);

  useEffect(() => {
    if (enrollmentConsentBinding && !enrollmentConsentIsCurrent) {
      setEnrollmentConsentBinding(null);
      setEnrollmentConsentChecked(false);
    }
  }, [enrollmentConsentBinding, enrollmentConsentIsCurrent]);

  useEffect(() => {
    const dialog = enrollmentDialogRef.current;
    if (!dialog) return;
    if (enrollmentConsentIsCurrent && !dialog.open) dialog.showModal();
    else if (!enrollmentConsentIsCurrent && dialog.open) dialog.close();
  }, [enrollmentConsentIsCurrent]);

  const performEnrollmentAction = async (
    targetConversationId: string,
    operation: () => Promise<ConversationEnrollmentUiResult>,
  ) => {
    if (enrollmentBusyIds.current.has(targetConversationId)) return;
    enrollmentBusyIds.current.add(targetConversationId);
    setEnrollmentBusyId(targetConversationId);
    setEnrollmentFeedback((current) => current?.conversationId === targetConversationId ? null : current);
    try {
      const result = await operation();
      if (activeConversationIdRef.current === targetConversationId &&
          useTreeStore.getState().currentConversation?.id === targetConversationId) {
        setEnrollmentFeedback({ conversationId: targetConversationId, result });
      }
    } catch {
      if (activeConversationIdRef.current === targetConversationId) {
        setEnrollmentFeedback({ conversationId: targetConversationId, error: true });
      }
    } finally {
      enrollmentBusyIds.current.delete(targetConversationId);
      setEnrollmentBusyId((current) => current === targetConversationId ? null : current);
    }
  };

  const openEnrollmentConsent = () => {
    if (!isRouteConversationCurrent || !currentConversation) return;
    const pair = usePiSessionStore.getState();
    if (pair.connection !== 'connected' || !pair.capability || !pair.pairingId || !pair.pairEpoch) {
      setEnrollmentFeedback({ conversationId: currentConversation.id, result: { kind: 'pair-not-connected' } });
      return;
    }
    setEnrollmentConsentChecked(false);
    setEnrollmentConsentBinding({
      conversationId: currentConversation.id,
      pairingId: pair.pairingId,
      pairEpoch: pair.pairEpoch,
    });
  };

  const runEnrollment = () => {
    const binding = enrollmentConsentBinding;
    const pair = usePiSessionStore.getState();
    if (!binding || !enrollmentConsentChecked || !isRouteConversationCurrent || !currentConversation ||
        binding.conversationId !== currentConversation.id || binding.conversationId !== conversationId ||
        pair.connection !== 'connected' || !pair.capability || pair.pairingId !== binding.pairingId || pair.pairEpoch !== binding.pairEpoch) {
      setEnrollmentConsentBinding(null);
      setEnrollmentConsentChecked(false);
      if (currentConversation && activeConversationIdRef.current === currentConversation.id) {
        setEnrollmentFeedback({ conversationId: currentConversation.id, result: { kind: 'context-changed' } });
      }
      return;
    }
    const targetConversationId = binding.conversationId;
    setEnrollmentConsentBinding(null);
    setEnrollmentConsentChecked(false);
    void performEnrollmentAction(targetConversationId, () => enrollConversationResource({
      conversationId: targetConversationId,
      enrollmentConsentVersion: 1,
    }));
  };

  const checkEnrollmentStatus = () => {
    if (!isRouteConversationCurrent || !currentConversation) return;
    const targetConversationId = currentConversation.id;
    void performEnrollmentAction(targetConversationId, () => reconcileConversationEnrollment(targetConversationId));
  };

  const retryEnrollmentActivation = () => {
    if (!isRouteConversationCurrent || !currentConversation || enrollmentResult?.kind !== 'pending' || !enrollmentResult.retryAvailable) return;
    const targetConversationId = currentConversation.id;
    void performEnrollmentAction(targetConversationId, () => retryPendingConversationEnrollmentActivation(targetConversationId));
  };

  const discardEnrollment = () => {
    if (!isRouteConversationCurrent || !currentConversation || !enrollmentResult ||
        (enrollmentResult.kind !== 'reserved-without-proof' && enrollmentResult.kind !== 'terminal-awaiting-explicit-discard' &&
          enrollmentResult.kind !== 'terminal-preserved')) return;
    const targetConversationId = currentConversation.id;
    void performEnrollmentAction(targetConversationId, () => discardConversationEnrollment(targetConversationId));
  };

  const customPricing = useSettingsStore((s) => s.customPricing);

  const researchRuns = useResearchStore((s) => s.runs);
  const hasActiveResearchRun = useResearchStore((s) =>
    s.runs.some(r => r.status === 'planning' || r.status === 'researching' || r.status === 'synthesizing')
  );

  const chatQuery = useSearchStore((s) => s.chatQuery);
  const chatResults = useSearchStore((s) => s.chatResults);
  const currentResultIndex = useSearchStore((s) => s.currentResultIndex);

  const allTags = useMemo(() => useTreeStore.getState().getAllTags(), [conversations]);

  const searchMatchIds = useMemo(() => useSearchStore.getState().getMatchingNodeIds(), [chatResults]);

  // Check if conversation has any user messages (for welcome screen)
  const hasUserMessages = useTreeStore((s) =>
    Object.values(s.nodes).some(n => n.role === 'user')
  );

  // Check if replying mid-thread would create a branch
  const replyTargetHasChildren = useTreeStore((s) =>
    s.replyTargetNodeId ? (s.nodes[s.replyTargetNodeId]?.childIds.length ?? 0) > 0 : false
  );
  const isMidThreadReply = viewMode === 'thread' && replyTargetHasChildren;

  // Stable fingerprint: only changes when token usage data changes, not during streaming
  const tokenUsageFingerprint = useTreeStore((s) => {
    let hash = 0;
    for (const node of Object.values(s.nodes)) {
      if (node.tokenUsage) {
        hash += node.tokenUsage.inputTokens + node.tokenUsage.outputTokens;
      }
    }
    return hash;
  });

  const conversationCost = useMemo(() => {
    const currentNodes = useTreeStore.getState().nodes;
    return getConversationCost(currentNodes, customPricing);
  }, [tokenUsageFingerprint, customPricing]);

  // Ctrl+F to open per-chat search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();
        setShowChatSearch(true);
        setTimeout(() => chatSearchRef.current?.focus(), 0);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Listen for duplicate-edit-modal events (from TreeView, ThreadView, NodeDetailPanel)
  useEffect(() => {
    const handler = (e: Event) => {
      const nodeId = (e as CustomEvent).detail?.nodeId;
      if (nodeId) setDuplicateModalNodeId(nodeId);
    };
    window.addEventListener('duplicate-edit-modal', handler);
    return () => window.removeEventListener('duplicate-edit-modal', handler);
  }, []);

  // Listen for create-child-modal events
  useEffect(() => {
    const handler = (e: Event) => {
      const nodeId = (e as CustomEvent).detail?.nodeId;
      if (nodeId) setCreateChildParentId(nodeId);
    };
    window.addEventListener('create-child-modal', handler);
    return () => window.removeEventListener('create-child-modal', handler);
  }, []);

  // Listen for research-config-modal events
  useEffect(() => {
    const handler = (e: Event) => {
      const nodeId = (e as CustomEvent).detail?.nodeId;
      if (nodeId) setResearchModalNodeId(nodeId);
    };
    window.addEventListener('research-config-modal', handler);
    return () => window.removeEventListener('research-config-modal', handler);
  }, []);

  // Navigate to current result
  useEffect(() => {
    if (chatResults.length > 0 && chatResults[currentResultIndex]) {
      selectNode(chatResults[currentResultIndex].node.id);
    }
  }, [currentResultIndex, chatResults, selectNode]);

  const handleChatSearchChange = useCallback((value: string) => {
    useSearchStore.getState().setChatQuery(value);
    if (value.trim()) {
      useSearchStore.getState().executeChatSearch(nodes);
    }
  }, [nodes]);

  const closeChatSearch = useCallback(() => {
    setShowChatSearch(false);
    useSearchStore.getState().clearChatSearch();
  }, []);

  useEffect(() => {
    if (!conversationId) {
      navigate('/', { replace: true });
      return;
    }

    const init = async () => {
      const state = useTreeStore.getState();
      if (state.currentConversation?.id !== conversationId) {
        setLoading(true);
        await useTreeStore.getState().loadConversation(conversationId);
        const newState = useTreeStore.getState();
        if (!newState.currentConversation || newState.currentConversation.id !== conversationId) {
          navigate('/', { replace: true });
          return;
        }
      }

      // Load research runs
      await useResearchStore.getState().loadRuns(conversationId);
      await recoverOrphanedResearchRuns();

      setLoading(false);
    };
    init();
  }, [conversationId, navigate]);

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-[var(--color-accent)] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <ReactFlowProvider>
      <div className="flex-1 flex flex-col min-h-0">
        {/* Conversation header with tags and view toggle */}
        {currentConversation && (
          <div className="flex items-center gap-3 px-4 py-2 border-b border-[var(--color-border-soft)] bg-[var(--color-bg)]">
            <ProjectAssignDropdown
              conversationId={currentConversation.id}
              currentProjectId={currentConversation.projectId}
            />
            <TagInput
              tags={currentConversation.tags || []}
              allTags={allTags}
              onAdd={(tag) => addTag(currentConversation.id, tag)}
              onRemove={(tag) => removeTag(currentConversation.id, tag)}
            />

            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                onClick={openEnrollmentConsent}
                disabled={!isRouteConversationCurrent || piConnection !== 'connected' || !piHasCapability || !piPairingId || !piPairEpoch || enrollmentBusyId === currentConversation.id}
                className="rounded-lg bg-[var(--color-accent)] px-3 py-1.5 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                title="Create a separate capability for this conversation"
              >
                {enrollmentBusyId === currentConversation.id ? 'Working…' : 'Enroll conversation'}
              </button>
              <button
                type="button"
                onClick={checkEnrollmentStatus}
                disabled={!isRouteConversationCurrent || enrollmentBusyId === currentConversation.id}
                className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-xs text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-secondary)] disabled:opacity-50"
              >
                Check status
              </button>
              {conversationCost.nodeCount > 0 && (
                <div className="relative group">
                  <span className="text-[11px] text-[var(--color-text-muted)] tabular-nums cursor-default">
                    {conversationCost.isAllOllama
                      ? `Free · ${formatTokenCount(conversationCost.totalInputTokens + conversationCost.totalOutputTokens)} tokens`
                      : conversationCost.totalCost !== null
                        ? `${conversationCost.hasApproximatePricing ? '~' : ''}${formatCost(conversationCost.totalCost)}${conversationCost.hasPricingGaps ? '+' : ''} · ${formatTokenCount(conversationCost.totalInputTokens + conversationCost.totalOutputTokens)} tokens`
                        : `${formatTokenCount(conversationCost.totalInputTokens + conversationCost.totalOutputTokens)} tokens`
                    }
                  </span>
                  {Object.keys(conversationCost.costByModel).length > 1 && (
                    <div className="absolute right-0 top-full mt-1 hidden group-hover:block z-50 min-w-[200px] rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] shadow-lg p-2">
                      {Object.entries(conversationCost.costByModel)
                        .sort(([, a], [, b]) => b.cost - a.cost)
                        .map(([modelId, entry]) => (
                          <div key={modelId} className="flex items-center justify-between gap-4 py-0.5 text-[11px] tabular-nums">
                            <span className="text-[var(--color-text-muted)] truncate">{abbreviateModelName(modelId)}</span>
                            <span className="text-[var(--color-text)] whitespace-nowrap">
                              {entry.hasApproximatePricing ? '~' : ''}{formatCost(entry.cost)} · {entry.messageCount} msg{entry.messageCount !== 1 ? 's' : ''}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}
              <button
                onClick={() => {
                  setShowChatSearch(!showChatSearch);
                  if (!showChatSearch) {
                    setTimeout(() => chatSearchRef.current?.focus(), 0);
                  } else {
                    closeChatSearch();
                  }
                }}
                className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                  showChatSearch
                    ? 'text-[var(--color-accent)] bg-[var(--color-accent)]/10'
                    : 'text-[var(--color-text-muted)] hover:bg-[var(--color-bg-secondary)]'
                }`}
                title="Search in conversation (Ctrl+F)"
              >
                <Search size={14} />
              </button>

              <div className="flex items-center gap-1 bg-[var(--color-bg-secondary)] rounded-lg p-0.5">
                <button
                  onClick={() => setViewMode('tree')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    viewMode === 'tree'
                      ? 'bg-[var(--color-card)] text-[var(--color-text)] shadow-sm'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                  }`}
                  title="Tree view"
                >
                  <GitBranch size={12} />
                  Tree
                </button>
                <button
                  onClick={() => setViewMode('thread')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    viewMode === 'thread'
                      ? 'bg-[var(--color-card)] text-[var(--color-text)] shadow-sm'
                      : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                  }`}
                  title="Thread view"
                >
                  <List size={12} />
                  Thread
                </button>
                <button
                  onClick={() => setViewMode('research')}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    viewMode === 'research'
                      ? 'bg-[var(--color-card)] text-[var(--color-text)] shadow-sm'
                      : hasActiveResearchRun
                        ? 'text-emerald-500 hover:text-[var(--color-text)]'
                        : researchRuns.length > 0
                          ? 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
                          : 'text-[var(--color-text-muted)] opacity-50 hover:text-[var(--color-text)] hover:opacity-100'
                  }`}
                  title="Research"
                >
                  <FlaskConical size={12} className={hasActiveResearchRun ? 'animate-pulse' : ''} />
                  Research
                </button>
              </div>
            </div>
          </div>
        )}

        {currentConversation && (enrollmentResult || enrollmentActionError) && (
          <div
            role={enrollmentActionError ? 'alert' : 'status'}
            aria-live={enrollmentActionError ? 'assertive' : 'polite'}
            className="flex flex-wrap items-center gap-2 border-b border-[var(--color-border-soft)] bg-[var(--color-bg-secondary)] px-4 py-2 text-xs text-[var(--color-text-secondary)]"
          >
            <span className="min-w-0 flex-1">
              {enrollmentActionError
                ? 'Enrollment could not be completed. Saved recovery data was kept.'
                : enrollmentResult ? conversationEnrollmentMessage(enrollmentResult) : ''}
            </span>
            {enrollmentResult?.kind === 'pending' && enrollmentResult.retryAvailable && (
              <button type="button" onClick={retryEnrollmentActivation} disabled={enrollmentBusyId === currentConversation.id}
                className="rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 py-1 text-xs hover:bg-[var(--color-bg-hover)] disabled:opacity-50">
                Retry activation
              </button>
            )}
            {(enrollmentResult?.kind === 'reserved-without-proof' || enrollmentResult?.kind === 'terminal-awaiting-explicit-discard' || enrollmentResult?.kind === 'terminal-preserved') && (
              <button type="button" onClick={discardEnrollment} disabled={enrollmentBusyId === currentConversation.id}
                className="rounded-md border border-[var(--color-border)] bg-[var(--color-card)] px-2.5 py-1 text-xs hover:bg-[var(--color-bg-hover)] disabled:opacity-50">
                Discard local enrollment
              </button>
            )}
          </div>
        )}

        {/* Per-chat search bar */}
        {showChatSearch && (
          <div className="flex items-center gap-2 px-4 py-2 border-b border-[var(--color-border-soft)] bg-[var(--color-bg-secondary)]">
            <Search size={14} className="text-[var(--color-text-muted)] shrink-0" />
            <input
              ref={chatSearchRef}
              value={chatQuery}
              onChange={(e) => handleChatSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (e.shiftKey) useSearchStore.getState().prevResult();
                  else useSearchStore.getState().nextResult();
                } else if (e.key === 'Escape') {
                  closeChatSearch();
                }
              }}
              placeholder="Search in this conversation…"
              className="flex-1 bg-transparent text-sm text-[var(--color-text)] placeholder-[var(--color-placeholder)] focus:outline-none"
            />
            {chatResults.length > 0 && (
              <div className="flex items-center gap-1">
                <span className="text-xs text-[var(--color-text-muted)]">
                  {currentResultIndex + 1} of {chatResults.length}
                </span>
                <button onClick={() => useSearchStore.getState().prevResult()} className="w-6 h-6 rounded flex items-center justify-center text-[var(--color-text-muted)] hover:bg-[var(--color-border)] transition-colors">
                  <ChevronUp size={14} />
                </button>
                <button onClick={() => useSearchStore.getState().nextResult()} className="w-6 h-6 rounded flex items-center justify-center text-[var(--color-text-muted)] hover:bg-[var(--color-border)] transition-colors">
                  <ChevronDown size={14} />
                </button>
              </div>
            )}
            <button
              onClick={closeChatSearch}
              className="text-[var(--color-text-muted)] hover:text-[var(--color-text)] transition-colors"
            >
              <X size={14} />
            </button>
          </div>
        )}

        <div className="flex-1 flex min-h-0">
          {!hasUserMessages ? (
            <WelcomeScreen />
          ) : viewMode === 'tree' ? (
            <>
              <TreeView searchMatchIds={searchMatchIds} />
              {multiSelectIds.length === 2 ? (
                <MultiSelectPanel />
              ) : selectedNodeId ? (
                <NodeDetailPanel />
              ) : null}
            </>
          ) : viewMode === 'research' ? (
            <ResearchView />
          ) : (
            <ThreadView searchMatchIds={searchMatchIds} />
          )}
        </div>
      </div>
      {viewMode !== 'research' && <ChatInput isMidThreadReply={isMidThreadReply} />}

      {duplicateModalNodeId && (
        <DuplicateEditModal
          nodeId={duplicateModalNodeId}
          onClose={() => setDuplicateModalNodeId(null)}
        />
      )}

      {createChildParentId && (
        <ManualNodeModal
          parentNodeId={createChildParentId}
          onClose={() => setCreateChildParentId(null)}
        />
      )}

      {researchModalNodeId && (
        <ResearchConfigModal
          triggerNodeId={researchModalNodeId}
          initialMode="tree-search"
          onClose={() => setResearchModalNodeId(null)}
        />
      )}

      {enrollmentConsentBinding && currentConversation && (
        <dialog
          ref={enrollmentDialogRef}
          aria-labelledby="conversation-enrollment-title"
          onCancel={() => {
            setEnrollmentConsentBinding(null);
            setEnrollmentConsentChecked(false);
          }}
          onClose={() => {
            setEnrollmentConsentBinding(null);
            setEnrollmentConsentChecked(false);
          }}
          className="m-auto w-full max-w-lg rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-0 text-[var(--color-text)] shadow-xl backdrop:bg-black/40"
        >
          <div className="border-b border-[var(--color-border)] px-5 py-4">
            <h2 id="conversation-enrollment-title" className="text-base font-semibold">
              Enroll this conversation?
            </h2>
          </div>
          <div className="space-y-3 px-5 py-4 text-sm text-[var(--color-text-secondary)]">
            <p>
              Create one resource capability for <span className="font-medium text-[var(--color-text)]">{currentConversation.title}</span> and this connected Pi pairing.
            </p>
            <p>
              This is separate from the Pi panel’s visible-text sharing consent. It does not grant project membership or a named identity.
            </p>
            <p className="text-xs text-[var(--color-text-muted)]">
              The capability stays in this browser for this conversation and is omitted from conversation exports. It will not be shown after creation.
            </p>
            <label className="flex items-start gap-2 rounded-lg border border-[var(--color-border)] p-3 text-[var(--color-text)]">
              <input
                type="checkbox"
                checked={enrollmentConsentChecked}
                onChange={(event) => setEnrollmentConsentChecked(event.target.checked)}
                className="mt-0.5 accent-[var(--color-accent)]"
              />
              <span>I explicitly approve enrolling this conversation (consent version 1).</span>
            </label>
          </div>
          <div className="flex justify-end gap-2 border-t border-[var(--color-border)] px-5 py-4">
            <button
              type="button"
              onClick={() => {
                setEnrollmentConsentBinding(null);
                setEnrollmentConsentChecked(false);
              }}
              className="rounded-lg px-3 py-2 text-sm text-[var(--color-text-muted)] hover:bg-[var(--color-bg-secondary)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={runEnrollment}
              disabled={!enrollmentConsentIsCurrent || !enrollmentConsentChecked || enrollmentBusyIds.current.has(currentConversation.id)}
              className="rounded-lg bg-[var(--color-accent)] px-3 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
            >
              Create capability
            </button>
          </div>
        </dialog>
      )}
    </ReactFlowProvider>
  );
}
