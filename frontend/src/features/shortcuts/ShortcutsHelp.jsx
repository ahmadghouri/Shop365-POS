import { useState } from 'react';
import { Link } from 'react-router';
import { Keyboard } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useAuth } from '@/features/auth/auth-context';
import { canAccess } from '@/features/auth/roles';
import {
  isCustomizable,
  keyNames,
  SHORTCUT_GROUPS,
  useShortcutList,
  useShortcuts,
} from './shortcuts';

export function Keys({ keys }) {
  return (
    <span className="flex shrink-0 gap-1">
      {keyNames(keys).map((name) => (
        <kbd
          key={name}
          className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs font-medium text-foreground"
        >
          {name}
        </kbd>
      ))}
    </span>
  );
}

/** Header button (and `?`) that lists the shortcuts the signed-in user can use, by group. */
export function ShortcutsHelp() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const shortcuts = useShortcutList();
  useShortcuts({ help: () => setOpen(true) });
  const groups = SHORTCUT_GROUPS.map((group) => ({
    ...group,
    shortcuts: shortcuts.filter((item) => item.group === group.id && canAccess(user, item)),
  })).filter((group) => group.shortcuts.length > 0);
  const canChange = groups.some((group) => group.shortcuts.some(isCustomizable));

  return (
    <>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Keyboard shortcuts"
              onClick={() => setOpen(true)}
            >
              <Keyboard aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Keyboard shortcuts (?)</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Keyboard shortcuts</DialogTitle>
            <DialogDescription>Press the keys shown to do the action.</DialogDescription>
          </DialogHeader>
          {canChange && (
            <p className="text-sm">
              <Link
                to="/profile#shortcuts"
                className="font-medium underline underline-offset-4"
                onClick={() => setOpen(false)}
              >
                Change my keys
              </Link>{' '}
              <span className="text-muted-foreground">for the till and receipt.</span>
            </p>
          )}
          {groups.map((group) => (
            <section key={group.id} aria-labelledby={`shortcuts-${group.id}`} className="grid gap-2">
              <div>
                <h3 id={`shortcuts-${group.id}`} className="font-semibold">
                  {group.label}
                </h3>
                <p className="text-sm text-muted-foreground">{group.description}</p>
              </div>
              <ul className="grid gap-1 text-sm">
                {group.shortcuts.map((shortcut) => (
                  <li key={shortcut.id} className="flex items-center justify-between gap-4">
                    <span>{shortcut.label}</span>
                    <Keys keys={shortcut.keys} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </DialogContent>
      </Dialog>
    </>
  );
}
