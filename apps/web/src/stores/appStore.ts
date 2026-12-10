import { create } from 'zustand';
import type { MithuMode, UserRole } from '@dukaanmitra/shared';

export interface AuthUser {
  id: string;
  storeId: string;
  email: string;
  name: string;
  role: UserRole;
}

interface AppState {
  user: AuthUser | null;
  mithuMode: MithuMode;
  socketConnected: boolean;
  unreadReorderCount: number;
  setUser: (user: AuthUser | null) => void;
  setMithuMode: (mode: MithuMode) => void;
  setSocketConnected: (connected: boolean) => void;
  incrementUnreadReorder: () => void;
  clearUnreadReorder: () => void;
}

export const useAppStore = create<AppState>((set) => ({
  user: null,
  mithuMode: 'charming',
  socketConnected: false,
  unreadReorderCount: 0,
  setUser: (user) => set({ user }),
  setMithuMode: (mithuMode) => set({ mithuMode }),
  setSocketConnected: (socketConnected) => set({ socketConnected }),
  incrementUnreadReorder: () =>
    set((s) => ({ unreadReorderCount: s.unreadReorderCount + 1 })),
  clearUnreadReorder: () => set({ unreadReorderCount: 0 }),
}));
