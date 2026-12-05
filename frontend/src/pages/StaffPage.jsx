import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PageHeader } from '@/components/PageHeader';
import { useAuth } from '@/features/auth/auth-context';
import { ROLE_LABELS, ROLES } from '@/features/auth/roles';
import { AddStaffDialog } from '@/features/staff/StaffDialogs';
import { StaffStats } from '@/features/staff/StaffStats';
import { StaffTable } from '@/features/staff/StaffTable';
import { useStaffList } from '@/features/staff/use-staff';
import { useListParams } from '@/hooks/use-list-params';

const PAGE_SIZE = 10;
// Radix Select does not allow an empty item value, so "all" stands for no filter.
const ALL = 'all';
const ROLE_OPTIONS = [
  { value: ALL, label: 'All roles' },
  ...ROLES.map((role) => ({ value: role, label: ROLE_LABELS[role] })),
];
const STATUS_OPTIONS = [
  { value: ALL, label: 'All statuses' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];
const FILTER_DEFAULTS = { role: '', status: '' };

function FilterSelect({ label, value, options, onChange }) {
  return (
    <Select value={value || ALL} onValueChange={(next) => onChange(next === ALL ? '' : next)}>
      <SelectTrigger className="w-36" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function StaffPage() {
  const { user } = useAuth();
  const { page, filters, searchInput, setSearchInput, setPage, setFilters } =
    useListParams(FILTER_DEFAULTS);
  const staffQuery = useStaffList({ page, limit: PAGE_SIZE, ...filters });
  const [adding, setAdding] = useState(false);

  return (
    <div className="grid gap-6">
      <PageHeader
        title="Staff"
        description="Create staff accounts and manage their roles and access."
        actions={
          <Button onClick={() => setAdding(true)}>
            <UserPlus aria-hidden="true" />
            Add staff
          </Button>
        }
      />

      <StaffStats />

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Staff accounts</h2>
          </CardTitle>
          <CardDescription>
            Changing a role or password, or deactivating an account, signs that person out
            right away.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <Input
              type="search"
              className="min-w-60 flex-1"
              placeholder="Search by name or email"
              aria-label="Search staff"
              maxLength={100}
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
            />
            <FilterSelect
              label="Filter by role"
              value={filters.role}
              options={ROLE_OPTIONS}
              onChange={(role) => setFilters({ role })}
            />
            <FilterSelect
              label="Filter by status"
              value={filters.status}
              options={STATUS_OPTIONS}
              onChange={(status) => setFilters({ status })}
            />
          </div>

          <StaffTable query={staffQuery} currentUserId={user.id} onPageChange={setPage} />
        </CardContent>
      </Card>

      {adding && <AddStaffDialog onClose={() => setAdding(false)} />}
    </div>
  );
}
