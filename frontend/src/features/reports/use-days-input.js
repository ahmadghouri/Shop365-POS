import { useState } from 'react';
import { useDebouncedValue } from '@/hooks/use-debounced-value';

/**
 * A "days" box: `input` is the typed text, `days` the last valid whole number from 1 to `max`
 * after a short pause, and `error` explains an invalid entry.
 */
export function useDaysInput(initial, max) {
  const [input, setInput] = useState(String(initial));
  const [lastValid, setLastValid] = useState(initial);
  const value = Number(input);
  const valid = input.trim() !== '' && Number.isInteger(value) && value >= 1 && value <= max;
  if (valid && value !== lastValid) {
    setLastValid(value);
  }
  const days = useDebouncedValue(lastValid, 400);

  return { input, setInput, days, error: valid ? undefined : `Enter 1 to ${max} days` };
}
