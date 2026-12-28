/**
 * The SQL condition under which a reader may download a Release's blob of the role `b.role` (`r` the Release), from
 * the rights the Release holds now (docs/registry-spec.md section 4.4): an original ZIP needs `originalDownload`, a
 * compact one `derivatives` as well. Any other blob is not a download and passes.
 */
export const ARCHIVE_ALLOWED = `(b.role not in ('original-archive', 'compact-archive')
    or (json_extract(r.rights_json, '$.originalDownload') = 1
      and (b.role = 'original-archive' or json_extract(r.rights_json, '$.derivatives') = 1)))`;

/** Whether a `release_blobs` role is a ZIP the Registry makes of other blobs when it is downloaded. */
export const isArchiveRole = (role: string): boolean => role === 'original-archive' || role === 'compact-archive';
