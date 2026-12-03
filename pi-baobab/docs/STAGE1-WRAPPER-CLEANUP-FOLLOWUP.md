# Stage 1 wrapper cleanup follow-up proposal

Status: static review proposal only; the reviewed wrapper and its receipts remain untouched.

## Finding

The live wrapper's cleanup inventory calls `container ls --format '{{.ID}}'` without `--no-trunc`, then compares the returned short ID to `$containerId` captured from `container inspect`, which is the full 64-character ID. The cleanup owner check can therefore fail even when both values name the same container. This is a source-grounded explanation consistent with the observed `compose_cleanup_unconfirmed`; it is not claimed as proven sole cause. The external wrapper receipt records cleanup failure and must remain unchanged.

## Minimal patch shape for a separately reserved change

Add `--no-trunc` to project and exact-name container inventories used for ownership/postchecks:

```powershell
docker --context desktop-linux container ls --all --no-trunc --filter "label=com.docker.compose.project=$project" --format '{{.ID}}'
docker --context desktop-linux container ls --all --no-trunc --filter "name=^/$container$" --format '{{.ID}}'
```

Parse each nonempty output line into an ID list. Compare the single exact-name full ID to the full ID observed from the owned container inspect. Keep project-wide inventory separately checked: every listed container must have the exact task project/service labels and pinned image before any task-scoped teardown. No broad `--remove-orphans`, retry, Compose-wide cleanup, or prune is proposed.

Post-stop and post-remove checks should use successful list queries; empty output means absent only when the command exit is zero. Verify project container, exact container name, project network, project volumes, exact anonymous dependency volume, and port separately. Leave evidence receipts immutable.

## Verification proposal

After a separate implementation review and source pin, use a disposable local test harness or a future Stage 1 run with an exact owned test container to demonstrate:

1. `container ls` full ID matches `container inspect` full ID.
2. A similarly prefixed unrelated container is not selected by the anchored exact-name filter.
3. A short ID cannot satisfy the full-ID comparison.
4. Teardown proceeds only for the full ID after labels/image match; independent postchecks report absence.

This note does not authorize changing the committed wrapper, rerunning Pi/API checks, removing any current evidence/resource, or promoting the Stage 1 result.
