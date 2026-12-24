import type { LibraryChart } from '@be-music/player-skin-sdk';
import { Container } from 'pixi.js';
import type { DecideLayout, LaunchPose } from './launch.ts';
import type { GlassPanel } from './light-field.ts';
import { MIST } from './style.ts';
import { addText } from './text.ts';

/** The chosen chart's title and artist gathering on the band, on the select and the decide screen alike. */
export function drawLaunchTitle(
  layer: Container,
  chart: Pick<LibraryChart, 'title' | 'artist' | 'subtitle'> | undefined,
  layout: DecideLayout,
  pose: LaunchPose,
): void {
  if (chart === undefined) return;
  const group = new Container();
  group.label = 'chromesthesia/launch-title';
  layer.addChild(group);
  addText(group, chart.title, layout.x + pose.tracking / 2, layout.titleY, {
    size: 26,
    weight: '500',
    letterSpacing: pose.tracking,
    anchorX: 0.5,
    maxWidth: layout.lineW,
    alpha: pose.title,
  });
  const artist = chart.artist || chart.subtitle;
  if (artist) {
    addText(group, artist, layout.x + 1, layout.artistY, {
      size: 11,
      fill: MIST,
      letterSpacing: 2,
      anchorX: 0.5,
      maxWidth: layout.lineW,
      alpha: pose.artist,
    });
  }
}

/** The dark band behind the title, opening from its middle; past both edges of the stage, so only its rims show. */
export function launchBand(layout: DecideLayout, width: number, pose: LaunchPose): GlassPanel | undefined {
  if (pose.band <= 0) return undefined;
  const h = layout.bandH * pose.band;
  return {
    x: -4,
    y: layout.bandY + (layout.bandH - h) / 2,
    w: width + 8,
    h,
    frost: 1,
    rim: 1,
  };
}
