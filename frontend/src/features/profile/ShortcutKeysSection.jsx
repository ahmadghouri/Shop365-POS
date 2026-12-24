import { useState } from 'react';
import { toast } from 'sonner';
import { FormAlert } from '@/components/form/FormAlert';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/auth-context';
import { canAccess } from '@/features/auth/roles';
import { Keys } from '@/features/shortcuts/ShortcutsHelp';
import {
  comboOf,
  isCustomizable,
  keyNames,
  SHORTCUT_GROUPS,
  SHORTCUT_KEY_PATTERN,
  SHORTCUTS,
  useShortcutList,
} from '@/features/shortcuts/shortcuts';
import { profileService } from '@/services/profile.service';

// Pressed alone these only start a combination.
const MODIFIERS = new Set(['Alt', 'Control', 'Shift', 'Meta', 'AltGraph']);

const shown = (keys) => keyNames(keys).join('+');

/** Why `keys` cannot be used, or null when they can. */
function keysProblem(keys) {
  if (!keys) {
    return 'Shift and Windows key combinations cannot be used. Try an F key, or Alt or Ctrl with a letter.';
  }
  if (SHORTCUT_KEY_PATTERN.test(keys)) {
    return null;
  }
  if (/^Ctrl\+/.test(keys)) {
    return `${shown(keys)} is kept for the browser or for editing text. Try another letter.`;
  }
  if (/^F\d+$/.test(keys)) {
    return `${keys} is kept for the browser. Try another F key.`;
  }
  return `${shown(keys)} cannot be used: the barcode scanner types letters and digits. Try an F key, or Alt or Ctrl with a letter.`;
}

/**
 * The signed-in user's own till and receipt keys. A row listens for the next key press once
 * **Change** is pressed; keys another shortcut uses are refused. Saved on the account, so they
 * work on every computer.
 */
export function ShortcutKeysSection() {
  const { user, updateUser } = useAuth();
  const shortcuts = useShortcutList();
  const [listening, setListening] = useState(null);
  const [problem, setProblem] = useState(null);
  const [pending, setPending] = useState(false);

  const groups = SHORTCUT_GROUPS.map((group) => ({
    ...group,
    shortcuts: shortcuts.filter(
      (item) => item.group === group.id && isCustomizable(item) && canAccess(user, item),
    ),
  })).filter((group) => group.shortcuts.length > 0);

  async function save(userKeys, message) {
    setPending(true);
    try {
      const data = await profileService.updateShortcuts(userKeys);
      updateUser(data.user);
      toast.success(message);
      return true;
    } catch (error) {
      setProblem(error.message);
      return false;
    } finally {
      setPending(false);
    }
  }

  /** The user's keys with `id` on `keys`; the default is left out, like on the server. */
  function changed(id, keys) {
    const defaults = SHORTCUTS.find((shortcut) => shortcut.id === id).keys;
    const next = { ...user.shortcuts };
    delete next[id];
    return keys === defaults ? next : { ...next, [id]: keys };
  }

  async function handleKeyDown(event, shortcut) {
    // Tab still moves on; a lone Alt or Ctrl waits for the rest of the combination.
    if (event.key === 'Tab' || MODIFIERS.has(event.key)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const keys = comboOf(event);
    const refused = keysProblem(keys);
    if (refused) {
      setProblem(refused);
      return;
    }
    if (keys === shortcut.keys) {
      setListening(null);
      setProblem(null);
      return;
    }
    // Every till and receipt key counts, also ones this user cannot use, so none ever clash.
    const owner = shortcuts.find(
      (item) => item.keys === keys && ['till', 'receipt', 'general'].includes(item.group),
    );
    if (owner) {
      setProblem(`${shown(keys)} is already used by ${owner.label}.`);
      return;
    }
    setProblem(null);
    if (await save(changed(shortcut.id, keys), `${shortcut.label} is now ${shown(keys)}.`)) {
      setListening(null);
    }
  }

  function startListening(id) {
    setProblem(null);
    setListening(id);
  }

  async function resetOne(shortcut) {
    setListening(null);
    setProblem(null);
    await save(
      changed(shortcut.id, shortcut.defaultKeys),
      `${shortcut.label} is back to ${shown(shortcut.defaultKeys)}.`,
    );
  }

  async function resetAll() {
    setListening(null);
    setProblem(null);
    await save({}, 'All shortcuts are back to the default keys.');
  }

  if (groups.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        You have no till shortcuts, because you cannot sell at the till.
      </p>
    );
  }

  const hasOwnKeys = Object.keys(user.shortcuts ?? {}).length > 0;

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        Press <strong>Change</strong>, then the new keys: an F key, or Alt or Ctrl with a letter.
        Plain letters and digits are for the barcode scanner. F7 (hold to see the cost) and the
        page keys stay as they are.
      </p>
      <FormAlert message={problem} />
      {groups.map((group) => (
        <section key={group.id} aria-labelledby={`my-shortcuts-${group.id}`} className="grid gap-2">
          <h3 id={`my-shortcuts-${group.id}`} className="font-semibold">
            {group.label}
          </h3>
          <ul className="grid gap-1 text-sm">
            {group.shortcuts.map((shortcut) => (
              <li
                key={shortcut.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md px-2 py-1 even:bg-muted/50"
              >
                <span className="mr-auto">
                  {shortcut.label}
                  {shortcut.defaultKeys && (
                    <span className="text-muted-foreground">
                      {' '}
                      (default {shown(shortcut.defaultKeys)})
                    </span>
                  )}
                </span>
                <Keys keys={shortcut.keys} />
                {listening === shortcut.id ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      autoFocus
                      aria-label={`Press the new keys for ${shortcut.label}`}
                      disabled={pending}
                      onKeyDown={(event) => handleKeyDown(event, shortcut)}
                    >
                      Press the new keys…
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setListening(null);
                        setProblem(null);
                      }}
                    >
                      Cancel
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Change the keys of ${shortcut.label}`}
                      disabled={pending}
                      onClick={() => startListening(shortcut.id)}
                    >
                      Change
                    </Button>
                    {shortcut.defaultKeys && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Use the default keys for ${shortcut.label}`}
                        disabled={pending}
                        onClick={() => resetOne(shortcut)}
                      >
                        Default
                      </Button>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {hasOwnKeys && (
        <div>
          <Button type="button" variant="outline" disabled={pending} onClick={resetAll}>
            Use the default keys for all
          </Button>
        </div>
      )}
    </div>
  );
}
