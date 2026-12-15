export type TaskState =
  | 'running'
  | 'completed'
  | 'waiting'
  | 'blocked'
  | 'deadline_violation'
  | 'idle';

export type EventType =
  | 'TASK_RELEASE'
  | 'TASK_START'
  | 'TASK_COMPLETE'
  | 'TASK_BLOCKED'
  | 'TASK_RESUMED'
  | 'IPC_SEND'
  | 'IPC_RECEIVE'
  | 'IPC_REPLY'
  | 'IPC_TIMEOUT'
  | 'MUTEX_WAIT'
  | 'MUTEX_ACQUIRE'
  | 'MUTEX_RELEASE'
  | 'DEADLINE_VIOLATION'
  | 'DEADLINE_MISS'
  | 'WATCHDOG_TIMEOUT'
  | 'FAULT_INJECTED'
  | 'INCIDENT_CAPTURED'
  | 'RECORDER_STARTED'
  | 'RECORDER_PAUSED'
  | 'RECORDER_STOPPED'
  | 'BUFFER_OVERFLOW';

export type DataSource = 'demo' | 'live_qnx' | 'imported' | 'simulation' | 'qnx';

export function isLiveQnxSource(source?: DataSource | string | null): boolean {
  return source === 'live_qnx' || source === 'qnx';
}

export type FaultCategory =
  | 'priority_inversion'
  | 'cpu_overload'
  | 'ipc_timeout'
  | 'execution_delay';

export type Severity = 'low' | 'medium' | 'high' | 'critical';

export type InvestigationStatus = 'open' | 'investigating' | 'reviewed' | 'resolved';

export type RecordingState = 'recording' | 'paused' | 'stopped' | 'frozen';

export type SystemMode = 'demo' | 'live';

export interface Task {
  id: string;
  name: string;
  priority: number;
  state: TaskState;
  deadlineUs: number;
  color: string;
  description?: string;
}

export interface ExecutionEvent {
  id: string;
  sequenceNumber?: number;
  sessionId?: string;
  taskId: string;
  jobId?: string;
  timestampUs: number;
  type: EventType;
  nativeType?: string;
  durationUs?: number;
  priority: number;
  deadlineUs?: number;
  resourceId?: string;
  channelId?: string;
  faultId?: string;
  relatedEventIds: string[];
  incidentId?: string;
  source: DataSource;
  detail?: string;
}

export interface ExecutionInterval {
  id: string;
  taskId: string;
  jobId?: string;
  startUs: number;
  endUs: number;
  state: TaskState;
  label?: string;
  eventIds: string[];
  source?: DataSource;
}

export interface AiInterpretation {
  explanation: string;
  model?: string;
  caveats?: string[];
  disclaimer?: string;
}

export interface IncidentAnalysisSummary {
  observedFacts?: string[];
  suspectedCause?: string;
  alternativeExplanations?: string[];
  recommendedSteps?: string[];
  supportingEventIds?: string[];
  evidenceLevel?: string;
  evidenceLimitations?: string[];
}

export interface Incident {
  id: string;
  sessionId?: string;
  targetId?: string;
  capturedAt: string;
  faultType: FaultCategory;
  severity: Severity;
  affectedTaskId: string;
  affectedJobId?: string;
  expectedDeadlineUs: number;
  actualCompletionUs: number | null;
  overrunUs: number | null;
  events: ExecutionEvent[];
  intervals: ExecutionInterval[];
  suspectedCause: string;
  observedFacts?: string[];
  recommendedSteps?: string[];
  alternativeExplanations?: string[];
  evidenceLevel?: string;
  aiInterpretation?: AiInterpretation | null;
  analysis?: IncidentAnalysisSummary;
  supportingEventIds: string[];
  investigationStatus: InvestigationStatus;
  notes: string;
  source: DataSource;
  windowStartUs?: number;
  windowEndUs?: number;
}

export interface Telemetry {
  timestamp: string;
  source?: DataSource;
  cpuUsage: number | null;
  memoryUsage: number | null;
  cpuAvailable?: boolean;
  memoryAvailable?: boolean;
  activeTasks: number;
  completedJobs?: number;
  averageLatencyUs: number;
  maximumLatencyUs: number;
  ipcLatencyUs: number;
  deadlineMisses: number;
  bufferUsage: number;
  droppedEvents?: number;
  targetConnected?: boolean;
  lastHeartbeat?: string | null;
}

export interface SystemStatus {
  connected: boolean;
  backendOnline?: boolean;
  targetConnected?: boolean;
  targetId: string;
  osVersion: string;
  architecture?: string;
  sessionId?: string;
  recordingState: RecordingState;
  mode: SystemMode;
  demoSimulationActive?: boolean;
  lastHeartbeat: string | null;
  clockFrequency?: number | null;
  capabilities?: string[];
}

export interface PriorityInversionParams {
  highPriority: number;
  mediumPriority: number;
  lowPriority: number;
  resourceHoldUs: number;
  deadlineUs: number;
  mutexProtocol?: 'none' | 'inherit';
}

export interface CpuOverloadParams {
  competingTasks: number;
  cpuUtilizationPct: number;
  workloadDurationUs: number;
  targetDeadlineUs: number;
}

export interface IpcTimeoutParams {
  senderTaskId: string;
  receiverTaskId: string;
  expectedResponseUs: number;
  simulatedDelayUs: number;
  timeoutThresholdUs: number;
}

export interface ExecutionDelayParams {
  targetTaskId: string;
  expectedDurationUs: number;
  additionalDelayUs: number;
  deadlineUs: number;
}

export interface FaultScenarioConfig {
  category: FaultCategory;
  priorityInversion: PriorityInversionParams;
  cpuOverload: CpuOverloadParams;
  ipcTimeout: IpcTimeoutParams;
  executionDelay: ExecutionDelayParams;
}

export interface ReferenceTrace {
  id: string;
  targetId: string;
  sessionId: string;
  scenario: string;
  source: DataSource;
  createdAt: string;
  affectedTaskId?: string;
  expectedDeadlineUs?: number | null;
  actualCompletionUs?: number | null;
  windowStartUs: number;
  windowEndUs: number;
  events: ExecutionEvent[];
  intervals: ExecutionInterval[];
}

export interface TraceComparisonResult {
  available: boolean;
  reason?: string;
  referenceTrace: {
    id: string;
    scenario?: string;
    source: DataSource;
    events?: ExecutionEvent[];
    intervals?: ExecutionInterval[];
    actualCompletionUs?: number | null;
    windowStartUs?: number;
    windowEndUs?: number;
  } | null;
  incidentTrace: {
    id: string;
    source: DataSource;
    affectedTaskId?: string;
    events?: ExecutionEvent[];
    intervals?: ExecutionInterval[];
    actualCompletionUs?: number | null;
    overrunUs?: number | null;
  };
  alignment: {
    alignedOnTaskId: string;
    referenceAnchorUs: number;
    incidentAnchorUs: number;
  } | null;
  matchedTasks: string[];
  metrics: {
    referenceDurationUs: number | null;
    incidentDurationUs: number | null;
    responseTimeDiffUs: number | null;
    referenceDeadlineCompliant: boolean;
    incidentDeadlineCompliant: boolean;
    referenceIpcDurationUs: number | null;
    incidentIpcDurationUs: number | null;
    ipcDurationDiffUs: number | null;
    referenceResourceWaitUs: number;
    incidentResourceWaitUs: number;
    resourceWaitDiffUs: number;
  } | null;
  divergenceEvent: (ExecutionEvent & { relativeUs?: number }) | null;
  limitations: string[];
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'critical' | 'success';
  timestamp: string;
  read: boolean;
  incidentId?: string;
}
