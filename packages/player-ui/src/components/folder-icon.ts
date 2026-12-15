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
