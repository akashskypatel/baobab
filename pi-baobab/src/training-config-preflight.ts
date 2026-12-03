export type TrainingConfigPreflight =
  | { status: 'invalid-request' }
  | { status: 'invalid-fields'; fields: string[] }
  | { status: 'shape-valid' };

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const nonblank = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const stringList = (value: unknown): boolean => {
  if (!Array.isArray(value)) return false;
  for (let index = 0; index < value.length; index++) {
    if (!Object.hasOwn(value, index) || !nonblank(value[index])) return false;
  }
  return true;
};

/** Checks only shape and basic numeric form; it does not establish trainer support or authorization. */
export function validateTrainingConfigPreflight(input: unknown): TrainingConfigPreflight {
  if (!record(input)) return { status: 'invalid-request' };

  const fields: string[] = [];
  for (const key of ['method', 'baseModel', 'targetScope', 'datasetVersion']) {
    if (!nonblank(input[key])) fields.push(key);
  }
  // TRN-017 requires a separately configurable training sequence length.
  // This validates integer form only; supported limits come from trainer evidence.
  if (!Number.isSafeInteger(input.sequenceLength) || Number(input.sequenceLength) <= 0) fields.push('sequenceLength');
  if (input.randomSeed !== undefined && (typeof input.randomSeed !== 'number' ||
      !Number.isSafeInteger(input.randomSeed) || input.randomSeed < 0)) {
    fields.push('randomSeed');
  }
  if (input.targetModules !== undefined && !stringList(input.targetModules)) fields.push('targetModules');
  if (input.devices !== undefined && !stringList(input.devices)) fields.push('devices');

  return fields.length ? { status: 'invalid-fields', fields } : { status: 'shape-valid' };
}
