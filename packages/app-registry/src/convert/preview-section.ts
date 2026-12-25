/**
 * Which part of a song its preview plays (docs/registry-spec.md section 5.3.4), as pure functions over the rendered
 * song. `container/render-preview.ts` runs them in the conversion Container.
 */

/** How long a preview is; a shorter song is its own preview, whole. */
export const PREVIEW_SECONDS = 30;
/** The fade at the end of a preview that stops before the song does, as long as the player's own fallback fades. */
export const PREVIEW_FADE_OUT_SECONDS = 3;
/** The fade at the start of a preview that begins inside the song: it only keeps the cut from clicking. */
export const PREVIEW_FADE_IN_SECONDS = 0.02;

/** A stretch this close to the loudest, as a share of its energy, is as good: the earliest of those is taken. */
const AS_LOUD_AS = 0.98;
/** The song's energy is summed in steps of this length, which places a start closely enough to compare loudness. */
const ENERGY_STEP_SECONDS = 0.01;

/** Stereo sound, a sample per frame and channel from -1 to 1. */
export interface StereoPCM {
  sampleRate: number;
  left: Float32Array;
  right: Float32Array;
}

/**
 * The second a preview of `song` starts at: of `starts` (its measure lines, in seconds) that leave a whole preview
 * before the song ends, the one whose stretch is the loudest, by energy. Stretches within 2% of it count as loud, and
 * the earliest wins, so an even song starts at its first measure and a drop at the drop. 0 when none of them fits.
 */
export function pickPreviewStart(song: StereoPCM, starts: readonly number[], seconds = PREVIEW_SECONDS): number {
  const { sampleRate, left, right } = song;
  const step = Math.max(1, Math.round(sampleRate * ENERGY_STEP_SECONDS));
  const steps = Math.ceil(left.length / step);
  // `energy[n]` is the energy of everything before step `n`, so a stretch is one subtraction.
  const energy = new Float64Array(steps + 1);
  for (let index = 0; index < steps; index += 1) {
    let sum = 0;
    const end = Math.min(left.length, (index + 1) * step);
    for (let frame = index * step; frame < end; frame += 1) sum += left[frame]! ** 2 + right[frame]! ** 2;
    energy[index + 1] = energy[index]! + sum;
  }
  const length = Math.round((seconds * sampleRate) / step);
  const stretches = [...new Set(starts)]
    .filter((start) => start >= 0 && Math.round((start + seconds) * sampleRate) <= left.length)
    .sort((a, b) => a - b)
    .map((start) => {
      const first = Math.min(steps, Math.round((start * sampleRate) / step));
      return { start, energy: energy[Math.min(steps, first + length)]! - energy[first]! };
    });
  const loudest = stretches.reduce((most, stretch) => Math.max(most, stretch.energy), 0);
  return stretches.find((stretch) => stretch.energy >= loudest * AS_LOUD_AS)?.start ?? 0;
}

/**
 * `seconds` of `song` from `startSeconds`, or up to its end, with a short fade where it cuts into the song and
 * `PREVIEW_FADE_OUT_SECONDS` of one where it stops before the song does.
 */
export function cutPreview(song: StereoPCM, startSeconds: number, seconds = PREVIEW_SECONDS): StereoPCM {
  const { sampleRate } = song;
  const start = Math.min(song.left.length, Math.round(startSeconds * sampleRate));
  const end = Math.min(song.left.length, start + Math.round(seconds * sampleRate));
  const left = song.left.slice(start, end);
  const right = song.right.slice(start, end);
  const fadeIn = start === 0 ? 0 : Math.min(left.length, Math.round(PREVIEW_FADE_IN_SECONDS * sampleRate));
  const fadeOut =
    end === song.left.length ? 0 : Math.min(left.length, Math.round(PREVIEW_FADE_OUT_SECONDS * sampleRate));
  for (let frame = 0; frame < fadeIn; frame += 1) {
    left[frame]! *= frame / fadeIn;
    right[frame]! *= frame / fadeIn;
  }
  for (let frame = 0; frame < fadeOut; frame += 1) {
    // The last frame is silent.
    left[left.length - 1 - frame]! *= frame / fadeOut;
    right[right.length - 1 - frame]! *= frame / fadeOut;
  }
  return { sampleRate, left, right };
}
