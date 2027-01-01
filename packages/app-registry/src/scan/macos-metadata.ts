/**
 * Whether a path is a file macOS wrote rather than one of the BMS: an AppleDouble file (`._a.bms`, the metadata of
 * `a.bms` on a disk or in an archive that cannot hold it), anything in the `__MACOSX` folder Finder puts in a ZIP, or
 * a `.DS_Store`. An AppleDouble file keeps the extension of the file it belongs to, so it would pass for a chart.
 */
export function isMacOSMetadata(path: string): boolean {
  const segments = path.split(/[\\/]/);
  const name = segments.pop()!;
  return name.startsWith('._') || name === '.DS_Store' || segments.includes('__MACOSX');
}
