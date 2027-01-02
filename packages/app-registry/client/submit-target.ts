/**
 * Whether a form's submission targets another browsing context: the submitter's `formtarget` when it has one,
 * otherwise the form's `target`.
 */
export function opensElsewhere(submitterTarget: string | null, formTarget: string): boolean {
  const target = submitterTarget ?? formTarget;
  return target !== '' && target !== '_self';
}

/**
 * Whether htmx leaves a submission of an in-place form to the browser: one to another window, or one whose button sends
 * the form as a GET, which opens another page.
 */
export const leavesPage = (submitter: Element | null, formTarget: string): boolean =>
  submitter?.getAttribute('formmethod') === 'get' ||
  opensElsewhere(submitter?.getAttribute('formtarget') ?? null, formTarget);
