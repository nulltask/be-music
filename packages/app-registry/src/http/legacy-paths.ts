/**
 * Packages were called Compilations until the word Package went to them (docs/registry-spec.md section 3.4). Their
 * pages, API routes and catalogs answered under `compilation` path segments, which links, embeds and Bemuse clients
 * may still name.
 */
const LEGACY_SEGMENT = /^compilation(s|-grants?)?$/;

/**
 * The path a pre-rename `path` now lives at, or `undefined` when it names no Compilation segment. Published and
 * previewed files keep their authors' folder names, so their paths are never renamed.
 */
export function renamedPackagePath(path: string): string | undefined {
  if (path.startsWith('/releases/')) return undefined;
  if (path.startsWith('/preview/') && !path.startsWith('/preview/compilations/')) return undefined;
  const segments = path.split('/');
  let renamed = false;
  const next = segments.map((segment) => {
    const match = LEGACY_SEGMENT.exec(segment);
    if (match === null) return segment;
    renamed = true;
    return `package${match[1] ?? ''}`;
  });
  return renamed ? next.join('/') : undefined;
}
