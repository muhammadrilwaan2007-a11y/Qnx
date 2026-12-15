import { z } from 'zod';

export const ProtocolMessageTypes = [
  'hello',
  'heartbeat',
  'event_batch',
  'telemetry',
  'incident',
  'recorder_status',
  'command',
  'command_ack',
  'error',
];

export const ProtocolEnvelopeSchema = z.object({
  protocolVersion: z.string().min(1).default('1.0'),
  type: z.enum(ProtocolMessageTypes),
  targetId: z.string().min(1),
  sessionId: z.string().min(1),
  sequenceNumber: z.coerce.number().int().nonnegative(),
  payload: z.record(z.any()).default({}),
});

export const HelloPayloadSchema = z.object({
  token: z.string().min(1),
  osVersion: z.string().min(1).default('QNX Neutrino 8.0.0'),
  architecture: z.string().min(1).default('x86_64'),
  clockFrequency: z.coerce.number().nonnegative().optional().default(0),
  bufferCapacity: z.coerce.number().int().positive().optional().default(4096),
  capabilities: z.array(z.string()).optional().default([]),
  tasks: z.array(z.record(z.any())).optional().default([]),
});

export const HeartbeatPayloadSchema = z.object({
  recordingState: z
    .enum(['recording', 'paused', 'stopped', 'frozen'])
    .optional(),
  bufferStored: z.coerce.number().int().nonnegative().optional(),
  bufferCapacity: z.coerce.number().int().positive().optional(),
  droppedEvents: z.coerce.number().int().nonnegative().optional(),
  uptimeUs: z.coerce.number().nonnegative().optional(),
});

export const TargetTelemetryPayloadSchema = z.object({
  cpuUsage: z.number().min(0).max(100).nullable().optional(),
  memoryUsage: z.number().min(0).max(100).nullable().optional(),
  droppedEvents: z.coerce.number().int().nonnegative().optional(),
});

export const RecorderStatusPayloadSchema = z.object({
  recordingState: z.enum(['recording', 'paused', 'stopped', 'frozen']),
});

export const CommandAckPayloadSchema = z.object({
  commandId: z.string().min(1),
  accepted: z.boolean().default(true),
  recordingState: z.enum(['recording', 'paused', 'stopped', 'frozen']).optional(),
  message: z.string().optional(),
});
