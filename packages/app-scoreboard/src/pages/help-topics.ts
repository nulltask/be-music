/** The Help page's sections, so other pages can point into them (`helpHref`) and the page can list them. */

/** Where each part of the help lives, for the contents and for links from other pages (`/help#lamps`). */
export const HELP_SECTIONS = [
  { id: 'rows', title: 'How to read a play record' },
  { id: 'lamps', title: 'Clear lamps' },
  { id: 'scores', title: 'EX-Score, score percentage and DJ LEVEL' },
  { id: 'judgments', title: 'Judgments and miss count (BP)' },
  { id: 'rules', title: 'Judgment rulesets' },
  { id: 'gauges', title: 'Gauges' },
  { id: 'lane-options', title: 'Lane options' },
  { id: 'long-notes', title: 'Long notes' },
  { id: 'filters', title: 'Ranking filters' },
  { id: 'verification', title: 'Replay verification' },
  { id: 'visibility', title: 'Who can see your plays' },
] as const;

export type HelpId = (typeof HELP_SECTIONS)[number]['id'];

/** A link into the help, for the pages' own hints. */
export const helpHref = (id: HelpId): string => `/help#${id}`;
