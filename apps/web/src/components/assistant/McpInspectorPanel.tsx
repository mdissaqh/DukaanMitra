import { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Cpu, Loader2, XCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import type { McpServerDomain } from '@dukaanmitra/shared';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { LiveMcpToolItem } from '@/stores/chatStore';

const SERVER_LABELS: Record<McpServerDomain, { label: string; badgeClass: string }> = {
  memory: { label: 'Customer Memory MCP', badgeClass: 'bg-purple-500/10 text-purple-700' },
  inventory: { label: 'Inventory MCP', badgeClass: 'bg-amber-500/15 text-amber-800' },
  billing: { label: 'Billing MCP', badgeClass: 'bg-emerald-500/15 text-emerald-800' },
  supplier: { label: 'Supplier MCP', badgeClass: 'bg-sky-500/15 text-sky-800' },
};

export interface HistoricalMcpActivityItem {
  id: string;
  server: string;
  toolName: string;
  ok: boolean;
  durationMs: number;
  inputSummary?: Record<string, unknown> | null;
  outputSummary?: Record<string, unknown> | null;
  errorMessage?: string | null;
  createdAt: string;
}

interface McpInspectorPanelProps {
  liveTools: LiveMcpToolItem[];
  persistedTools?: Array<{
    toolName: string;
    server: string;
    ok: boolean;
    durationMs: number;
    summary: string;
  }>;
  historicalTools?: HistoricalMcpActivityItem[];
  agentStatus: string;
}

interface DisplayToolItem {
  key: string;
  server: McpServerDomain;
  tool: string;
  reason?: string;
  status: 'running' | 'completed' | 'failed';
  durationMs?: number;
  timestamp?: string;
  inputSummary?: Record<string, unknown> | null;
  outputSummary?: Record<string, unknown> | null;
  summary?: string;
  errorMessage?: string | null;
}

function formatTime(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function McpInspectorPanel({
  liveTools,
  persistedTools = [],
  historicalTools = [],
  agentStatus,
}: McpInspectorPanelProps) {
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());

  const toggleExpand = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  let items: DisplayToolItem[] = [];
  if (liveTools.length > 0) {
    items = liveTools.map((t) => ({
      key: t.callId,
      server: t.server,
      tool: t.tool,
      reason: t.reason,
      status: t.status,
      durationMs: t.durationMs,
      timestamp: t.timestamp,
      inputSummary: t.inputSummary,
      outputSummary: t.outputSummary,
      summary: t.summary,
      errorMessage: t.errorMessage,
    }));
  } else if (persistedTools.length > 0) {
    items = persistedTools.map((t, idx) => ({
      key: `${t.toolName}-${idx}`,
      server: (t.server as McpServerDomain) || 'inventory',
      tool: t.toolName,
      status: t.ok ? 'completed' : 'failed',
      durationMs: t.durationMs,
      summary: t.summary,
    }));
  } else if (historicalTools.length > 0) {
    items = historicalTools.slice(0, 15).map((t) => ({
      key: t.id,
      server: (t.server as McpServerDomain) || 'inventory',
      tool: t.toolName,
      status: t.ok ? 'completed' : 'failed',
      durationMs: t.durationMs,
      timestamp: t.createdAt,
      inputSummary: t.inputSummary,
      outputSummary: t.outputSummary,
      errorMessage: t.errorMessage,
    }));
  }

  return (
    <Card className="flex flex-col" data-testid="mcp-activity-inspector">
      <CardHeader className="pb-3 border-b">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm flex items-center gap-2">
            <Cpu className="h-4 w-4 text-primary" />
            MCP Activity Inspector
          </CardTitle>
          {agentStatus !== 'idle' ? (
            <Badge variant="default" className="text-[10px] gap-1">
              <Loader2 className="h-3 w-3 animate-spin" />
              Executing
            </Badge>
          ) : (
            <Badge variant="secondary" className="text-[10px]">
              {items.length > 0 ? `${items.length} calls` : 'Waiting'}
            </Badge>
          )}
        </div>
        <CardDescription className="text-xs">
          Real-time Streamable HTTP MCP tool calls executed by Mithu
        </CardDescription>
      </CardHeader>

      <CardContent className="p-3 max-h-[380px] overflow-y-auto space-y-2.5">
        {items.length === 0 ? (
          <div className="py-8 text-center space-y-1.5">
            <Cpu className="h-7 w-7 mx-auto text-muted-foreground/50" />
            <p className="text-xs font-medium text-muted-foreground">
              Waiting for Mithu tool calls
            </p>
            <p className="text-[11px] text-muted-foreground/80">
              Send a message to watch Mithu query Memory, Inventory, Billing &amp; Supplier MCPs.
            </p>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {items.map((item) => {
              const serverMeta = SERVER_LABELS[item.server] ?? SERVER_LABELS.inventory;
              const isExpanded = expandedKeys.has(item.key);
              const timeStr = formatTime(item.timestamp);
              const hasDetails = Boolean(
                item.inputSummary || item.outputSummary || item.summary || item.errorMessage,
              );

              return (
                <motion.div
                  key={item.key}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  data-testid="mcp-tool-call-item"
                  className="rounded-lg border bg-secondary/25 p-2.5 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-semibold ${serverMeta.badgeClass}`}
                    >
                      {serverMeta.label}
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      {timeStr && (
                        <span className="font-mono text-[10px] text-muted-foreground">
                          {timeStr}
                        </span>
                      )}
                      {item.durationMs !== undefined && (
                        <span className="font-mono text-muted-foreground">{item.durationMs}ms</span>
                      )}
                      {item.status === 'running' && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                      )}
                      {item.status === 'completed' && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                      )}
                      {item.status === 'failed' && (
                        <XCircle className="h-3.5 w-3.5 text-destructive" />
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <p className="font-mono text-xs font-semibold text-foreground truncate">
                      {item.tool}
                    </p>
                    {hasDetails && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(item.key)}
                        className="inline-flex items-center gap-0.5 text-[10px] text-primary hover:underline shrink-0"
                      >
                        {isExpanded ? (
                          <>
                            <ChevronDown className="h-3 w-3" />
                            Hide I/O
                          </>
                        ) : (
                          <>
                            <ChevronRight className="h-3 w-3" />
                            Inspect I/O
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {item.reason && (
                    <p className="text-[11px] text-muted-foreground leading-snug">{item.reason}</p>
                  )}

                  {item.errorMessage && (
                    <p className="text-[11px] text-destructive bg-destructive/10 rounded px-2 py-1">
                      {item.errorMessage}
                    </p>
                  )}

                  {isExpanded && hasDetails && (
                    <div className="space-y-1.5 pt-1 border-t text-[10px] font-mono">
                      {item.inputSummary && (
                        <div>
                          <p className="text-muted-foreground font-sans font-semibold mb-0.5">
                            Input Arguments
                          </p>
                          <pre className="rounded bg-background/80 border p-1.5 overflow-x-auto max-h-28">
                            {JSON.stringify(item.inputSummary, null, 2)}
                          </pre>
                        </div>
                      )}
                      {(item.outputSummary || item.summary) && (
                        <div>
                          <p className="text-muted-foreground font-sans font-semibold mb-0.5">
                            Tool Output
                          </p>
                          <pre className="rounded bg-background/80 border p-1.5 overflow-x-auto max-h-28">
                            {item.outputSummary
                              ? JSON.stringify(item.outputSummary, null, 2)
                              : item.summary}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
      </CardContent>
    </Card>
  );
}
