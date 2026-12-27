// The key config's wait for a key press. The dialog has one, which all its pages share, so a press goes to one row: the
// row clicked last.

/** A row of the key config that can wait for a key press. */
export interface KeyCaptureRow {
  /** Gives the row the key `event` pressed; `false` refuses the key, and the row waits for another. */
  readonly take: (event: KeyboardEvent) => boolean;
  /** Draws the row's page again. */
  readonly paint: () => void;
}

export class KeyCapture {
  private waiting: { readonly row: KeyCaptureRow; refused: boolean } | undefined;

  /** `dialog` is the dialog of the rows: closing it ends the wait. */
  public constructor(dialog: EventTarget | null) {
    dialog?.addEventListener('close', () => this.stop());
  }

  /** What `row` waits for: a key press, or another one after a key it refused. */
  public stateOf(row: KeyCaptureRow): 'waiting' | 'refused' | undefined {
    if (this.waiting?.row !== row) return undefined;
    return this.waiting.refused ? 'refused' : 'waiting';
  }

  /** `row` was clicked: it waits for the next key press in place of any other row, or no longer. */
  public toggle(row: KeyCaptureRow): void {
    const stops = this.waiting?.row === row;
    this.stop();
    if (stops) return;
    this.waiting = { row, refused: false };
    document.addEventListener('keydown', this.onKey, true);
    row.paint();
  }

  /** Ends the wait, leaving the row its key. */
  public stop(): void {
    const { waiting } = this;
    if (waiting === undefined) return;
    this.waiting = undefined;
    document.removeEventListener('keydown', this.onKey, true);
    waiting.row.paint();
  }

  /** The next key press, ahead of the dialog (whose Esc would close it) and of the screens behind it. */
  private readonly onKey = (event: KeyboardEvent): void => {
    const { waiting } = this;
    if (waiting === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    if (event.code === 'Escape' || waiting.row.take(event)) {
      this.stop();
      return;
    }
    waiting.refused = true;
    waiting.row.paint();
  };
}
