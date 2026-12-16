import { useEffect, useEffectEvent } from 'react';
import { NAV_ITEMS } from '@/components/layout/nav-items';
import { MANAGEMENT_ROLES } from '@/features/auth/roles';

/**
 * Shortcut groups in help order. `inputs`: also fires while typing in a field; `dialogs`: also
 * fires inside a dialog or an open picker.
 */
export const SHORTCUT_GROUPS = [
  {
    id: 'till',
    label: 'Till',
    description: 'On the Point of sale screen, also while typing. Not while a window is open.',
    inputs: true,
  },
  {
    id: 'receipt',
    label: 'Receipt',
    description: 'While the receipt is open after a sale.',
    inputs: true,
    dialogs: true,
  },
  {
    id: 'navigation',
    label: 'Navigation',
    description: 'On every page except the till, when you are not typing in a box.',
  },
  { id: 'general', label: 'General', description: 'When you are not typing in a box.' },
];

/**
 * Every shortcut, as `{ id, keys, label, group, roles?, permission?, access? }`. `keys` is an
 * `event.key` name, or `Alt+<letter or digit>`. Handlers and the help dialog both read this list.
 */
export const SHORTCUTS = [
  { id: 'search', keys: 'F2', label: 'Go to the search box', group: 'till' },
  { id: 'cash', keys: 'F4', label: 'Go to Cash received', group: 'till' },
  { id: 'priceCheck', keys: 'F6', label: 'Price check', group: 'till' },
  {
    id: 'showCost',
    keys: 'F7',
    label: 'Hold to see the cost (in Price check)',
    group: 'till',
    permission: 'tillCost',
  },
  { id: 'completePrint', keys: 'F8', label: 'Complete & print', group: 'till' },
  { id: 'complete', keys: 'F9', label: 'Complete sale', group: 'till' },
  { id: 'clear', keys: 'Escape', label: 'Clear the cart (asks first)', group: 'till' },
  { id: 'hold', keys: 'Alt+H', label: 'Hold this bill', group: 'till' },
  { id: 'heldBills', keys: 'Alt+R', label: 'Held bills (resume a bill)', group: 'till' },
  { id: 'customer', keys: 'Alt+C', label: 'Choose the customer', group: 'till' },
  {
    id: 'tillReturn',
    keys: 'Alt+T',
    label: 'Return items (with or without the receipt)',
    group: 'till',
    permission: 'voidsAndReturns',
  },
  { id: 'discount', keys: 'Alt+I', label: 'Go to Discount', group: 'till' },
  { id: 'khata', keys: 'Alt+K', label: 'Go to On khata (customer chosen)', group: 'till' },
  { id: 'exactCash', keys: 'Alt+X', label: 'Exact cash', group: 'till' },
  {
    id: 'otherPayment',
    keys: 'Alt+O',
    label: 'Other payment (JazzCash, Easypaisa, bank, card)',
    group: 'till',
  },
  { id: 'tillSales', keys: 'Alt+S', label: 'Sales', group: 'till' },
  {
    id: 'backToApp',
    keys: 'Alt+B',
    label: 'Back to the dashboard',
    group: 'till',
    roles: MANAGEMENT_ROLES,
  },
  { id: 'printReceipt', keys: 'Alt+P', label: 'Print receipt', group: 'receipt' },
  { id: 'newSale', keys: 'Alt+N', label: 'New sale (close the receipt)', group: 'receipt' },
  // Page links come from the sidebar, so they follow its roles and permissions.
  ...NAV_ITEMS.filter((item) => item.shortcut)
    .sort((a, b) => a.shortcut.localeCompare(b.shortcut))
    .map((item) => ({
      id: item.to,
      keys: item.shortcut,
      label: item.label,
      group: 'navigation',
      roles: item.roles,
      permission: item.permission,
      access: item.access,
    })),
  { id: 'help', keys: '?', label: 'Show keyboard shortcuts', group: 'general' },
].map((shortcut) =>
  // Till and receipt keys need the till, which needs `sell`.
  ['till', 'receipt'].includes(shortcut.group) ? { permission: 'sell', ...shortcut } : shortcut,
);

const OVERLAY = '[role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]';
const FIELD = 'input, textarea, select, [contenteditable="true"]';

/** The pressed combination as written in `keys`, or null for Ctrl, Meta and Alt+Shift combos. */
export function comboOf(event) {
  if (event.ctrlKey || event.metaKey) return null;
  if (!event.altKey) return event.key;
  // The physical key, so Alt+letter works on any keyboard layout.
  const match = !event.shiftKey && /^(?:Key|Digit)(\w)$/.exec(event.code);
  return match ? `Alt+${match[1]}` : null;
}

/** Display names of a key combination, one per `<kbd>` chip. */
export function keyNames(keys) {
  return keys.split('+').map((key) => (key === 'Escape' ? 'Esc' : key));
}

/**
 * Runs `handlers[id]` when its shortcut is pressed; ids without a handler stay off. Keys a
 * dialog or field already handled (`defaultPrevented`) are left alone.
 */
export function useShortcuts(handlers) {
  const onKeyDown = useEffectEvent((event) => {
    const combo = comboOf(event);
    const shortcut = SHORTCUTS.find(({ id, keys }) => handlers[id] && keys === combo);
    if (!shortcut || event.defaultPrevented) return;
    const group = SHORTCUT_GROUPS.find(({ id }) => id === shortcut.group);
    const target = event.target.closest ? event.target : document.body;
    if ((!group.dialogs && target.closest(OVERLAY)) || (!group.inputs && target.closest(FIELD))) {
      return;
    }
    event.preventDefault();
    handlers[shortcut.id]();
  });

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
