/** The files Windows keeps in a folder for itself: thumbnails and the folder's view settings. */
const WINDOWS_FILES = new Set(['thumbs.db', 'ehthumbs.db', 'ehthumbs_vista.db', 'desktop.ini']);
/** The folders Windows keeps at the root of a drive. */
const WINDOWS_FOLDERS = new Set(['$recycle.bin', 'system volume information']);

/**
 * Whether a path is a file macOS or Windows wrote rather than one of the BMS. From macOS: an AppleDouble file
 * (`._a.bms`, the metadata of `a.bms` on a disk or in an archive that cannot hold it), anything in the `__MACOSX` folder
 * Finder puts in a ZIP, or a `.DS_Store`. An AppleDouble file keeps the extension of the file it belongs to, so it would
 * pass for a chart. From Windows, in any case: `Thumbs.db` and its relatives, `desktop.ini`, a `Zone.Identifier` stream
 * copied out as a file, or anything in the recycle bin or `System Volume Information` of a drive.
 */
export function isSystemMetadata(path: string): boolean {
  const segments = path.split(/[\\/]/);
  const name = segments.pop()!;
  if (name.startsWith('._') || name === '.DS_Store' || segments.includes('__MACOSX')) return true;
  return (
    WINDOWS_FILES.has(name.toLowerCase()) ||
    /:Zone\.Identifier$/i.test(name) ||
    segments.some((segment) => WINDOWS_FOLDERS.has(segment.toLowerCase()))
  );
}
