/**
 * Whether a form's submission targets another browsing context: the submitter's `formtarget` when it has one,
 * otherwise the form's `target`.
 */
export function opensElsewhere(submitterTarget: string | null, formTarget: string): boolean {
  const target = submitterTarget ?? formTarget;
  return target !== '' && target !== '_self';
}
