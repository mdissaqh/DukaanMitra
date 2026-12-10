import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Settings } from 'lucide-react';
import { toast } from 'sonner';
import { MITHU_MODES, type MithuMode } from '@dukaanmitra/shared';
import { apiFetch } from '@/lib/api';
import { queryKeys } from '@/lib/queryKeys';
import { useAppStore } from '@/stores/appStore';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function SettingsPage() {
  const queryClient = useQueryClient();
  const { mithuMode, setMithuMode, user } = useAppStore();

  const { data } = useQuery({
    queryKey: queryKeys.store,
    queryFn: () =>
      apiFetch<{
        store: {
          name: string;
          ownerName: string;
          phone: string;
          address: string | null;
          gstin: string | null;
          mithuMode: MithuMode;
        };
      }>('/store'),
  });

  const mutation = useMutation({
    mutationFn: (mode: MithuMode) =>
      apiFetch<{ store: { mithuMode: MithuMode } }>('/store', {
        method: 'PATCH',
        body: JSON.stringify({ mithuMode: mode }),
      }),
    onSuccess: (res) => {
      setMithuMode(res.store.mithuMode);
      void queryClient.invalidateQueries({ queryKey: queryKeys.store });
      void queryClient.invalidateQueries({ queryKey: queryKeys.dashboard });
      toast.success(`Mithu personality set to "${res.store.mithuMode}"`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Update failed'),
  });

  const activeMode = data?.store.mithuMode ?? mithuMode;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Settings className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Store Settings</h1>
          <p className="text-sm text-muted-foreground">
            Configure Mithu&apos;s personality mode, store profile, and currency/tax defaults.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Mithu Personality Mode</CardTitle>
          <CardDescription>
            Choose how Mithu speaks with your neighbourhood customers.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          {MITHU_MODES.map((mode) => (
            <Button
              key={mode}
              variant={activeMode === mode ? 'default' : 'outline'}
              className="h-auto py-4 flex-col items-start text-left gap-1"
              disabled={mutation.isPending}
              onClick={() => mutation.mutate(mode)}
            >
              <span className="capitalize font-semibold">{mode}</span>
              <span className="text-xs opacity-80 font-normal">
                {mode === 'charming' && 'Warm, witty & lightly playful Hinglish'}
                {mode === 'friendly' && 'Cheerful & helpful neighbourhood tone'}
                {mode === 'professional' && 'Polite, crisp & business-focused'}
              </span>
            </Button>
          ))}
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Store Profile</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              <span className="text-muted-foreground">Store:</span>{' '}
              <strong>{data?.store.name}</strong>
            </p>
            <p>
              <span className="text-muted-foreground">Owner:</span> {data?.store.ownerName}
            </p>
            <p>
              <span className="text-muted-foreground">GSTIN:</span>{' '}
              <span className="font-mono">{data?.store.gstin ?? 'N/A'}</span>
            </p>
            <p>
              <span className="text-muted-foreground">Currency:</span> INR (₹, paise precision)
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Active Session</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              <span className="text-muted-foreground">Signed in as:</span>{' '}
              <strong>{user?.name}</strong>
            </p>
            <p>
              <span className="text-muted-foreground">Email:</span> {user?.email}
            </p>
            <p>
              <span className="text-muted-foreground">Role:</span>{' '}
              <span className="capitalize font-medium">{user?.role}</span>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
