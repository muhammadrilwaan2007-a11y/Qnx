import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  Archive,
  FlaskConical,
  GitBranch,
  History,
  Pause,
  Play,
  Search,
  Settings,
  SplitSquareHorizontal,
} from 'lucide-react';
import { useSystemStore } from '../../stores/systemStore';
import { useIncidentStore } from '../../stores/incidentStore';
import { useExecutionStore } from '../../stores/executionStore';
import { usePlaybackStore } from '../../stores/playbackStore';

interface CommandItem {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  icon: React.ReactNode;
  action: () => void;
}

export const CommandPalette: React.FC = () => {
  const navigate = useNavigate();
  const { commandPaletteOpen, setCommandPaletteOpen, recordingState, setRecordingState } =
    useSystemStore();
  const { incidents, selectIncident } = useIncidentStore();
  const { tasks, selectTask } = useExecutionStore();
  const { setMode: setPlaybackMode, mode: playbackMode } = usePlaybackStore();

  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!commandPaletteOpen);
      } else if (e.key === 'Escape' && commandPaletteOpen) {
        setCommandPaletteOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  const commands = useMemo<CommandItem[]>(() => {
    const base: CommandItem[] = [
      {
        id: 'nav-obs',
        label: 'Go to Temporal Observatory',
        category: 'Navigation',
        icon: <Activity className="w-3.5 h-3.5" />,
        action: () => navigate('/'),
      },
      {
        id: 'nav-replay',
        label: 'Go to Temporal Replay',
        category: 'Navigation',
        icon: <History className="w-3.5 h-3.5" />,
        action: () => navigate('/replay'),
      },
      {
        id: 'nav-causality',
        label: 'Go to Causality Map',
        category: 'Navigation',
        icon: <GitBranch className="w-3.5 h-3.5" />,
        action: () => navigate('/causality'),
      },
      {
        id: 'nav-compare',
        label: 'Go to Parallel Reality',
        category: 'Navigation',
        icon: <SplitSquareHorizontal className="w-3.5 h-3.5" />,
        action: () => navigate('/compare'),
      },
      {
        id: 'nav-lab',
        label: 'Open Fault Injection Lab',
        category: 'Navigation',
        icon: <FlaskConical className="w-3.5 h-3.5" />,
        action: () => navigate('/laboratory'),
      },
      {
        id: 'nav-vault',
        label: 'Open Memory Vault',
        category: 'Navigation',
        icon: <Archive className="w-3.5 h-3.5" />,
        action: () => navigate('/vault'),
      },
      {
        id: 'nav-settings',
        label: 'Open System Configuration',
        category: 'Navigation',
        icon: <Settings className="w-3.5 h-3.5" />,
        action: () => navigate('/settings'),
      },
      {
        id: 'rec-toggle',
        label:
          recordingState === 'recording' ? 'Pause Recording' : 'Start Recording',
        category: 'Recorder',
        icon:
          recordingState === 'recording' ? (
            <Pause className="w-3.5 h-3.5" />
          ) : (
            <Play className="w-3.5 h-3.5" />
          ),
        action: () =>
          setRecordingState(
            recordingState === 'recording' ? 'paused' : 'recording'
          ),
      },
      {
        id: 'viz-mode',
        label: `Switch Time Core to ${playbackMode === 'live' ? 'Replay' : 'Live'} Mode`,
        category: 'Visualization',
        icon: <Activity className="w-3.5 h-3.5" />,
        action: () => setPlaybackMode(playbackMode === 'live' ? 'replay' : 'live'),
      },
    ];

    const taskCmds: CommandItem[] = tasks.map((t) => ({
      id: `task-${t.id}`,
      label: `Focus Task: ${t.name} (${t.id})`,
      category: 'Tasks',
      icon: <Activity className="w-3.5 h-3.5 text-sage" />,
      action: () => {
        selectTask(t.id);
        navigate('/');
      },
    }));

    const incidentCmds: CommandItem[] = incidents.slice(0, 8).map((inc) => ({
      id: `inc-${inc.id}`,
      label: `Investigate Incident ${inc.id} (${inc.faultType.replace('_', ' ')})`,
      category: 'Incidents',
      icon: <Archive className="w-3.5 h-3.5 text-burnt" />,
      action: () => {
        selectIncident(inc.id);
        navigate(`/vault/${inc.id}`);
      },
    }));

    return [...base, ...incidentCmds, ...taskCmds];
  }, [
    incidents,
    navigate,
    playbackMode,
    recordingState,
    selectIncident,
    selectTask,
    setPlaybackMode,
    setRecordingState,
    tasks,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, commandPaletteOpen]);

  if (!commandPaletteOpen) return null;

  const runSelected = (item: CommandItem | undefined) => {
    if (!item) return;
    item.action();
    setCommandPaletteOpen(false);
    setQuery('');
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-start justify-center pt-20 px-4"
      onClick={() => setCommandPaletteOpen(false)}
      role="dialog"
      aria-label="Command Palette"
    >
      <div
        className="w-full max-w-xl border border-hairline bg-elevated shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 border-b border-hairline bg-slatebase">
          <Search className="w-4 h-4 text-stone" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIndex((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runSelected(filtered[selectedIndex]);
              }
            }}
            placeholder="Type a command, route, task ID, or incident..."
            className="w-full bg-transparent text-sm font-mono text-ivory placeholder:text-muted focus:outline-none"
          />
          <span className="text-[10px] font-mono text-muted border border-hairline px-1.5 py-0.5">
            ESC
          </span>
        </div>

        <div className="max-h-80 overflow-y-auto divide-y divide-hairline/40">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs font-mono text-muted">
              No matching commands found.
            </div>
          ) : (
            filtered.map((cmd, idx) => (
              <button
                key={cmd.id}
                type="button"
                onClick={() => runSelected(cmd)}
                className={`w-full px-3.5 py-2.5 flex items-center justify-between text-left transition-colors ${
                  idx === selectedIndex
                    ? 'bg-burnt/15 text-ivory'
                    : 'text-stone hover:bg-slatebase hover:text-ivory'
                }`}
              >
                <span className="flex items-center gap-2.5 text-xs font-mono">
                  {cmd.icon}
                  <span>{cmd.label}</span>
                </span>
                <span className="text-[10px] font-mono uppercase tracking-wider text-muted">
                  {cmd.category}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
