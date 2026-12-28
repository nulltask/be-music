/**
 * Takes the items `removes` picks out of `items`, in place, and keeps the order of the others. Asks about the items
 * from the last to the first, each once, and moves each kept one at most once: taking them out one by one with
 * `splice` moves the rest of the list for every one of them.
 */
export function removeInPlace<T>(items: T[], removes: (item: T) => boolean): void {
  let kept = items.length;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]!;
    if (removes(item)) continue;
    kept -= 1;
    items[kept] = item;
  }
  if (kept > 0) items.splice(0, kept);
}
