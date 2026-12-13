import { createSHA256 } from '@be-music/shared-utils/hash';

/** A file to hash for a claim: its SHA-256, and the proof, which is the SHA-256 of `prefix` followed by the file. */
export interface HashRequest {
  id: number;
  file: Blob;
  prefix: Uint8Array;
}

export type HashResult = { id: number; sha256: string; proof: string } | { id: number; error: string };

/** A file up to this long is read whole and hashed by Web Crypto; a longer one is hashed piece by piece. */
const WHOLE_FILE_BYTES = 16 * 1024 * 1024;

const hexOf = (digest: ArrayBuffer) =>
  Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');

async function hash({ file, prefix }: HashRequest): Promise<{ sha256: string; proof: string }> {
  if (file.size <= WHOLE_FILE_BYTES) {
    const proved = new Uint8Array(prefix.length + file.size);
    proved.set(prefix);
    proved.set(new Uint8Array(await file.arrayBuffer()), prefix.length);
    const [sha256, proof] = await Promise.all([
      crypto.subtle.digest('SHA-256', proved.subarray(prefix.length)),
      crypto.subtle.digest('SHA-256', proved),
    ]);
    return { sha256: hexOf(sha256), proof: hexOf(proof) };
  }
  // Web Crypto takes a message whole, and a large file must not be in memory at once.
  const whole = createSHA256();
  const proved = createSHA256();
  proved.update(prefix);
  const reader = file.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    whole.update(value);
    proved.update(value);
  }
  return { sha256: whole.digestHex(), proof: proved.digestHex() };
}

// One file at a time, in the order asked: the page asks for the largest first.
let last: Promise<void> = Promise.resolve();
addEventListener('message', (event: MessageEvent<HashRequest>) => {
  const request = event.data;
  last = last.then(async () => {
    try {
      postMessage({ id: request.id, ...(await hash(request)) } satisfies HashResult);
    } catch (error) {
      postMessage({
        id: request.id,
        error: error instanceof Error ? error.message : String(error),
      } satisfies HashResult);
    }
  });
});
