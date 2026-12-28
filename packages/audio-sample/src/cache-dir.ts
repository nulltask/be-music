import { homedir } from 'node:os';
import { join } from 'node:path';

/** The folder Be-Music keeps downloaded files in, by the platform's convention. */
export function resolveBeMusicCacheDir(
  environment: Readonly<Record<string, string | undefined>> = process.env,
  platform: string = process.platform,
  home: string = homedir(),
): string {
  if (platform === 'win32')
    return join(environment.LOCALAPPDATA ?? join(home, 'AppData', 'Local'), 'be-music', 'Cache');
  if (platform === 'darwin') return join(home, 'Library', 'Caches', 'be-music');
  return join(environment.XDG_CACHE_HOME ?? join(home, '.cache'), 'be-music');
}
