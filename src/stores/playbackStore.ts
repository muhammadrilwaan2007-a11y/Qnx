import { create } from 'zustand';

interface PlaybackState {
  isPlaying: boolean;
  cursorUs: number;
  speed: number;
  zoomLevel: number;
  mode: 'live' | 'replay';
  setPlaying: (playing: boolean) => void;
  setCursorUs: (us: number) => void;
  setSpeed: (speed: number) => void;
  setZoomLevel: (zoom: number) => void;
  setMode: (mode: 'live' | 'replay') => void;
  resetViewport: (startUs: number) => void;
}

export const usePlaybackStore = create<PlaybackState>((set) => ({
  isPlaying: false,
  cursorUs: 0,
  speed: 1,
  zoomLevel: 1,
  mode: 'live',
  setPlaying: (isPlaying) => set({ isPlaying }),
  setCursorUs: (cursorUs) => set({ cursorUs }),
  setSpeed: (speed) => set({ speed }),
  setZoomLevel: (zoomLevel) => set({ zoomLevel: Math.min(8, Math.max(1, zoomLevel)) }),
  setMode: (mode) => set({ mode }),
  resetViewport: (startUs) => set({ zoomLevel: 1, cursorUs: startUs, isPlaying: false }),
}));
