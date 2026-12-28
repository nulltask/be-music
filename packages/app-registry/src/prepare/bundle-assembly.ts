/** A file of a bundle. */
interface BundledFile {
  sha256: string;
  size: number;
}

/** A bundle whose files are all in: its bytes, and where each file starts in them. */
export interface AssembledBundle {
  files: readonly BundledFile[];
  bytes: Uint8Array;
  offsets: Map<string, number>;
}

/**
 * Puts bundles together from their files' bytes, which may arrive in any order and between other groups' files. It only
 * moves bytes: the caller reads the files and stores what comes back.
 */
export class BundleAssembly {
  private readonly groups = new Map<
    string,
    { files: readonly BundledFile[]; size: number; left: number; bytes?: Uint8Array; offsets: Map<string, number> }
  >();

  /** `groups` lists each bundle's files in the order they lie in it. */
  constructor(groups: readonly (readonly BundledFile[])[]) {
    for (const files of groups) {
      const offsets = new Map<string, number>();
      let size = 0;
      for (const file of files) {
        offsets.set(file.sha256, size);
        size += file.size;
      }
      const group = { files, size, left: files.length, offsets };
      for (const file of files) this.groups.set(file.sha256, group);
    }
  }

  /** Whether a bundle takes the file. */
  has(sha256: string): boolean {
    return this.groups.has(sha256);
  }

  /**
   * Puts a file's bytes in its bundle, and returns the bundle once that was its last file. The bytes are let go of then,
   * so only the bundles begun and not ended are held.
   */
  add(sha256: string, bytes: Uint8Array): AssembledBundle | undefined {
    const group = this.groups.get(sha256);
    if (group === undefined) return undefined;
    const whole = (group.bytes ??= new Uint8Array(group.size));
    whole.set(bytes, group.offsets.get(sha256)!);
    group.left -= 1;
    if (group.left > 0) return undefined;
    group.bytes = undefined;
    return { files: group.files, bytes: whole, offsets: group.offsets };
  }
}
