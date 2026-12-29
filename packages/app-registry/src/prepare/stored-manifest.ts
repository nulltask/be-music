import { validateBMSReleaseManifest } from '@be-music/registry-schema';
import { Problem } from '../http/problem.ts';

/**
 * A stored manifest, checked against the complete current schema. One of another version is refused, never read as this
 * one: a draft is prepared again, and a published release stays as it is (docs/versioning.md).
 */
export async function readStoredManifest(object: R2ObjectBody) {
  const invalid = () => new Problem(409, 'artifact-missing', 'The stored manifest does not match the current schema.');
  const raw = await object.json<unknown>().catch((error: unknown) => {
    if (error instanceof SyntaxError) throw invalid();
    throw error;
  });
  const result = validateBMSReleaseManifest(raw);
  if (!result.ok) throw invalid();
  return result.manifest;
}
