import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sliders, Globe, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { MITHU_MODES, type MithuMode } from '@dukaanmitra/shared';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';
import { useAppStore } from '@/stores/appStore';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const REORDER_MODES = [
  {
    id: 'require_approval',
    label: 'Auto-Create PO & Require Approval',
    desc: 'Automatically creates Purchase Order & draft message; owner reviews before sending.',
  },
  {
    id: 'auto_create_po',
    label: 'Auto-Create Draft Only',
    desc: 'Creates Purchase Order in PostgreSQL without queuing outbound dispatch.',
  },
  {
    id: 'auto_send',
    label: 'Auto-Send (When Provider Configured)',
    desc: 'Automatically transmits via WhatsApp Cloud API if credentials exist; otherwise keeps draft.',
  },
] as const;

export function AssistantSettingsPage() {
  const queryClient = useQueryClient();
  const { mithuMode, setMithuMode } = useAppStore();

  const { data } = useQuery({
    queryKey: queryKeys.store,
    queryFn: () =>
      apiFetch<{
        store: {
          mithuMode: MithuMode;
          reorderAutomationMode: string;
          autoReceiveOnApproval: boolean;
        };
      }>('/store'),
  });

  const updateMutation = useMutation({
    mutationFn: (payload: {
      mithuMode?: MithuMode;
      reorderAutomationMode?: string;
      autoReceiveOnApproval?: boolean;
    }) =>
      apiFetch<{
        store: {
          mithuMode: MithuMode;
          reorderAutomationMode: string;
          autoReceiveOnApproval: boolean;
        };
      }>('/store', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setMithuMode(res.store.mithuMode);
      void queryClient.invalidateQueries({ queryKey: queryKeys.store });
      toast.success('Assistant & automation settings updated');
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Update failed'),
  });

  const activeMode = data?.store.mithuMode ?? mithuMode;
  const activeReorder = data?.store.reorderAutomationMode ?? 'require_approval';
  const autoReceiveOnApproval = data?.store.autoReceiveOnApproval ?? true;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Sliders className="h-5 w-5 text-primary" />
          Assistant &amp; Automation Settings
        </h1>
        <p className="text-sm text-muted-foreground">
          Configure Mithu&apos;s personality, dynamic language matching, and supplier reorder rules.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Mithu Personality Mode</CardTitle>
          <CardDescription>
            Always adapts dynamically to the customer&apos;s language (English, Hinglish, Hindi, Kannada).
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          {MITHU_MODES.map((mode) => (
            <Button
              key={mode}
              variant={activeMode === mode ? 'default' : 'outline'}
              className="h-auto py-4 flex-col items-start text-left gap-1"
              disabled={updateMutation.isPending}
              onClick={() => updateMutation.mutate({ mithuMode: mode })}
            >
              <span className="capitalize font-semibold">{mode}</span>
              <span className="text-xs opacity-80 font-normal">
                {mode === 'charming' && 'Warm, witty & lightly playful'}
                {mode === 'friendly' && 'Cheerful & helpful'}
                {mode === 'professional' && 'Polite, crisp & formal'}
              </span>
            </Button>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <RefreshCw className="h-4 w-4 text-primary" />
            Automated Supplier Reorder Policy
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            {REORDER_MODES.map((rm) => (
              <Button
                key={rm.id}
                variant={activeReorder === rm.id ? 'default' : 'outline'}
                className="h-auto py-4 flex-col items-start text-left gap-1 whitespace-normal"
                disabled={updateMutation.isPending}
                onClick={() => updateMutation.mutate({ reorderAutomationMode: rm.id })}
              >
                <span className="font-semibold text-xs">{rm.label}</span>
                <span className="text-[11px] opacity-80 font-normal">{rm.desc}</span>
              </Button>
            ))}
          </div>

          <div className="flex items-center justify-between rounded-xl border bg-secondary/20 p-3">
            <div>
              <p className="text-sm font-medium">Auto-receive stock on supplier approval</p>
              <p className="text-xs text-muted-foreground">
                When enabled, approving a Purchase Order immediately increments store inventory by
                approved quantity; otherwise use &ldquo;Receive Goods&rdquo;.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant={autoReceiveOnApproval ? 'default' : 'outline'}
              disabled={updateMutation.isPending}
              onClick={() =>
                updateMutation.mutate({ autoReceiveOnApproval: !autoReceiveOnApproval })
              }
            >
              {autoReceiveOnApproval ? 'Enabled' : 'Manual Receipt'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Globe className="h-4 w-4 text-primary" />
            Language Detection Policy
          </CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground space-y-1.5">
          <p>• English messages receive natural English responses (zero forced Hinglish).</p>
          <p>• Romanized Hinglish messages receive natural Hinglish responses.</p>
          <p>• Devanagari Hindi and Kannada script messages receive native script responses.</p>
        </CardContent>
      </Card>
    </div>
  );
}
