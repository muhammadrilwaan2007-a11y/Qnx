import { z } from 'zod';

export const TelemetrySchema = z.object({
  timestamp: z.string(),
  source: z.enum(['qnx', 'simulation']).default('simulation'),
  cpuUsage: z.number().min(0).max(100).nullable(),
  memoryUsage: z.number().min(0).max(100).nullable(),
  cpuAvailable: z.boolean().default(false),
  memoryAvailable: z.boolean().default(false),
  activeTasks: z.number().int().nonnegative(),
  completedJobs: z.number().int().nonnegative().default(0),
  averageLatencyUs: z.number().nonnegative(),
  maximumLatencyUs: z.number().nonnegative(),
  ipcLatencyUs: z.number().nonnegative(),
  deadlineMisses: z.number().int().nonnegative(),
  bufferUsage: z.number().min(0).max(100),
  droppedEvents: z.number().int().nonnegative().default(0),
  targetConnected: z.boolean().default(false),
  lastHeartbeat: z.string().nullable().default(null),
});

export const ModeSwitchSchema = z.object({
  mode: z.enum(['demo', 'live']),
});
