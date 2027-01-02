import { chartFormatOf, extensionOf } from './chart-format.ts';
import { isSystemMetadata } from './system-metadata.ts';

export type ScanFileRole = 'chart' | 'audio' | 'image' | 'video' | 'other';

const UNSUPPORTED_CHART_EXTENSIONS = new Set(['lrs', 'lrh']);
const AUDIO_EXTENSIONS = new Set(['wav', 'ogg', 'oga', 'mp3', 'flac', 'opus', 'm4a', 'aac']);
const IMAGE_EXTENSIONS = new Set(['bmp', 'png', 'jpg', 'jpeg', 'gif', 'webp']);
const VIDEO_EXTENSIONS = new Set(['mpg', 'mpeg', 'mp4', 'm4v', 'avi', 'mov', 'wmv', 'webm', 'mkv', 'm1v', 'm2v']);

export function fileRoleOf(path: string): ScanFileRole {
  if (isSystemMetadata(path)) return 'other';
  const extension = extensionOf(path);
  if (chartFormatOf(path) !== undefined || UNSUPPORTED_CHART_EXTENSIONS.has(extension)) return 'chart';
  if (AUDIO_EXTENSIONS.has(extension)) return 'audio';
  if (IMAGE_EXTENSIONS.has(extension)) return 'image';
  if (VIDEO_EXTENSIONS.has(extension)) return 'video';
  return 'other';
}

/** Whether a path is a sound, image or video, which an upload leaves out when no chart names it. */
export function isMediaPath(path: string): boolean {
  const role = fileRoleOf(path);
  return role === 'audio' || role === 'image' || role === 'video';
}
