import { Link, matchPath, Outlet, useLocation, useNavigate } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar';
import { Toaster } from '@/components/ui/sonner';
import { UserAvatar } from '@/components/UserAvatar';
import { useAuth } from '@/features/auth/auth-context';
import { canAccess } from '@/features/auth/roles';
import { ShortcutsHelp } from '@/features/shortcuts/ShortcutsHelp';
import { useShortcuts } from '@/features/shortcuts/shortcuts';
import { Logo } from './Logo';
import { NAV_ITEMS } from './nav-items';
import { SignOutButton } from './SignOutButton';
import { ThemeToggle } from './ThemeToggle';

// Unlabeled links first, then each group in the order of its first link.
function groupNavItems(items) {
  const sections = [];
  for (const item of items) {
    const label = item.group ?? null;
    let section = sections.find((current) => current.label === label);
    if (!section) {
      section = { label, items: [] };
      sections.push(section);
    }
    section.items.push(item);
  }
  return sections.sort((a, b) => Number(a.label !== null) - Number(b.label !== null));
}

// The most specific match wins, so /inventory/movements does not also mark /inventory.
function findActivePath(items, pathname) {
  let activePath = null;
  for (const { to } of items) {
    const matches = matchPath({ path: to, end: to === '/' }, pathname);
    if (matches && to.length > (activePath?.length ?? -1)) {
      activePath = to;
    }
  }
  return activePath;
}

/** A link's count from its `useCount` hook; nothing while loading or at zero. */
function NavBadge({ useCount }) {
  const count = useCount();
  return count ? <SidebarMenuBadge>{count}</SidebarMenuBadge> : null;
}

function AppSidebar({ items }) {
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();
  const activePath = findActivePath(items, pathname);
  const closeMobile = () => setOpenMobile(false);

  return (
    <Sidebar>
      <SidebarHeader className="h-14 justify-center border-b px-4">
        <Link to="/" aria-label="Grocery POS home" className="w-fit" onClick={closeMobile}>
          <Logo />
        </Link>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label="Main" className="flex flex-col gap-2">
          {groupNavItems(items).map((section) => (
            <SidebarGroup key={section.label ?? 'main'}>
              {section.label && <SidebarGroupLabel>{section.label}</SidebarGroupLabel>}
              <SidebarGroupContent>
                <SidebarMenu>
                  {section.items.map(({ to, label, icon: Icon, badge }) => (
                    <SidebarMenuItem key={to}>
                      <SidebarMenuButton asChild isActive={to === activePath}>
                        <Link
                          to={to}
                          aria-current={to === activePath ? 'page' : undefined}
                          onClick={closeMobile}
                        >
                          <Icon aria-hidden="true" />
                          <span>{label}</span>
                        </Link>
                      </SidebarMenuButton>
                      {badge && <NavBadge useCount={badge} />}
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </nav>
      </SidebarContent>
    </Sidebar>
  );
}

/**
 * Goes back to the previous page, like the browser's back button. The first page of a tab (opened
 * from a link or a bookmark) has none, so it goes to the dashboard instead.
 */
function BackButton() {
  const location = useLocation();
  const navigate = useNavigate();
  if (location.pathname === '/') {
    return null;
  }
  // React Router gives the first page of the tab the key "default".
  const hasPrevious = location.key !== 'default';

  return (
    <Button variant="ghost" onClick={() => (hasPrevious ? navigate(-1) : navigate('/'))}>
      <ArrowLeft aria-hidden="true" />
      Back
    </Button>
  );
}

/** Layout for signed-in pages: sidebar navigation for the user's role, header with user and sign out. */
export function AppLayout() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const navItems = NAV_ITEMS.filter((item) => canAccess(user, item));
  // Alt+digit opens a page; only pages this user can open have a handler.
  useShortcuts(Object.fromEntries(navItems.map(({ to }) => [to, () => navigate(to)])));

  return (
    <SidebarProvider>
      <AppSidebar items={navItems} />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-10 flex h-14 items-center justify-between gap-2 border-b bg-background px-4">
          <div className="flex items-center gap-2">
            {/* Same size as the other header icon buttons. */}
            <SidebarTrigger className="size-9" />
            <BackButton />
          </div>
          <div className="flex items-center gap-2">
            <ShortcutsHelp />
            <ThemeToggle />
            <Link
              to="/profile"
              className="flex items-center gap-2 rounded-full pr-1 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:pr-2"
              aria-label="Profile"
            >
              <UserAvatar user={user} className="size-8 text-xs" />
              <span className="hidden sm:inline">{user?.name}</span>
            </Link>
            <SignOutButton />
          </div>
        </header>
        <div className="flex-1 bg-muted/40 p-4 md:p-6">
          <Outlet />
        </div>
      </SidebarInset>
      <Toaster />
    </SidebarProvider>
  );
}
