export interface FeedbackIdentity {
  readonly scope: string;
  readonly recordId: string;
  readonly branchId: string;
  readonly subjectRevision: string;
}

/** Consent labels are local historical facts, not a shared policy or authorization decision. */
export interface FeedbackRevision extends FeedbackIdentity {
  readonly revisionId: string;
  readonly previousRevision: string | null;
  readonly author: string;
  readonly signal: string;
  readonly consent: "granted" | "denied" | "revoked";
}

export type FeedbackProjection =
  | { readonly status: "ready"; readonly current: FeedbackRevision; readonly superseded: readonly FeedbackRevision[] }
  | { readonly status: "rejected"; readonly reason: "invalid-history" | "stale-head" | "unresolved-conflict" };

function validText(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(++i);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
    } else if (code >= 0xdc00 && code <= 0xdfff) return false;
  }
  return true;
}

/** Project a complete, already observation-authorized snapshot; no permission is inferred. */
export function projectFeedbackHistory(input: {
  readonly identity: FeedbackIdentity;
  readonly expectedHead: string;
  readonly revisions: readonly FeedbackRevision[];
  readonly conflict: "clear" | "unresolved";
}): FeedbackProjection {
  if (!input || !input.identity || ![input.identity.scope, input.identity.recordId, input.identity.branchId,
    input.identity.subjectRevision, input.expectedHead].every(validText) || !Array.isArray(input.revisions) ||
    input.revisions.length === 0) return { status: "rejected", reason: "invalid-history" };
  const revisions = new Map<string, FeedbackRevision>();
  const children = new Map<string, FeedbackRevision>();
  let genesis: FeedbackRevision | undefined;
  for (let index = 0; index < input.revisions.length; index += 1) {
    if (!Object.prototype.hasOwnProperty.call(input.revisions, index)) return { status: "rejected", reason: "invalid-history" };
    const revision = input.revisions[index];
    if (!revision || revision.scope !== input.identity.scope || revision.recordId !== input.identity.recordId ||
        revision.branchId !== input.identity.branchId || revision.subjectRevision !== input.identity.subjectRevision ||
        !validText(revision.revisionId) || !validText(revision.author) || !validText(revision.signal) ||
        (revision.previousRevision !== null && !validText(revision.previousRevision)) ||
        !["granted", "denied", "revoked"].includes(revision.consent) || revisions.has(revision.revisionId)) {
      return { status: "rejected", reason: "invalid-history" };
    }
    revisions.set(revision.revisionId, revision);
    if (revision.previousRevision === null) {
      if (genesis) return { status: "rejected", reason: "invalid-history" };
      genesis = revision;
    } else {
      if (children.has(revision.previousRevision)) return { status: "rejected", reason: "invalid-history" };
      children.set(revision.previousRevision, revision);
    }
  }
  if (!genesis) return { status: "rejected", reason: "invalid-history" };
  const ordered: FeedbackRevision[] = [];
  const seen = new Set<string>();
  let cursor: FeedbackRevision | undefined = genesis;
  while (cursor) {
    if (seen.has(cursor.revisionId)) return { status: "rejected", reason: "invalid-history" };
    seen.add(cursor.revisionId);
    ordered.push(cursor);
    cursor = children.get(cursor.revisionId);
  }
  if (ordered.length !== revisions.size) return { status: "rejected", reason: "invalid-history" };
  if (ordered[ordered.length - 1].revisionId !== input.expectedHead) return { status: "rejected", reason: "stale-head" };
  if (input.conflict !== "clear") return { status: "rejected", reason: "unresolved-conflict" };
  const project = (item: FeedbackRevision): FeedbackRevision => ({
    scope: item.scope, recordId: item.recordId, branchId: item.branchId, subjectRevision: item.subjectRevision,
    revisionId: item.revisionId, previousRevision: item.previousRevision,
    author: item.author, signal: item.signal, consent: item.consent,
  });
  return { status: "ready", current: project(ordered[ordered.length - 1]), superseded: ordered.slice(0, -1).map(project) };
}
