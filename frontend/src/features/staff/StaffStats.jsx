import {
  BriefcaseBusiness,
  MonitorSmartphone,
  ShieldCheck,
  ShoppingCart,
  UserCheck,
  Users,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { FormAlert } from '@/components/form/FormAlert';
import { useStaffStats } from './use-staff';

const STAT_ITEMS = [
  { label: 'Total staff', icon: Users, value: (stats) => stats.totalUsers },
  { label: 'Active staff', icon: UserCheck, value: (stats) => stats.activeUsers },
  { label: 'Active sessions', icon: MonitorSmartphone, value: (stats) => stats.activeSessions },
  { label: 'Super admins', icon: ShieldCheck, value: (stats) => stats.byRole.super_admin },
  { label: 'Managers', icon: BriefcaseBusiness, value: (stats) => stats.byRole.manager },
  { label: 'Cashiers', icon: ShoppingCart, value: (stats) => stats.byRole.cashier },
];

const numberFormatter = new Intl.NumberFormat();

export function StaffStats() {
  const { data: stats, error } = useStaffStats();

  if (error) {
    return <FormAlert message={error.message} />;
  }

  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
      {STAT_ITEMS.map(({ label, icon: Icon, value }) => (
        <Card key={label} className="gap-2 py-4" role="group" aria-label={label}>
          <CardHeader className="flex items-center justify-between px-4">
            <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
            <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
          </CardHeader>
          <CardContent className="px-4">
            {stats ? (
              <p className="text-2xl font-semibold tabular-nums">
                {numberFormatter.format(value(stats))}
              </p>
            ) : (
              <Skeleton className="h-8 w-16" />
            )}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
