import { useQuery } from '@tanstack/react-query';
import { UserCheck, Shield, Mail, Phone, Activity } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface SellerItem {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: string;
  isActive: boolean;
  lastLoginAt: string | null;
  actionsHandled: number;
}

export function SellersPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['sellers'],
    queryFn: () => apiFetch<{ sellers: SellerItem[] }>('/sellers'),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <UserCheck className="h-5 w-5 text-primary" />
          Sellers &amp; Store Staff
        </h1>
        <p className="text-sm text-muted-foreground">
          Store employees authorized to manage inventory, billing, and customer orders.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data?.sellers.map((s) => (
          <Card key={s.id}>
            <CardHeader className="pb-2">
              <div className="flex items-start justify-between">
                <div>
                  <CardTitle className="text-base">{s.name}</CardTitle>
                  <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-1">
                    <Mail className="h-3 w-3" /> {s.email}
                  </p>
                </div>
                <Badge variant={s.role === 'owner' ? 'default' : 'secondary'} className="capitalize">
                  <Shield className="h-3 w-3 mr-1" />
                  {s.role}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-2 text-xs pt-2">
              {s.phone && (
                <p className="text-muted-foreground flex items-center gap-1.5 font-mono">
                  <Phone className="h-3 w-3" /> {s.phone}
                </p>
              )}
              <div className="flex items-center justify-between pt-2 border-t">
                <span className="text-muted-foreground flex items-center gap-1">
                  <Activity className="h-3.5 w-3.5 text-primary" /> Actions Handled
                </span>
                <span className="font-mono font-semibold">{s.actionsHandled}</span>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Staff Member</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Actions Handled</TableHead>
                <TableHead>Last Active</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                    Loading store staff…
                  </TableCell>
                </TableRow>
              ) : (
                data?.sellers.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-medium">{s.name}</TableCell>
                    <TableCell className="capitalize text-xs">{s.role}</TableCell>
                    <TableCell>
                      <Badge variant={s.isActive ? 'success' : 'secondary'}>
                        {s.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono">{s.actionsHandled}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {s.lastLoginAt ? new Date(s.lastLoginAt).toLocaleString('en-IN') : 'Demo Active'}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
