import { describe, expect, it } from '@jest/globals';
import { DeadlineDetector, evaluateDeadline } from '../src/engine/deadlineDetector.js';

describe('DeadlineDetector', () => {
  it('passes when job completes before deadline', () => {
    const det = new DeadlineDetector();
    det.processEvent({
      id: 'E1',
      sessionId: 'S1',
      taskId: 'T-CTRL',
      jobId: 'J1',
      timestampUs: 100,
      type: 'TASK_RELEASE',
      relativeDeadlineUs: 500,
    });
    const res = det.processEvent({
      id: 'E2',
      sessionId: 'S1',
      taskId: 'T-CTRL',
      jobId: 'J1',
      timestampUs: 450,
      type: 'TASK_COMPLETE',
    });
    expect(res).toEqual([]);
  });

  it('passes when job completes exactly at deadline', () => {
    const evalRes = evaluateDeadline(600, 600);
    expect(evalRes.violated).toBe(false);
    expect(evalRes.overrunUs).toBe(0);

    const det = new DeadlineDetector();
    det.processEvent({
      id: 'E1',
      sessionId: 'S1',
      taskId: 'T-CTRL',
      jobId: 'J2',
      timestampUs: 100,
      type: 'TASK_RELEASE',
      relativeDeadlineUs: 500,
    });
    const res = det.processEvent({
      id: 'E2',
      sessionId: 'S1',
      taskId: 'T-CTRL',
      jobId: 'J2',
      timestampUs: 600,
      type: 'TASK_COMPLETE',
    });
    expect(res).toEqual([]);
  });

  it('detects job completed after deadline and calculates overrun', () => {
    const det = new DeadlineDetector();
    det.processEvent({
      id: 'E1',
      sessionId: 'S1',
      taskId: 'T-CTRL',
      jobId: 'J3',
      timestampUs: 1000,
      type: 'TASK_RELEASE',
      relativeDeadlineUs: 600,
    });
    const res = det.processEvent({
      id: 'E2',
      sessionId: 'S1',
      taskId: 'T-CTRL',
      jobId: 'J3',
      timestampUs: 1920,
      type: 'TASK_COMPLETE',
    });
    expect(res).toHaveLength(1);
    expect(res[0].status).toBe('completed_late');
    expect(res[0].overrunUs).toBe(320);
    expect(res[0].severity).toBe('critical');
  });

  it('detects unfinished job past absolute deadline without fabricating completion time', () => {
    const det = new DeadlineDetector();
    det.processEvent({
      id: 'E1',
      sessionId: 'S1',
      taskId: 'T-CTRL',
      jobId: 'J4',
      timestampUs: 2000,
      type: 'TASK_RELEASE',
      relativeDeadlineUs: 500,
    });
    const late = det.checkUnfinishedDeadlines(2700);
    expect(late).toHaveLength(1);
    expect(late[0].status).toBe('unfinished_past_deadline');
    expect(late[0].actualCompletionUs).toBeNull();
    expect(late[0].overrunUs).toBeNull();
    expect(late[0].observedElapsedPastDeadlineUs).toBe(200);
  });

  it('prevents duplicate violation creation for the same job', () => {
    const det = new DeadlineDetector();
    det.processEvent({
      id: 'E1',
      sessionId: 'S1',
      taskId: 'T-CTRL',
      jobId: 'J5',
      timestampUs: 100,
      type: 'TASK_RELEASE',
      relativeDeadlineUs: 300,
    });
    const first = det.checkUnfinishedDeadlines(500);
    const second = det.checkUnfinishedDeadlines(700);
    const onComplete = det.processEvent({
      id: 'E2',
      sessionId: 'S1',
      taskId: 'T-CTRL',
      jobId: 'J5',
      timestampUs: 800,
      type: 'TASK_COMPLETE',
    });
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(0);
    expect(onComplete).toHaveLength(0);
  });
});
