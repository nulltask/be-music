/**
 * Runs the batch that stores a submission. The same submission can arrive twice at once: both find nothing stored under
 * their submission id, and the second batch then fails on it. That request answers from what the first one stored, as a
 * later resubmission does, and drops the replay it put in R2 for its own row. Any other failure is thrown.
 */
export async function storeOnce<Rows, Answer>(submission: {
  /** The id of the row the batch writes. */
  id: string;
  store: () => Promise<Rows>;
  /** The submission stored under the same submission id, if any: the id of its row, and what to answer. */
  findStored: () => Promise<{ id: string; answer: Answer } | undefined>;
  blobs: Pick<R2Bucket, 'delete'>;
  replayKey: string;
}): Promise<{ rows: Rows } | { stored: Answer }> {
  try {
    return { rows: await submission.store() };
  } catch (error) {
    const stored = await submission.findStored();
    if (stored === undefined) throw error;
    // A batch can also be stored with its answer lost on the way: the row is then this request's, and keeps its replay.
    if (stored.id !== submission.id) await submission.blobs.delete(submission.replayKey);
    return { stored: stored.answer };
  }
}
