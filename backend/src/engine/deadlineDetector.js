/**
 * Deadline evaluation and per-job violation tracking.
 * Detects both jobs completed late and jobs remaining unfinished past their absolute deadline.
 */

export function classifySeverity(expectedDeadlineUs, overrunUs) {
  if (overrunUs === null || overrunUs === undefined) {
    return 'high';
  }
  if (overrunUs <= 0) return 'low';
  const ratio = overrunUs / Math.max(1, expectedDeadlineUs);
  if (ratio >= 0.5 || overrunUs >= 300) return 'critical';
  if (ratio >= 0.25 || overrunUs >= 150) return 'high';
  if (ratio >= 0.1) return 'medium';
  return 'low';
}

export function evaluateDeadline(expectedDeadlineUs, actualCompletionUs) {
  if (actualCompletionUs === null || actualCompletionUs === undefined) {
    return {
      violated: false,
      unfinished: true,
      expectedDeadlineUs,
      actualCompletionUs: null,
      overrunUs: null,
      severity: 'low',
    };
  }

  const overrunUs = Math.max(0, actualCompletionUs - expectedDeadlineUs);
  const violated = overrunUs > 0;
  return {
    violated,
    unfinished: false,
    expectedDeadlineUs,
    actualCompletionUs,
    overrunUs,
    severity: violated ? classifySeverity(expectedDeadlineUs, overrunUs) : 'low',
  };
}

export class DeadlineDetector {
  constructor() {
    this.activeJobs = new Map();
    this.violatedJobKeys = new Set();
  }

  _jobKey(sessionId, taskId, jobId) {
    return `${sessionId || 'default'}::${taskId}::${jobId || 'default'}`;
  }

  reset() {
    this.activeJobs.clear();
    this.violatedJobKeys.clear();
  }

  processEvent(event) {
    const jobKey = this._jobKey(event.sessionId, event.taskId, event.jobId);
    const results = [];

    if (event.type === 'TASK_RELEASE' || event.type === 'TASK_START') {
      const existing = this.activeJobs.get(jobKey);
      const relativeDeadlineUs =
        event.relativeDeadlineUs ?? event.deadlineUs ?? existing?.relativeDeadlineUs ?? null;
      const releaseUs =
        event.type === 'TASK_RELEASE'
          ? event.timestampUs
          : existing?.releaseTimestampUs ?? event.timestampUs;
      const absoluteDeadlineUs =
        event.absoluteDeadlineUs ??
        (relativeDeadlineUs !== null ? releaseUs + relativeDeadlineUs : existing?.absoluteDeadlineUs ?? null);

      this.activeJobs.set(jobKey, {
        key: jobKey,
        sessionId: event.sessionId || 'default',
        taskId: event.taskId,
        jobId: event.jobId || 'default',
        releaseTimestampUs: releaseUs,
        startTimestampUs: event.type === 'TASK_START' ? event.timestampUs : existing?.startTimestampUs ?? null,
        relativeDeadlineUs,
        absoluteDeadlineUs,
        completed: false,
        completionTimestampUs: null,
        eventIds: [...(existing?.eventIds ?? []), event.id].filter(Boolean),
      });
    } else if (event.type === 'TASK_COMPLETE') {
      const job = this.activeJobs.get(jobKey);
      if (job) {
        job.completed = true;
        job.completionTimestampUs = event.timestampUs;
        if (event.id) job.eventIds.push(event.id);

        const responseDurationUs =
          event.durationUs ?? Math.max(0, event.timestampUs - job.releaseTimestampUs);

        let violated = false;
        let overrunUs = 0;
        let expectedDeadlineUs = job.relativeDeadlineUs ?? event.deadlineUs ?? 0;

        if (job.absoluteDeadlineUs !== null && event.timestampUs > job.absoluteDeadlineUs) {
          violated = true;
          overrunUs = event.timestampUs - job.absoluteDeadlineUs;
        } else if (expectedDeadlineUs > 0 && responseDurationUs > expectedDeadlineUs) {
          violated = true;
          overrunUs = responseDurationUs - expectedDeadlineUs;
        }

        if (violated && !this.violatedJobKeys.has(jobKey)) {
          this.violatedJobKeys.add(jobKey);
          results.push({
            status: 'completed_late',
            taskId: job.taskId,
            jobId: job.jobId,
            sessionId: job.sessionId,
            expectedDeadlineUs,
            absoluteDeadlineUs: job.absoluteDeadlineUs,
            actualCompletionUs: responseDurationUs,
            completionTimestampUs: event.timestampUs,
            overrunUs,
            severity: classifySeverity(expectedDeadlineUs, overrunUs),
            relatedEventIds: [...job.eventIds],
          });
        }
        this.activeJobs.delete(jobKey);
      } else if (
        event.deadlineUs &&
        event.durationUs !== undefined &&
        event.durationUs > event.deadlineUs &&
        !this.violatedJobKeys.has(jobKey)
      ) {
        this.violatedJobKeys.add(jobKey);
        const overrunUs = event.durationUs - event.deadlineUs;
        results.push({
          status: 'completed_late',
          taskId: event.taskId,
          jobId: event.jobId || 'default',
          sessionId: event.sessionId || 'default',
          expectedDeadlineUs: event.deadlineUs,
          absoluteDeadlineUs: null,
          actualCompletionUs: event.durationUs,
          completionTimestampUs: event.timestampUs,
          overrunUs,
          severity: classifySeverity(event.deadlineUs, overrunUs),
          relatedEventIds: event.id ? [event.id] : [],
        });
      }
    } else if (event.type === 'DEADLINE_MISS' || event.type === 'DEADLINE_VIOLATION') {
      if (!this.violatedJobKeys.has(jobKey)) {
        this.violatedJobKeys.add(jobKey);
        const job = this.activeJobs.get(jobKey);
        const expectedDeadlineUs =
          event.deadlineUs ?? event.relativeDeadlineUs ?? job?.relativeDeadlineUs ?? 0;
        const actualCompletionUs = event.durationUs ?? null;
        const overrunUs =
          actualCompletionUs !== null && expectedDeadlineUs > 0
            ? Math.max(0, actualCompletionUs - expectedDeadlineUs)
            : null;
        results.push({
          status: actualCompletionUs === null ? 'unfinished_past_deadline' : 'completed_late',
          taskId: event.taskId,
          jobId: event.jobId || job?.jobId || 'default',
          sessionId: event.sessionId || job?.sessionId || 'default',
          expectedDeadlineUs,
          absoluteDeadlineUs: event.absoluteDeadlineUs ?? job?.absoluteDeadlineUs ?? null,
          actualCompletionUs,
          completionTimestampUs: null,
          overrunUs,
          severity: classifySeverity(expectedDeadlineUs, overrunUs),
          relatedEventIds: event.id ? [event.id, ...(event.relatedEventIds || [])] : [],
        });
      }
    }

    return results;
  }

  checkUnfinishedDeadlines(currentMonotonicUs) {
    const violations = [];
    for (const [jobKey, job] of this.activeJobs.entries()) {
      if (job.completed) continue;
      if (job.absoluteDeadlineUs !== null && currentMonotonicUs > job.absoluteDeadlineUs) {
        if (!this.violatedJobKeys.has(jobKey)) {
          this.violatedJobKeys.add(jobKey);
          violations.push({
            status: 'unfinished_past_deadline',
            taskId: job.taskId,
            jobId: job.jobId,
            sessionId: job.sessionId,
            expectedDeadlineUs: job.relativeDeadlineUs ?? 0,
            absoluteDeadlineUs: job.absoluteDeadlineUs,
            actualCompletionUs: null,
            completionTimestampUs: null,
            overrunUs: null,
            observedElapsedPastDeadlineUs: currentMonotonicUs - job.absoluteDeadlineUs,
            severity: 'high',
            relatedEventIds: [...job.eventIds],
          });
        }
      }
    }
    return violations;
  }
}
