import { nextIntervalId } from '../utils/identifiers.js';

/**
 * Converts application-level instrumentation events into execution/response intervals.
 * Explicitly avoids labeling application intervals as confirmed kernel CPU residency.
 */

export function buildExecutionIntervals(events, options = {}) {
  const source = options.source || events[0]?.source || 'simulation';
  const sorted = [...events].sort((a, b) => a.timestampUs - b.timestampUs);
  const intervals = [];
  const activeStartByTask = new Map();
  const activeWaitByTask = new Map();

  const maxTs = sorted.length > 0 ? sorted[sorted.length - 1].timestampUs : 0;

  for (const ev of sorted) {
    const taskKey = `${ev.taskId}::${ev.jobId || 'default'}`;

    if (ev.type === 'TASK_RELEASE') {
      activeWaitByTask.set(taskKey, {
        startUs: ev.timestampUs,
        state: 'waiting',
        label: 'release-to-start wait interval',
        eventIds: [ev.id],
        jobId: ev.jobId,
      });
    } else if (ev.type === 'TASK_START') {
      const wait = activeWaitByTask.get(taskKey);
      if (wait && ev.timestampUs > wait.startUs) {
        intervals.push({
          id: nextIntervalId(),
          taskId: ev.taskId,
          jobId: ev.jobId,
          startUs: wait.startUs,
          endUs: ev.timestampUs,
          state: 'waiting',
          label: wait.label,
          eventIds: [...wait.eventIds, ev.id],
          source,
          incomplete: false,
        });
      }
      activeWaitByTask.delete(taskKey);
      activeStartByTask.set(taskKey, {
        startUs: ev.timestampUs,
        state: 'running',
        label: 'application execution interval',
        eventIds: [ev.id],
        jobId: ev.jobId,
        deadlineUs: ev.deadlineUs ?? ev.relativeDeadlineUs,
        violated: false,
      });
    } else if (ev.type === 'TASK_BLOCKED' || ev.type === 'MUTEX_WAIT') {
      const active = activeStartByTask.get(taskKey);
      if (active && ev.timestampUs >= active.startUs) {
        if (ev.timestampUs > active.startUs) {
          intervals.push({
            id: nextIntervalId(),
            taskId: ev.taskId,
            jobId: ev.jobId,
            startUs: active.startUs,
            endUs: ev.timestampUs,
            state: 'running',
            label: 'application execution interval',
            eventIds: [...active.eventIds],
            source,
            incomplete: false,
          });
        }
        active.startUs = ev.timestampUs;
        active.state = 'blocked';
        active.label = ev.resourceId
          ? `resource wait interval (${ev.resourceId})`
          : ev.channelId
            ? `ipc wait interval (${ev.channelId})`
            : 'blocked response interval';
        active.eventIds = [ev.id];
      } else {
        activeStartByTask.set(taskKey, {
          startUs: ev.timestampUs,
          state: 'blocked',
          label: 'blocked response interval',
          eventIds: [ev.id],
          jobId: ev.jobId,
          violated: false,
        });
      }
    } else if (
      ev.type === 'TASK_RESUMED' ||
      ev.type === 'MUTEX_ACQUIRED' ||
      ev.type === 'MUTEX_ACQUIRE' ||
      ev.type === 'IPC_RECEIVE' ||
      ev.type === 'IPC_REPLY'
    ) {
      const active = activeStartByTask.get(taskKey);
      if (active && active.state === 'blocked') {
        if (ev.timestampUs > active.startUs) {
          intervals.push({
            id: nextIntervalId(),
            taskId: ev.taskId,
            jobId: ev.jobId,
            startUs: active.startUs,
            endUs: ev.timestampUs,
            state: 'blocked',
            label: active.label,
            eventIds: [...active.eventIds, ev.id],
            source,
            incomplete: false,
          });
        }
        active.startUs = ev.timestampUs;
        active.state = 'running';
        active.label = 'application execution interval';
        active.eventIds = [ev.id];
      }
    } else if (ev.type === 'DEADLINE_VIOLATION' || ev.type === 'DEADLINE_MISS') {
      const active = activeStartByTask.get(taskKey);
      if (active) {
        if (ev.timestampUs > active.startUs) {
          intervals.push({
            id: nextIntervalId(),
            taskId: ev.taskId,
            jobId: ev.jobId,
            startUs: active.startUs,
            endUs: ev.timestampUs,
            state: active.state,
            label: active.label,
            eventIds: [...active.eventIds],
            source,
            incomplete: false,
          });
        }
        active.startUs = ev.timestampUs;
        active.state = 'deadline_violation';
        active.label = 'post-deadline overrun interval';
        active.violated = true;
        active.eventIds = [ev.id];
      }
    } else if (ev.type === 'TASK_COMPLETE') {
      const active = activeStartByTask.get(taskKey);
      if (active) {
        const endUs = Math.max(active.startUs + 1, ev.timestampUs);
        const state = active.violated ? 'deadline_violation' : 'completed';
        intervals.push({
          id: nextIntervalId(),
          taskId: ev.taskId,
          jobId: ev.jobId,
          startUs: active.startUs,
          endUs,
          state,
          label: active.violated ? 'overrun response interval' : 'application response interval',
          eventIds: [...active.eventIds, ev.id],
          source,
          incomplete: false,
        });
        activeStartByTask.delete(taskKey);
      } else if (ev.durationUs !== undefined) {
        intervals.push({
          id: nextIntervalId(),
          taskId: ev.taskId,
          jobId: ev.jobId,
          startUs: Math.max(0, ev.timestampUs - ev.durationUs),
          endUs: ev.timestampUs,
          state: 'completed',
          label: 'application response interval',
          eventIds: [ev.id],
          source,
          incomplete: false,
        });
      }
    }
  }

  // Handle incomplete open intervals gracefully without fabricating completion events
  for (const [taskKey, active] of activeStartByTask.entries()) {
    const [taskId] = taskKey.split('::');
    const endUs = Math.max(active.startUs + 10, maxTs);
    intervals.push({
      id: nextIntervalId(),
      taskId,
      jobId: active.jobId,
      startUs: active.startUs,
      endUs,
      state: active.violated ? 'deadline_violation' : active.state,
      label: `${active.label} (incomplete — no TASK_COMPLETE observed)`,
      eventIds: [...active.eventIds],
      source,
      incomplete: true,
    });
  }

  return intervals;
}
