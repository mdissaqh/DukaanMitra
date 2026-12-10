import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Store, Sparkles, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { loginSchema, type LoginInput } from '@dukaanmitra/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { apiFetch } from '@/lib/api';
import { useAppStore, type AuthUser } from '@/stores/appStore';

export function LoginPage() {
  const setUser = useAppStore((s) => s.setUser);
  const [demoLoading, setDemoLoading] = useState<'owner' | 'staff' | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: LoginInput) => {
    try {
      const data = await apiFetch<{ user: AuthUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(values),
      });
      setUser(data.user);
      toast.success(`Namaste ${data.user.name}!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Login failed');
    }
  };

  const handleDemoLogin = async (role: 'owner' | 'staff') => {
    setDemoLoading(role);
    try {
      const data = await apiFetch<{ user: AuthUser }>('/auth/demo-login', {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      setUser(data.user);
      toast.success(`Signed in as ${data.user.name} (${data.user.role})`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Demo login unavailable');
    } finally {
      setDemoLoading(null);
    }
  };

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-soft">
            <Store className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">DukaanMitra</h1>
          <p className="text-sm text-muted-foreground">
            Your AI-powered neighbourhood kirana store cockpit
          </p>
        </div>

        <Card className="shadow-elevated">
          <CardHeader>
            <CardTitle>Sign in to your store</CardTitle>
            <CardDescription>
              Use your store credentials or launch instant local hackathon demo access.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">Email</label>
                <Input
                  type="email"
                  placeholder="owner@sharmakirana.in"
                  {...register('email')}
                />
                {errors.email && (
                  <p className="text-xs text-destructive">{errors.email.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">Password</label>
                <Input type="password" placeholder="••••••••" {...register('password')} />
                {errors.password && (
                  <p className="text-xs text-destructive">{errors.password.message}</p>
                )}
              </div>

              <Button type="submit" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? 'Signing in…' : 'Sign In'}
              </Button>
            </form>

            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-card px-2 text-muted-foreground">Local Demo Access</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleDemoLogin('owner')}
                disabled={demoLoading !== null}
                className="gap-1.5"
              >
                <Sparkles className="h-4 w-4 text-primary" />
                {demoLoading === 'owner' ? 'Entering…' : 'Demo Owner'}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => void handleDemoLogin('staff')}
                disabled={demoLoading !== null}
                className="gap-1.5"
              >
                <ShieldCheck className="h-4 w-4 text-success" />
                {demoLoading === 'staff' ? 'Entering…' : 'Demo Staff'}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
