# Documentation ticket assessment: command/version and licensing evidence

## Public command trace: `/baobab status`

- Command registration: `pi-baobab/src/extension.ts` registers root command `baobab`; the `status` subcommand calls `reportStatus(ctx)` and notifies the user. The command is documented in `pi-baobab/docs/INTERFACE.md` as read-only status/capability reporting. `pi-baobab/src/extension.ts` defines capability report format v1 and adapter-interface revision v1; no command-specific interface version is declared.
- Package identity: `pi-baobab/package.json` declares extension package version `0.1.0` and peer dependency `@earendil-works/pi-coding-agent` `^1.6.1`. It does not declare a distinct command/interface version.
- Evidence locator: SRS §21.4 status formatter/source-handler record plus `pi-baobab/docs/INTERFACE.md` § capability report; the receipt names and check limitations are in the §21.4 summary. This is distinct from live Pi runtime evidence. Capability output labels report-format and adapter-interface revisions separately; configured origin/model are target metadata, endpoint/model identity and engine support remain unknown. No live Pi/backend/model operation is established by the formatter/status check.
- Follow-up under existing `tickets/docs/index.md`: document `/baobab status` syntax, package version, report-format revision, adapter-interface revision, supported Pi peer range and exact evidence locator together; explicitly state each version's scope and unknown live endpoint/model identity. Trigger a doc update when any command contract or report/interface revision changes.

## License/redistribution decision evidence

- `docs/index.md` states “Baobab is released under the MIT License”; `docs/_config.yml` repeats that claim.
- The inspected `pi-baobab/package.json` has no `license` field. No root `LICENSE`/`COPYING`/`NOTICE` file was found through the repository file listing. This is an evidence gap, not a conclusion about legal status or rights.
- SRS §25 lists Baobab licensing as an open condition requiring confirmation of redistribution/modification rights; ARC-015 dependency licenses remain Not Assessed in the baseline.
- Owner/action: repository maintainer and legal/licensing owner must reconcile authoritative license grant, copyright holders, third-party notices/dependency obligations, package metadata and documentation. Redistribution rights are unconfirmed pending repository maintainer/owner review; release documentation should preserve that uncertainty until authoritative evidence is recorded. Do not infer a license from website wording or package name.

No legal conclusion or advice is made here; this records repository evidence gaps only. No package/source edit or SRS status change.
