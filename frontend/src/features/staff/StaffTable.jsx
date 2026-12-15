import { useState } from 'react';
import {
  Ellipsis,
  KeyRound,
  LogOut,
  Pencil,
  SlidersHorizontal,
  UserCheck,
  UserX,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { DataTable } from '@/components/data-table/DataTable';
import { StatusBadge } from '@/components/StatusBadge';
import { UserAvatar } from '@/components/UserAvatar';
import { formatDate } from '@/lib/format';
import { ROLE_LABELS, ROLES } from '@/features/auth/roles';
import { EditStaffDialog, PermissionsDialog, SetPasswordDialog } from './StaffDialogs';
import { useChangeStaffRole, useRevokeStaffSessions, useUpdateStaff } from './use-staff';

/** Row actions have no form to show an error in, so a failure becomes a toast. */
async function runRowAction(mutation, variables) {
  try {
    await mutation.mutateAsync(variables);
  } catch (error) {
    toast.error(error.message);
  }
}

function RoleSelect({ member, disabled }) {
  const changeRole = useChangeStaffRole();

  return (
    <Select
      value={changeRole.isPending ? changeRole.variables.role : member.role}
      onValueChange={(role) => runRowAction(changeRole, { userId: member.id, role })}
      disabled={disabled || changeRole.isPending}
    >
      <SelectTrigger size="sm" className="w-32" aria-label={`Role for ${member.email}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {ROLES.map((role) => (
          <SelectItem key={role} value={role}>
            {ROLE_LABELS[role]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function StaffActions({ member }) {
  const updateStaff = useUpdateStaff();
  const revokeSessions = useRevokeStaffSessions();
  const [dialog, setDialog] = useState(null);
  const pending = updateStaff.isPending || revokeSessions.isPending;
  const closeDialog = () => setDialog(null);

  const statusAction = member.isActive
    ? {
        label: 'Deactivate',
        icon: UserX,
        description: `${member.name} is signed out and cannot sign in until the account is activated again.`,
      }
    : { label: 'Activate', icon: UserCheck, description: `${member.name} can sign in again.` };

  return (
    <>
      {/* Not modal, so the dialogs opened from it manage focus and pointer events on their own. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            disabled={pending}
            aria-label={`Actions for ${member.email}`}
          >
            {pending ? <Spinner label="Updating" /> : <Ellipsis aria-hidden="true" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setDialog('edit')}>
            <Pencil aria-hidden="true" />
            Edit name
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog('password')}>
            <KeyRound aria-hidden="true" />
            Set password
          </DropdownMenuItem>
          {member.role !== 'super_admin' && (
            <DropdownMenuItem onSelect={() => setDialog('permissions')}>
              <SlidersHorizontal aria-hidden="true" />
              Permissions
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            disabled={member.activeSessions === 0}
            onSelect={() => setDialog('sessions')}
          >
            <LogOut aria-hidden="true" />
            Sign out everywhere
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant={member.isActive ? 'destructive' : 'default'}
            onSelect={() => setDialog('status')}
          >
            <statusAction.icon aria-hidden="true" />
            {statusAction.label}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {dialog === 'edit' && <EditStaffDialog member={member} onClose={closeDialog} />}
      {dialog === 'password' && <SetPasswordDialog member={member} onClose={closeDialog} />}
      {dialog === 'permissions' && <PermissionsDialog member={member} onClose={closeDialog} />}
      <ConfirmDialog
        open={dialog === 'sessions'}
        onOpenChange={closeDialog}
        title="Sign out everywhere?"
        description={`${member.name} (${member.email}) will be signed out on every device.`}
        confirmLabel="Sign out everywhere"
        destructive
        onConfirm={() => runRowAction(revokeSessions, member.id)}
      />
      <ConfirmDialog
        open={dialog === 'status'}
        onOpenChange={closeDialog}
        title={`${statusAction.label} account?`}
        description={statusAction.description}
        confirmLabel={statusAction.label}
        destructive={member.isActive}
        onConfirm={() =>
          runRowAction(updateStaff, { userId: member.id, isActive: !member.isActive })
        }
      />
    </>
  );
}

export function StaffTable({ query, currentUserId, onPageChange }) {
  const columns = [
    {
      id: 'name',
      header: 'Name',
      cell: (member) => (
        <div className="flex items-center gap-3">
          <UserAvatar user={member} className="hidden sm:inline-flex" />
          <div className="min-w-0">
            <p className="flex items-center gap-2 font-medium">
              {member.name}
              {member.id === currentUserId && <Badge variant="secondary">You</Badge>}
            </p>
            <p className="text-muted-foreground">{member.email}</p>
          </div>
        </div>
      ),
    },
    {
      id: 'role',
      header: 'Role',
      cell: (member) => <RoleSelect member={member} disabled={member.id === currentUserId} />,
    },
    {
      id: 'status',
      header: 'Status',
      cell: (member) => <StatusBadge status={member.isActive ? 'active' : 'inactive'} />,
    },
    {
      id: 'sessions',
      header: 'Sessions',
      className: 'hidden text-right tabular-nums md:table-cell',
      cell: (member) => member.activeSessions,
    },
    {
      id: 'created',
      header: 'Added',
      className: 'hidden text-muted-foreground lg:table-cell',
      cell: (member) => formatDate(member.createdAt),
    },
    {
      id: 'actions',
      header: <span className="sr-only">Actions</span>,
      className: 'text-right',
      cell: (member) => member.id !== currentUserId && <StaffActions member={member} />,
    },
  ];

  return (
    <DataTable
      caption="Staff"
      columns={columns}
      rows={query.data?.users}
      query={query}
      pagination={query.data?.pagination}
      onPageChange={onPageChange}
      emptyMessage="No staff match your filters."
    />
  );
}
