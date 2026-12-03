/** Checks only explicit source-task ID disjointness; it does not prove dataset lineage or holdout provenance. */
export type RewardSplitResult =
  | { status: 'invalid-input' }
  | { status: 'overlap'; taskIds: string[] }
  | { status: 'disjoint' };

const ids = (value: unknown): value is string[] => {
  if (!Array.isArray(value) || value.length === 0) return false;
  for (let index = 0; index < value.length; index++) {
    if (!Object.hasOwn(value, index) || typeof value[index] !== 'string' || !value[index].trim()) return false;
  }
  return new Set(value).size === value.length;
};

/** Caller supplies complete source-task memberships for one training operation. */
export function checkRewardSplitDisjointness(input: {
  trainingTaskIds: unknown;
  evaluationTaskIds: unknown;
}): RewardSplitResult {
  if (!ids(input.trainingTaskIds) || !ids(input.evaluationTaskIds)) return { status: 'invalid-input' };
  const training = new Set(input.trainingTaskIds);
  const overlap = input.evaluationTaskIds.filter((taskId) => training.has(taskId));
  return overlap.length ? { status: 'overlap', taskIds: overlap } : { status: 'disjoint' };
}
