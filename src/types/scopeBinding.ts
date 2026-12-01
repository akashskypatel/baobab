export type ScopeBinding =
  | {
      resolution: 'selected';
      scopeId: string;
      revision: string;
      parentIds: readonly string[];
      resourceId: string;
      selectionSource: 'automatic' | 'manual';
      choices: null;
    }
  | {
      resolution: 'ambiguous';
      scopeId: null;
      revision: string;
      parentIds: null;
      resourceId: string;
      selectionSource: null;
      choices: readonly [string, string, ...string[]];
    }
  | {
      resolution: 'unassigned';
      scopeId: null;
      revision: string;
      parentIds: null;
      resourceId: string;
      selectionSource: null;
      choices: null;
    };
