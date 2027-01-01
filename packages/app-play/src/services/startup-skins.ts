// The skins the remembered folders bring back as the page starts, which the first select screen and a play link wait for
// so that the screen opens with the skin in use, and how a load's files are told to hold a skin.
import { skinFamilyRegistry, type SkinFamilyId } from '@be-music/player-browser/skin';
import { discoverBeatorajaTheme } from '@be-music/skin-beatoraja';
import {
  hideLoadingOverlay,
  offerLoadingCancel,
  showLoadingOverlay,
  type LoadingOverlayElements,
} from '../loading-overlay.ts';
import type { SkinFamilyOverride } from '../types.ts';

/** The loads of the page's start that may bring the skin in use. */
export class StartupSkins {
  private readonly loads = new Set<Promise<unknown>>();
  private readonly family: () => SkinFamilyOverride;
  private readonly inForce: Promise<void>;
  private putInForce!: () => void;

  private readonly putBack: (families: ReadonlySet<SkinFamilyId>) => Promise<void>;

  /** `family` is the skin family picked, and `putBack` puts it in force from a folder's skins. */
  public constructor(
    family: () => SkinFamilyOverride,
    putBack: (families: ReadonlySet<SkinFamilyId>) => Promise<void>,
  ) {
    this.family = family;
    this.putBack = putBack;
    this.inForce = new Promise((resolve) => (this.putInForce = resolve));
  }

  /** Counts `load` among those that may bring the skin until it is over, and returns it. */
  public track<T>(load: Promise<T>): Promise<T> {
    const over = load.then(
      () => undefined,
      () => undefined,
    );
    this.loads.add(over);
    void over.then(() => this.loads.delete(over));
    return load;
  }

  /** Whether the skin in use may still be loading. The built-in skin needs no load. */
  public get pending(): boolean {
    return this.family() !== 'default' && this.loads.size > 0;
  }

  /** Restores the picked family from a folder's skins of `families`; the wait is over when it is one of them. */
  public async restore(families: ReadonlySet<SkinFamilyId>): Promise<void> {
    await this.putBack(families);
    const family = this.family();
    if (family !== 'auto' && families.has(family)) this.putInForce();
  }

  /** Resolves once the skin in use is loaded, or no load is left that could bring it. Never rejects. */
  public async loaded(): Promise<void> {
    if (this.pending) await Promise.race([Promise.all(this.loads), this.inForce]);
  }

  /**
   * Opens the page's first select screen with `open`. With LR2 or beatoraja picked, it first waits behind the loading
   * overlay until every load is over: each folder that holds a skin of the family makes an open screen again. `start`
   * lets the loads go on, before the wait or else once the screen is open. Cancel opens the screen without the skin,
   * which is put in force when it has loaded.
   */
  public async openFirstSelect(
    elements: LoadingOverlayElements,
    start: () => void,
    open: () => Promise<void>,
  ): Promise<void> {
    // `auto` puts no startup skin in force, so there is none to wait for.
    if (!this.pending || this.family() === 'auto') {
      await open();
      start();
      return;
    }
    showLoadingOverlay(elements, 'loadingSkin');
    try {
      const cancelled = new Promise<void>((resolve) => offerLoadingCancel(elements, resolve));
      start();
      await Promise.race([Promise.all(this.loads), cancelled]);
      offerLoadingCancel(elements, undefined);
      // A beatoraja select skin is read as its screen opens.
      await open();
    } finally {
      offerLoadingCancel(elements, undefined);
      hideLoadingOverlay(elements);
    }
  }
}

/** The skin families `files` hold an entry of. */
export async function detectDroppedSkinFamilies(
  files: readonly File[],
  signal?: AbortSignal,
): Promise<Set<SkinFamilyId>> {
  const themeFamilies = skinFamilyRegistry.detectThemeFamilies(
    files.map((file) => file.webkitRelativePath || file.name),
  );
  // A standalone JSON theme has neither a .luaskin marker nor a skin/ ancestor. Probe its headers before
  // offering the family switch, using the same content checks as theme discovery rather than filename guesses.
  if (!themeFamilies.has('beatoraja')) {
    const jsonFiles = files.filter((file) => file.name.toLowerCase().endsWith('.json'));
    const entries = await Promise.all(
      jsonFiles.map(
        async (file) => [file.webkitRelativePath || file.name, new Uint8Array(await file.arrayBuffer())] as const,
      ),
    );
    signal?.throwIfAborted();
    if (discoverBeatorajaTheme(new Map(entries)).theme.entries.length > 0) themeFamilies.add('beatoraja');
  }
  return themeFamilies;
}
