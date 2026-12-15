/** Radix closes a dialog on Esc before the search sees it; a non-empty search clears itself instead. */
export function keepOpenWhileSearching(event) {
  if (event.target.matches('[cmdk-input]') && event.target.value) {
    event.preventDefault();
  }
}
