import type { ExecutionEvent, ExecutionInterval, FaultCategory, Task } from '../types';

export interface ForensicAnalysisResult {
  suspectedCause: string;
  observedFacts: string[];
  supportingEventIds: string[];
  recommendedSteps: string[];
  detectedPattern: FaultCategory;
}

export function analyzeIncidentEvidence(
  events: ExecutionEvent[],
  intervals: ExecutionInterval[],
  tasks: Task[],
  hintCategory?: FaultCategory
): ForensicAnalysisResult {
  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const violation = events.find((e) => e.type === 'DEADLINE_VIOLATION');
  const blockedEvents = events.filter((e) => e.type === 'TASK_BLOCKED');
  const mutexAcquire = events.filter((e) => e.type === 'MUTEX_ACQUIRE');
  const ipcSends = events.filter((e) => e.type === 'IPC_SEND');
  const ipcReceives = events.filter((e) => e.type === 'IPC_RECEIVE');

  const observedFacts: string[] = [];
  const supportingEventIds: string[] = [];

  if (violation) {
    const taskName = taskMap.get(violation.taskId)?.name ?? violation.taskId;
    observedFacts.push(
      `Task ${taskName} (${violation.taskId}) exceeded its deadline at ${violation.timestampUs} µs (expected ${violation.deadlineUs ?? 0} µs, measured ${violation.durationUs ?? 0} µs).`
    );
    supportingEventIds.push(violation.id);
  }

  for (const blk of blockedEvents) {
    const tName = taskMap.get(blk.taskId)?.name ?? blk.taskId;
    observedFacts.push(
      `Task ${tName} entered BLOCKED state at ${blk.timestampUs} µs${blk.resourceId ? ` waiting on resource ${blk.resourceId}` : ''}${blk.channelId ? ` on IPC channel ${blk.channelId}` : ''}.`
    );
    supportingEventIds.push(blk.id);
  }

  // Pattern 1: Priority Inversion
  if (blockedEvents.length > 0 && mutexAcquire.length >= 1) {
    const blocked = blockedEvents[0];
    const holderAcquire = mutexAcquire.find(
      (m) =>
        m.resourceId &&
        m.resourceId === blocked.resourceId &&
        m.taskId !== blocked.taskId &&
        m.priority < blocked.priority
    );
    if (holderAcquire || hintCategory === 'priority_inversion') {
      if (holderAcquire) {
        const holderName = taskMap.get(holderAcquire.taskId)?.name ?? holderAcquire.taskId;
        observedFacts.push(
          `Lower-priority task ${holderName} (prio ${holderAcquire.priority}) acquired ${holderAcquire.resourceId} at ${holderAcquire.timestampUs} µs prior to higher-priority task blocking.`
        );
        supportingEventIds.push(holderAcquire.id);
      }

      const preemptors = intervals.filter(
        (iv) =>
          iv.state === 'running' &&
          holderAcquire &&
          iv.taskId !== holderAcquire.taskId &&
          iv.taskId !== blocked.taskId &&
          iv.startUs >= holderAcquire.timestampUs &&
          iv.endUs <= (violation?.timestampUs ?? Infinity)
      );

      if (preemptors.length > 0) {
        const pTask = taskMap.get(preemptors[0].taskId)?.name ?? preemptors[0].taskId;
        observedFacts.push(
          `Intermediate task ${pTask} executed between ${preemptors[0].startUs} µs and ${preemptors[0].endUs} µs while the mutex remained held.`
        );
        supportingEventIds.push(...preemptors[0].eventIds);
      }

      return {
        detectedPattern: 'priority_inversion',
        suspectedCause:
          'Suspected Priority Inversion: A high-priority task was blocked on a shared mutex held by a lower-priority task while intermediate-priority work delayed mutex release.',
        observedFacts,
        supportingEventIds: Array.from(new Set(supportingEventIds)),
        recommendedSteps: [
          'Enable QNX priority inheritance (PTHREAD_PRIO_INHERIT) on the contested mutex.',
          'Audit critical section duration in the lower-priority holder task to minimize lock hold time.',
          'Verify thread scheduling policies (SCHED_FIFO vs SCHED_RR) for all tasks sharing the resource.',
        ],
      };
    }
  }

  // Pattern 2: IPC Timeout / Delay
  if (
    (ipcSends.length > 0 && (ipcReceives.length < ipcSends.length || blockedEvents.some((b) => b.channelId))) ||
    hintCategory === 'ipc_timeout'
  ) {
    const send = ipcSends[0];
    if (send) {
      observedFacts.push(
        `IPC_SEND dispatched on channel ${send.channelId ?? 'CH-0'} at ${send.timestampUs} µs.`
      );
      supportingEventIds.push(send.id);
    }
    const recv = ipcReceives[0];
    if (recv && send) {
      observedFacts.push(
        `IPC_RECEIVE completed at ${recv.timestampUs} µs (round-trip ${recv.timestampUs - send.timestampUs} µs).`
      );
      supportingEventIds.push(recv.id);
    } else if (send) {
      observedFacts.push(`No matching IPC_RECEIVE was recorded before the deadline violation.`);
    }

    return {
      detectedPattern: 'ipc_timeout',
      suspectedCause:
        'Suspected IPC Communication Delay / Timeout: Synchronous MsgSend/MsgReceive round-trip exceeded the caller task budget.',
      observedFacts,
      supportingEventIds: Array.from(new Set(supportingEventIds)),
      recommendedSteps: [
        'Inspect server-side MsgReceive pool capacity and worker thread priorities.',
        'Replace unbounded synchronous MsgSend with non-blocking pulse notification or bounded TimerTimeout().',
        'Profile payload copy overhead on the affected IPC channel.',
      ],
    };
  }

  // Pattern 3: CPU Overload / Contention
  const runningIntervals = intervals.filter((iv) => iv.state === 'running');
  const uniqueTasksRunning = new Set(runningIntervals.map((iv) => iv.taskId));
  if (uniqueTasksRunning.size >= 4 || hintCategory === 'cpu_overload') {
    observedFacts.push(
      `${uniqueTasksRunning.size} distinct tasks competed for CPU execution across ${runningIntervals.length} dispatch intervals within the observation window.`
    );
    return {
      detectedPattern: 'cpu_overload',
      suspectedCause:
        'Suspected CPU Contention / Overload: Concurrent ready-queue pressure delayed scheduling of the affected task beyond its deadline.',
      observedFacts,
      supportingEventIds: Array.from(new Set(supportingEventIds)),
      recommendedSteps: [
        'Apply QNX Adaptive Partitioning (APS) to guarantee minimum CPU budget for critical control tasks.',
        'Reduce non-critical background task frequency or bind background workers to a separate CPU core.',
        'Review interrupt service routine (ISR) and pulse burst rates during peak load.',
      ],
    };
  }

  // Pattern 4: Execution Overrun
  return {
    detectedPattern: 'execution_delay',
    suspectedCause:
      'Suspected Task Execution Overrun: The affected task consumed more CPU time than its worst-case execution budget without external blocking.',
    observedFacts:
      observedFacts.length > 0
        ? observedFacts
        : ['Recorded task execution interval exceeded its configured deadline threshold.'],
    supportingEventIds: Array.from(new Set(supportingEventIds)),
    recommendedSteps: [
      'Profile hot loops and memory allocation paths inside the affected task.',
      'Check for cache misses, page faults, or unexpected branching under edge-case inputs.',
      'Recalibrate WCET (Worst-Case Execution Time) budget or split heavy computation into pipelined stages.',
    ],
  };
}
