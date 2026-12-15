import type { ExecutionEvent, Severity } from '../types';

export interface DeadlineEvaluation {
  violated: boolean;
  expectedDeadlineUs: number;
  actualCompletionUs: number;
  overrunUs: number;
  severity: Severity;
}

export function evaluateDeadline(
  expectedDeadlineUs: number,
  actualDurationOrCompletionUs: number
): DeadlineEvaluation {
  const overrunUs = Math.max(0, actualDurationOrCompletionUs - expectedDeadlineUs);
  const violated = overrunUs > 0;

  let severity: Severity = 'low';
  if (violated) {
    const ratio = overrunUs / Math.max(1, expectedDeadlineUs);
    if (ratio >= 0.5 || overrunUs >= 300) {
      severity = 'critical';
    } else if (ratio >= 0.25 || overrunUs >= 150) {
      severity = 'high';
    } else if (ratio >= 0.1) {
      severity = 'medium';
    }
  }

  return {
    violated,
    expectedDeadlineUs,
    actualCompletionUs: actualDurationOrCompletionUs,
    overrunUs,
    severity,
  };
}

export function findDeadlineViolationEvents(events: ExecutionEvent[]): ExecutionEvent[] {
  return events.filter((e) => e.type === 'DEADLINE_VIOLATION');
}
