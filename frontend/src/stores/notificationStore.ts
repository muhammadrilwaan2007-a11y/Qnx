import { create } from 'zustand';
import type { NotificationItem } from '../types';

interface NotificationState {
  items: NotificationItem[];
  push: (item: Omit<NotificationItem, 'id' | 'timestamp' | 'read'>) => void;
  markAllRead: () => void;
  clearAll: () => void;
}

export const useNotificationStore = create<NotificationState>((set) => ({
  items: [
    {
      id: 'notif-init',
      title: 'Observatory Ready',
      message: 'Demo simulation engine initialized with 5 QNX-800 tasks.',
      severity: 'info',
      timestamp: new Date().toISOString(),
      read: true,
    },
  ],
  push: (item) =>
    set((state) => ({
      items: [
        {
          ...item,
          id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
          read: false,
        },
        ...state.items.slice(0, 29),
      ],
    })),
  markAllRead: () =>
    set((state) => ({
      items: state.items.map((n) => ({ ...n, read: true })),
    })),
  clearAll: () => set({ items: [] }),
}));
