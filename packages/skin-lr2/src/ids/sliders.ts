/** LR2's sliders: the value a `#SRC_SLIDER` knob follows along its range (its `type` column). */
export const LR2_SLIDER = {
  /** Select: the cursor's place in the bar list. */
  SELECT_POSITION: 1,
  /** The 1P hi-speed. */
  HISPEED_1P: 2,
  /** The 2P hi-speed. */
  HISPEED_2P: 3,
  /** The 1P lane cover. */
  LANE_COVER_1P: 4,
  /** The 2P lane cover. */
  LANE_COVER_2P: 5,
  /** Play: how far the chart has played. */
  PLAY_PROGRESS: 6,
  /** Skin select: the place in the list of a skin's settings. */
  SKIN_CUSTOMIZE_SCROLL: 7,
  /** Select: the place in the internet ranking's list. */
  RANKING_SCROLL: 8,
  /** The gain of equalizer band 0. Sliders 10-16 are bands 0-6. */
  EQ0: 10,
  /** The gain of equalizer band 1. */
  EQ1: 11,
  /** The gain of equalizer band 2. */
  EQ2: 12,
  /** The gain of equalizer band 3. */
  EQ3: 13,
  /** The gain of equalizer band 4. */
  EQ4: 14,
  /** The gain of equalizer band 5. */
  EQ5: 15,
  /** The gain of equalizer band 6. */
  EQ6: 16,
  /** The master volume. */
  MASTER_VOLUME: 17,
  /** The key sound volume. */
  KEY_VOLUME: 18,
  /** The BGM volume. */
  BGM_VOLUME: 19,
  /** The first parameter of the master effect. */
  MASTER_FX_P1: 20,
  /** The second parameter of the master effect. */
  MASTER_FX_P2: 21,
  /** The first parameter of the key effect. */
  KEY_FX_P1: 22,
  /** The second parameter of the key effect. */
  KEY_FX_P2: 23,
  /** The first parameter of the BGM effect. */
  BGM_FX_P1: 24,
  /** The second parameter of the BGM effect. */
  BGM_FX_P2: 25,
  /** The pitch. */
  PITCH: 26,
  /** The 1P LIFT (OpenLR2 only). */
  LIFT_1P: 27,
  /** The 2P LIFT (OpenLR2 only). */
  LIFT_2P: 28,
} as const;

/** One of LR2's sliders ({@link LR2_SLIDER}). */
export type LR2Slider = (typeof LR2_SLIDER)[keyof typeof LR2_SLIDER];
