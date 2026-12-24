import { useCallback, useContext, useEffect, useEffectEvent, useMemo } from 'react';
import { NAV_ITEMS } from '@/components/layout/nav-items';
import { AuthContext } from '@/features/auth/auth-context';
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
    description: 'On the Point of sale screen, after a sale.',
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
 * Every shortcut, as `{ id, keys, label, group, roles?, permission?, access? }`, with its default
 * keys. `keys` is written like `comboOf` gives it. Read through `useShortcutList`, which puts in
 * the user's own keys.
 */
export const SHORTCUTS = [
  { id: 'search', keys: 'F2', label: 'Go to the search box', group: 'till' },
  { id: 'cash', keys: 'F4', label: 'Go to Cash received', group: 'till' },
  { id: 'priceCheck', keys: 'F6', label: 'Price check', group: 'till' },
  { id: 'productList', keys: 'F8', label: 'Product list', group: 'till' },
  {
    id: 'showCost',
    keys: 'F7',
    label: 'Hold to see the cost (in Price check)',
    group: 'till',
    permission: 'tillCost',
  },
  { id: 'completePrint', keys: 'Alt+Enter', label: 'Complete & print', group: 'till' },
  { id: 'complete', keys: 'F9', label: 'Complete sale', group: 'till' },
  { id: 'quantity', keys: 'F10', label: 'Change the quantity of the last item', group: 'till' },
  { id: 'previousBill', keys: 'Ctrl+P', label: 'View the previous bill', group: 'till' },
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
  { id: 'printReceipt', keys: 'Alt+P', label: 'Print the last receipt', group: 'receipt' },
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

/**
 * Keys a user may give a shortcut, as `comboOf` writes them. Same rule as the backend
 * (models/User.js). Plain letters and digits are what a barcode scanner types; F5, F11, F12 and
 * Ctrl+N, T and W belong to the browser; Ctrl+A, C, V, X, Y and Z edit text.
 */
export const SHORTCUT_KEY_PATTERN =
  /^(?:F[1-46-9]|F10|Escape|Alt\+(?:[A-Z0-9]|Enter)|Ctrl\+[BDEFGHIJKLMOPQRSU])$/;

/** Till and receipt shortcuts a user may move to other keys. F7 is held down, so it stays. */
export const isCustomizable = (shortcut) =>
  ['till', 'receipt'].includes(shortcut.group) && shortcut.id !== 'showCost';

/**
 * Every shortcut with the user's own keys (`{ shortcutId: keys }`) in place of the defaults.
 * A changed one keeps its default in `defaultKeys`.
 */
export function withUserKeys(userKeys = {}) {
  return SHORTCUTS.map((shortcut) =>
    isCustomizable(shortcut) && userKeys[shortcut.id]
      ? { ...shortcut, keys: userKeys[shortcut.id], defaultKeys: shortcut.keys }
      : shortcut,
  );
}

/** The shortcuts of the signed-in user, with their own keys. Defaults without a user. */
export function useShortcutList() {
  // Read directly, so parts rendered without a signed-in user still get the defaults.
  const userKeys = useContext(AuthContext)?.user?.shortcuts;
  return useMemo(() => withUserKeys(userKeys), [userKeys]);
}

/** `(id) => "F8"`: the keys of a shortcut as written on buttons and messages. */
export function useShortcutKeys() {
  const shortcuts = useShortcutList();
  return useCallback(
    (id) => keyNames(shortcuts.find((shortcut) => shortcut.id === id).keys).join('+'),
    [shortcuts],
  );
}

const OVERLAY = '[role="dialog"], [role="alertdialog"], [data-radix-popper-content-wrapper]';
const FIELD = 'input, textarea, select, [contenteditable="true"]';

/**
 * The pressed combination as written in `keys`. Ctrl+letter and Alt+letter or digit are read from
 * the physical key, so they work on any keyboard layout; Alt+Enter is read as it is. Other Ctrl,
 * Meta and Shift combos are null.
 */
export function comboOf(event) {
  if (event.metaKey) return null;
  if (event.ctrlKey) {
    const letter = !event.altKey && !event.shiftKey && /^Key(\w)$/.exec(event.code);
    return letter ? `Ctrl+${letter[1]}` : null;
  }
  if (!event.altKey) return event.key;
  if (event.key === 'Enter' && !event.shiftKey) return 'Alt+Enter';
  const match = !event.shiftKey && /^(?:Key|Digit)(\w)$/.exec(event.code);
  return match ? `Alt+${match[1]}` : null;
}

/** Display names of a key combination, one per `<kbd>` chip. */
export function keyNames(keys) {
  return keys.split('+').map((key) => (key === 'Escape' ? 'Esc' : key));
}

/**
 * Sends typing that lands on no field, while no window is open, to `inputRef`. A barcode scanner
 * types like a keyboard, so the till takes a scan even after a click elsewhere, without F2.
 */
export function useTypeInto(inputRef) {
  const onKeyDown = useEffectEvent((event) => {
    // A space would press the focused button; a code never starts with one.
    if (event.defaultPrevented || event.key.length !== 1 || event.key === ' ') return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    const target = event.target.closest ? event.target : document.body;
    if (target.closest(FIELD) || document.querySelector(OVERLAY)) return;
    // Focus moves before the key is typed, so the key lands in the input.
    inputRef.current?.focus();
  });

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

/**
 * Runs `handlers[id]` when its shortcut is pressed; ids without a handler stay off. Keys a
 * dialog or field already handled (`defaultPrevented`) are left alone.
 */
export function useShortcuts(handlers) {
  const shortcuts = useShortcutList();
  const onKeyDown = useEffectEvent((event) => {
    const combo = comboOf(event);
    const shortcut = shortcuts.find(({ id, keys }) => handlers[id] && keys === combo);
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
