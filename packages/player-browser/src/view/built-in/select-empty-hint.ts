/**
 * The select screen's empty-library hint: the line a theme's select draws in the middle of its frame while no chart is
 * loaded, with the count of files that failed to parse.
 */

import { Color, type Container, Text, TextStyle } from 'pixi.js';
import type { BrowserChartCollection } from '../../collection/types.ts';
import { CORE_TEXT_FONT } from '../shared/fonts.ts';

const TEXT = new Color('#f6f2e8');
const MUTED = new Color('#a9a39a');

/**
 * Draws a centered hint over the skin while no chart is loaded, so the user understands that the empty bar list is not
 * a bug. The layer stands in the skin's own coordinates, so the hint scales with it. The built-in skin leaves the
 * empty-library callout to the host's drop overlay.
 */
export class SelectEmptyHint {
  private readonly layer: Container;
  /** The hint and the count of failed files, made when the library is first found empty. */
  private lines: { readonly hint: Text; readonly errors: Text } | undefined;

  public constructor(layer: Container) {
    this.layer = layer;
  }

  /** Shows the hint for `collection` in the middle of the design canvas, or hides it once there is a chart. */
  public draw(collection: BrowserChartCollection, designWidth: number, designHeight: number): void {
    const isEmpty = collection.charts.length === 0;
    this.layer.visible = isEmpty;
    if (!isEmpty) return;
    const { hint, errors } = (this.lines ??= this.build());
    hint.position.set(designWidth / 2, designHeight / 2);
    const failed = collection.errors.length;
    errors.visible = failed > 0;
    if (failed === 0) return;
    errors.text = `${failed} parse error${failed === 1 ? '' : 's'} — see console`;
    errors.position.set(designWidth / 2, designHeight / 2 + 18);
  }

  private build(): { hint: Text; errors: Text } {
    const hint = new Text({
      text: 'Drop a BMS folder or ZIP onto this window',
      style: new TextStyle({ fill: TEXT, fontSize: 16, fontWeight: '700', fontFamily: CORE_TEXT_FONT }),
    });
    hint.label = 'empty-state/hint';
    hint.anchor.set(0.5, 0.5);
    const errors = new Text({ style: new TextStyle({ fill: MUTED, fontSize: 11, fontFamily: CORE_TEXT_FONT }) });
    errors.label = 'empty-state/errors';
    errors.anchor.set(0.5, 0);
    this.layer.addChild(hint, errors);
    return { hint, errors };
  }
}
