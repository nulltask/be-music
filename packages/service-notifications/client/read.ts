import { READ_PATH } from '../src/paths.ts';

/** Marks the notifications up to `through` as read, and says whether the server did. */
export async function markReadThrough(through: number): Promise<boolean> {
  try {
    const response = await fetch(READ_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ through }),
      credentials: 'same-origin',
      keepalive: true,
    });
    return response.ok;
  } catch {
    // They stay unread, and the next look marks them.
    return false;
  }
}
