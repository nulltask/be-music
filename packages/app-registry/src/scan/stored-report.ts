import { SCAN_REPORT_VERSION, type ScanReport } from './analyze.ts';

/** A stored scan report, or `undefined` for one this version of the scan cannot read (docs/versioning.md). */
export async function readScanReport(object: Pick<R2ObjectBody, 'json'>): Promise<ScanReport | undefined> {
  const report = await object.json<ScanReport | null>().catch((error: unknown) => {
    if (error instanceof SyntaxError) return null;
    throw error;
  });
  return report?.version === SCAN_REPORT_VERSION ? report : undefined;
}
