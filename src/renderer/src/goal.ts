export interface GoalPlan {
  /** Sessions finished today plus those still needed to reach the goal. */
  readonly total: number;
  /** Where each needed session but the last would end, in ms along the goal. */
  readonly marks: readonly number[];
}

interface Today {
  readonly goalMs: number;
  readonly creditedMs: number;
  /** Sessions that have counted today. */
  readonly done: number;
  /** Length of the session open now, if it belongs to today. */
  readonly openTargetMs: number | null;
  /** Length of the sessions after that. */
  readonly lengthMs: number;
}

export function goalPlan({ goalMs, creditedMs, done, openTargetMs, lengthMs }: Today): GoalPlan {
  const marks: number[] = [];
  let reached = creditedMs;
  let total = done;
  while (reached < goalMs) {
    reached += total === done && openTargetMs !== null ? openTargetMs : lengthMs;
    total++;
    if (reached < goalMs) marks.push(reached);
  }
  return { total, marks };
}
