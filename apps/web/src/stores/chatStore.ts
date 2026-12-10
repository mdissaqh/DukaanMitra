import { create } from 'zustand';
import type { McpServerDomain } from '@dukaanmitra/shared';

export interface LiveMcpToolItem {
  callId: string;
  server: McpServerDomain;
  tool: string;
  reason: string;
  status: 'running' | 'completed' | 'failed';
  timestamp?: string;
  durationMs?: number;
  summary?: string;
  inputSummary?: Record<string, unknown>;
  outputSummary?: Record<string, unknown>;
  errorMessage?: string;
}

interface ChatRealtimeState {
  activeConversationId: string | null;
  agentStatus: 'idle' | 'thinking' | 'calling_tools' | 'streaming';
  streamingText: string;
  liveTools: LiveMcpToolItem[];
  needsConfirmation: boolean;

  setActiveConversationId: (id: string | null) => void;
  startRun: () => void;
  appendToken: (delta: string) => void;
  addToolStart: (item: Omit<LiveMcpToolItem, 'status'>) => void;
  finishTool: (
    callId: string,
    res: {
      ok: boolean;
      durationMs: number;
      summary: string;
      outputSummary?: Record<string, unknown>;
      errorMessage?: string;
      timestamp?: string;
    },
  ) => void;
  setNeedsConfirmation: (val: boolean) => void;
  completeRun: () => void;
  resetLiveState: () => void;
}

export const useChatStore = create<ChatRealtimeState>((set) => ({
  activeConversationId: null,
  agentStatus: 'idle',
  streamingText: '',
  liveTools: [],
  needsConfirmation: false,

  setActiveConversationId: (id) =>
    set({
      activeConversationId: id,
      agentStatus: 'idle',
      streamingText: '',
      liveTools: [],
      needsConfirmation: false,
    }),

  startRun: () =>
    set({
      agentStatus: 'thinking',
      streamingText: '',
      liveTools: [],
      needsConfirmation: false,
    }),

  appendToken: (delta) =>
    set((s) => ({
      agentStatus: 'streaming',
      streamingText: s.streamingText + delta,
    })),

  addToolStart: (item) =>
    set((s) => ({
      agentStatus: 'calling_tools',
      liveTools: [...s.liveTools, { ...item, status: 'running' }],
    })),

  finishTool: (callId, res) =>
    set((s) => ({
      liveTools: s.liveTools.map((t) =>
        t.callId === callId
          ? {
              ...t,
              status: res.ok ? 'completed' : 'failed',
              durationMs: res.durationMs,
              summary: res.summary,
              outputSummary: res.outputSummary,
              errorMessage: res.errorMessage,
              timestamp: res.timestamp ?? t.timestamp,
            }
          : t,
      ),
    })),

  setNeedsConfirmation: (val) => set({ needsConfirmation: val }),

  completeRun: () =>
    set({
      agentStatus: 'idle',
      streamingText: '',
    }),

  resetLiveState: () =>
    set({
      agentStatus: 'idle',
      streamingText: '',
      liveTools: [],
      needsConfirmation: false,
    }),
}));
