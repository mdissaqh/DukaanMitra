import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, CheckCircle2, XCircle } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface ActivityResponse {
  mcpLogs: Array<{
    id: string;
    server: string;
    toolName: string;
    ok: boolean;
    durationMs: number;
    createdAt: string;
  }>;
  agentRuns: Array<{
    id: string;
    model: string;
    personalityMode: string;
    status: string;
    latencyMs: number | null;
    createdAt: string;
  }>;
  inventoryMovements: Array<{
    id: string;
    productName: string;
    deltaQuantity: number;
    balanceAfter: number;
    reason: string;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    actorType: string;
    action: string;
    entityType: string;
    createdAt: string;
  }>;
  timeline?: Array<{
    id: string;
    kind: 'agent_run' | 'inventory_movement' | 'audit';
    title: string;
    detail: string;
    createdAt: string;
  }>;
}

export function ActivityPage() {
  const [tab, setTab] = useState<'timeline' | 'mcp' | 'agent' | 'movements' | 'audit'>('timeline');

  const { data } = useQuery({
    queryKey: queryKeys.activity,
    queryFn: () => apiFetch<ActivityResponse>('/activity'),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Activity className="h-5 w-5 text-primary" />
            Activity &amp; Observability
          </h1>
          <p className="text-sm text-muted-foreground">
            Real PostgreSQL logs for MCP tool calls, Gemini agent runs, stock movements &amp; audits.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              ['timeline', 'Timeline'],
              ['mcp', 'MCP Tools'],
              ['agent', 'Agent Runs'],
              ['movements', 'Stock Ledger'],
              ['audit', 'Audit Trail'],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              size="sm"
              variant={tab === key ? 'default' : 'outline'}
              onClick={() => setTab(key)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {tab === 'timeline' && (
            <div className="divide-y">
              {data?.timeline?.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between px-4 py-3 text-xs">
                  <div>
                    <p className="font-semibold text-foreground">{ev.title}</p>
                    <p className="text-muted-foreground">{ev.detail}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant="outline" className="capitalize">
                      {ev.kind.replace('_', ' ')}
                    </Badge>
                    <span className="text-muted-foreground">
                      {new Date(ev.createdAt).toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {tab === 'mcp' && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>MCP Server</TableHead>
                  <TableHead>Tool</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data?.mcpLogs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell>
                      <Badge variant="secondary" className="capitalize">
                        {log.server}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs font-semibold">
                      {log.toolName}
                    </TableCell>
                    <TableCell>
                      {log.ok ? (
                        <span className="inline-flex items-center gap-1 text-xs text-success">
                          <CheckCircle2 className="h-3.5 w-3.5" /> OK
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-destructive">
                          <XCircle className="h-3.5 w-3.5" /> Failed
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{log.durationMs}ms</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(log.createdAt).toLocaleString('en-IN')}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          {tab === 'agent' && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Model</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Latency</TableHead>
                  <TableHead>Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data?.agentRuns.map((run) => (
                  <TableRow key={run.id}>
                    <TableCell className="font-mono text-xs">{run.model}</TableCell>
                    <TableCell className="capitalize text-xs">{run.personalityMode}</TableCell>
                    <TableCell>
                      <Badge variant={run.status === 'completed' ? 'success' : 'destructive'}>
                        {run.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {run.latencyMs ? `${run.latencyMs}ms` : '—'}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(run.createdAt).toLocaleString('en-IN')}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          {tab === 'movements' && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Product</TableHead>
                  <TableHead>Delta</TableHead>
                  <TableHead>Balance</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data?.inventoryMovements.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="font-medium">{m.productName}</TableCell>
                    <TableCell className="font-mono">
                      {m.deltaQuantity > 0 ? `+${m.deltaQuantity}` : m.deltaQuantity}
                    </TableCell>
                    <TableCell className="font-mono">{m.balanceAfter}</TableCell>
                    <TableCell className="text-xs">{m.reason}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(m.createdAt).toLocaleString('en-IN')}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          {tab === 'audit' && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Action</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Entity</TableHead>
                  <TableHead>Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data?.auditLogs.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="font-mono text-xs font-semibold">{a.action}</TableCell>
                    <TableCell className="capitalize text-xs">{a.actorType}</TableCell>
                    <TableCell className="text-xs">{a.entityType}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(a.createdAt).toLocaleString('en-IN')}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
