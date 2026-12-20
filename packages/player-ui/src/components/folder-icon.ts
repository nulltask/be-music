import { html, svg, type SVGTemplateResult, type TemplateResult } from 'lit';
import type { LibraryFolder } from '@be-music/player-skin-sdk';

/** What a folder bar's icon shows: a plain folder, or what the folder lists ({@link LibraryFolder.kind}). */
export type FolderIconKind = NonNullable<LibraryFolder['kind']> | 'folder';

// Lucide's folder, cloud, table-2, user-round, users-round and package (ISC License, Copyright (c) Lucide Icons and
// Contributors), as the Registry draws its Artists, Teams and Packages.
const FOLDER_ICONS: Readonly<Record<FolderIconKind, { label: string; drawing: SVGTemplateResult }>> = {
  folder: {
    label: 'Folder',
    drawing: svg`<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />`,
  },
  'bemuse-server': {
    label: 'Bemuse server',
    drawing: svg`<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />`,
  },
  'difficulty-table': {
    label: 'Difficulty table',
    drawing: svg`<path d="M3 9h18" /><path d="M9 3v18" /><rect x="3" y="3" width="18" height="18" rx="2" />`,
  },
  artist: {
    label: 'Artist',
    drawing: svg`<circle cx="12" cy="8" r="5" /><path d="M20 21a8 8 0 0 0-16 0" />`,
  },
  team: {
    label: 'Team',
    drawing: svg`<path d="M18 21a8 8 0 0 0-16 0" /><circle cx="10" cy="8" r="5" /><path d="M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3" />`,
  },
  // The built-in screen's categories: Lucide's library-big, star, history, target, swords, chart-no-axes-column,
  // folder-input, users-round, hard-drive, trophy, list-ordered and compass.
  library: {
    label: 'Library',
    drawing: svg`<rect width="8" height="18" x="3" y="3" rx="1" /><path d="M7 3v18" /><path d="M20.4 18.9c.2.5-.1 1.1-.6 1.3l-1.9.7c-.5.2-1.1-.1-1.3-.6L11.1 5.1c-.2-.5.1-1.1.6-1.3l1.9-.7c.5-.2 1.1.1 1.3.6Z" />`,
  },
  favorites: {
    label: 'Favorites',
    drawing: svg`<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z" />`,
  },
  recent: {
    label: 'Recent',
    drawing: svg`<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l4 2" />`,
  },
  challenge: {
    label: 'Challenges',
    drawing: svg`<circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" />`,
  },
  rivals: {
    label: 'Rivals',
    drawing: svg`<polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5" /><line x1="13" x2="19" y1="19" y2="13" /><line x1="16" x2="20" y1="16" y2="20" /><line x1="19" x2="21" y1="21" y2="19" /><polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5" /><line x1="5" x2="9" y1="14" y2="18" /><line x1="7" x2="4" y1="17" y2="20" /><line x1="3" x2="5" y1="19" y2="21" />`,
  },
  level: {
    label: 'Level',
    drawing: svg`<path d="M12 16v5" /><path d="M16 14v7" /><path d="M20 10v11" /><path d="M8 18v3" /><path d="M4 20v1" />`,
  },
  origins: {
    label: 'Added from',
    drawing: svg`<path d="M2 9V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-1" /><path d="M2 13h10" /><path d="m9 16 3-3-3-3" />`,
  },
  creators: {
    label: 'Creators',
    drawing: svg`<path d="M18 21a8 8 0 0 0-16 0" /><circle cx="10" cy="8" r="5" /><path d="M22 20c0-3.37-2-6.5-4-8a5 5 0 0 0-.45-8.3" />`,
  },
  sources: {
    label: 'Folders and servers',
    drawing: svg`<line x1="22" x2="2" y1="12" y2="12" /><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /><line x1="6" x2="6.01" y1="16" y2="16" /><line x1="10" x2="10.01" y1="16" y2="16" />`,
  },
  records: {
    label: 'Records',
    drawing: svg`<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" /><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" /><path d="M4 22h16" /><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" /><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" /><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />`,
  },
  courses: {
    label: 'Courses',
    drawing: svg`<path d="M10 12h11" /><path d="M10 18h11" /><path d="M10 6h11" /><path d="M4 10h2" /><path d="M4 6h1v4" /><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" />`,
  },
  explore: {
    label: 'Discover the Registry',
    drawing: svg`<path d="m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z" /><circle cx="12" cy="12" r="10" />`,
  },
  // Lucide's loader-circle, turned while it shows.
  loading: {
    label: 'Loading',
    drawing: svg`<path d="M21 12a9 9 0 1 1-6.219-8.56" />`,
  },
  // Lucide's minus: a bar heading a part of the search results.
  section: {
    label: 'Section',
    drawing: svg`<path d="M5 12h14" />`,
  },
  package: {
    label: 'Package',
    drawing: svg`<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z" /><path d="M12 22V12" /><polyline points="3.29 7 12 12 20.71 7" /><path d="m7.5 4.27 9 5.15" />`,
  },
};

/** The icon a folder bar shows in place of a badge, named for screen readers by what the folder lists. */
export function folderIcon(folder: Pick<LibraryFolder, 'kind'>): TemplateResult {
  const kind = folder.kind ?? 'folder';
  const { label, drawing } = FOLDER_ICONS[kind];
  return html`<svg
    class="folder-icon"
    data-folder-kind=${kind}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    role="img"
    aria-label=${label}
  >
    ${drawing}
  </svg>`;
}
