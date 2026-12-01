export type LlamaOperation =
  | "streamed_generation"
  | "reasoning_access"
  | "partial_generation"
  | "prefix_continuation"
  | "state_restoration"
  | "guidance_in_context"
  | "parallel_generation"
  | "cache_sharing"
  | "adapter_loading"
  | "cancellation"
  | "tool_execution";

type UnknownCapabilityReport = Readonly<{
  endpointIdentity: string | null;
  modelDigest: string | null;
  operation: LlamaOperation;
  support: "unknown";
  evidenceRef: null;
}>;

type ObservedCapabilityReport = Readonly<{
  endpointIdentity: string;
  modelDigest: string;
  operation: LlamaOperation;
  support: "supported" | "unsupported";
  evidenceRef: string;
}>;

export type CapabilityReport = UnknownCapabilityReport | ObservedCapabilityReport;

type ActiveBinding = Pick<UnknownCapabilityReport, "endpointIdentity" | "modelDigest">;

export function evaluateLlamaCapability(
  operation: LlamaOperation,
  active: ActiveBinding | null,
  observation: CapabilityReport | null,
): { report: CapabilityReport; allowed: boolean; limitation: string | null } {
  const endpointIdentity = active?.endpointIdentity?.trim() ? active.endpointIdentity : null;
  const digest = active?.modelDigest;
  const modelDigest = digest?.length === 64 && !/[^0-9a-f]/.test(digest) ? digest : null;
  if (endpointIdentity !== null && modelDigest !== null && observation &&
      observation.operation === operation &&
      observation.endpointIdentity === endpointIdentity && observation.modelDigest === modelDigest &&
      observation.evidenceRef?.trim()) {
    if (observation.support === "supported") {
      return { report: observation, allowed: true, limitation: null };
    }
    if (observation.support === "unsupported") {
      return {
        report: observation,
        allowed: false,
        limitation: "This operation is unsupported by the active llama.cpp configuration.",
      };
    }
  }
  return {
    report: { endpointIdentity, modelDigest, operation, support: "unknown", evidenceRef: null },
    allowed: false,
    limitation: endpointIdentity === null || modelDigest === null
      ? "The active llama.cpp endpoint or loaded model has not been identified."
      : "There is no matching capability evidence for this operation on the active llama.cpp endpoint and model.",
  };
}
