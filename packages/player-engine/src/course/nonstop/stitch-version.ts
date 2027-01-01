/**
 * The version of the stitching rules `stitchNonstopCourse` follows. A NONSTOP replay records it
 * (`ReplayNonstopRun.stitch`), and one that names another version is not read. `0` while the rules are still being
 * defined: they may change without the number moving (docs/versioning.md).
 */
export const NONSTOP_STITCH_VERSION = 0;
