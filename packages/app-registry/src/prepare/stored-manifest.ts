import { MANIFEST_SCHEMA_VERSION, validateBMSReleaseManifest } from '@be-music/registry-schema';
import { Problem } from '../http/problem.ts';

/** Only prepared drafts carried the old development label. Never reinterpret an immutable release.
 * The label alone says nothing about compatibility, so check the complete current shape. */
export async function readStoredManifest(object: R2ObjectBody, kind: 'draft' | 'release') {
  const invalid = () => new Problem(409, 'artifact-missing', 'The stored manifest does not match the current schema.');
  const raw = await object.json<unknown>().catch((error: unknown) => {
    if (error instanceof SyntaxError) throw invalid();
    throw error;
  });
  if (
    kind === 'draft' &&
    object.key.startsWith('drafts/') &&
    raw &&
    typeof raw === 'object' &&
    'schemaVersion' in raw &&
    raw.schemaVersion === '1.0.0'
  )
    raw.schemaVersion = MANIFEST_SCHEMA_VERSION;
  const result = validateBMSReleaseManifest(raw);
  if (!result.ok) throw invalid();
  return result.manifest;
}
