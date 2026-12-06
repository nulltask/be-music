import { collectWorkerTransferables } from '../../../packages/app-play/src/worker-transferables.ts';
import { executeBrowserTask } from '@be-music/player-browser/compute';
import {
  prepareScoreboardSubmission,
  prepareCourseScoreboardSubmission,
} from '../../../packages/app-play/src/scoreboard.ts';

import { preparePlaybackTask, type PreparePlaybackTaskInput } from './preparation.ts';
type Single = Parameters<typeof prepareScoreboardSubmission>;
type Course = Parameters<typeof prepareCourseScoreboardSubmission>;
const scope = globalThis as unknown as {
  onmessage: (event: MessageEvent) => void;
  postMessage: (message: unknown, transfer: Transferable[]) => void;
};
scope.onmessage = (event) => {
  const { id, name, input } = event.data as { id: number; name: string; input: unknown };
  void (async () => {
    switch (name) {
      case 'prepare-playback':
        return preparePlaybackTask(input as PreparePlaybackTaskInput);
      case 'submission':
        return prepareScoreboardSubmission(...(input as Single));
      case 'course-submission':
        return prepareCourseScoreboardSubmission(...(input as Course));
      case 'gzip-json':
        return new Uint8Array(
          await new Response(
            new Blob([JSON.stringify(input)]).stream().pipeThrough(new CompressionStream('gzip')),
          ).arrayBuffer(),
        );
      default:
        return executeBrowserTask(name, input);
    }
  })()
    .then((value) => scope.postMessage({ id, value }, collectWorkerTransferables(value)))
    .catch((error: unknown) =>
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) }, []),
    );
};
