# Repository documentation and agent handoffs

Apply this procedure in every session and pass it to subagents before assigning work that produces documentation or evidence.

- Keep durable requirements, design, architecture, user documentation, and reusable instructions in Git. Record proposals as proposals and state their verification limits.
- Keep handoffs, reviews, coordination logs, draft integration packets, run receipts, and one-off execution notes in the Traycer orchestration ledger. The rule applies even when a handoff or review contains a useful technical decision. Extract decisions that still govern implementation into the relevant design or instructional document.
- Before removing a committed procedural document, archive its original committed content in the ledger. Record its original repository path, source commit, digest, and disposition. Distinguish obsolete records from historical evidence and open owner decisions. Preserve active drafts and evidence outside the cleanup scope.
- Update references before removing the file. Use current documentation for technical guidance and a pinned revision and path for historical evidence. Check affected links and the final diff. Keep SRS and verification statuses tied to their evidence.
- If the Traycer artifact directory is unavailable, report that limitation and retain the original until the archive can be verified. Do not commit new procedural notes as a substitute.

In this Traycer task, use the existing `orchestration-ledger/index.md` artifact. See `pi-baobab/docs/DESIGN-CONSTRAINTS.md` for the technical guidance extracted from prior handoffs and reviews.
