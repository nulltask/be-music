import { restoreRegistration } from './registration.ts';
import { showUnsentRegistration } from './registration-notice.ts';
import { mountRegistrationSteps } from './registration-steps.ts';
import { mountEditor } from './editor.ts';
import { animateJobProgress } from './job-progress.ts';
import { mountSuggest } from './suggest.ts';
import { isLive } from './upload-dock.ts';
import { showSkippedArchives } from './skipped-archives.ts';
import { mountUpload } from './upload.ts';
import { mountTrackSelection } from './track-selection.ts';
import { mountTransferSelection } from './transfer-selection.ts';

/**
 * Sets up the elements of the page in view that need the script. It runs wherever new ones may have come in: on load,
 * after a navigation and after each in-place update, such as the poll that brings a draft's files section back once a
 * scan asks for fixes. An element set up before is left as it is or brought up to date.
 */
export function setUpElements(root: Document): void {
  // The upload sections; an upload that came back from the dock is running already.
  showSkippedArchives(root);
  for (const upload of root.querySelectorAll<HTMLElement>('[data-upload]')) if (!isLive(upload)) mountUpload(upload);
  // The steps open at the one the author left, which takes the role they chose.
  restoreRegistration(root);
  mountRegistrationSteps(root);
  showUnsentRegistration(root);
  animateJobProgress(root);
  // The row editors, each of which mounts its own suggestions, and the suggestions of the other fields.
  for (const editor of root.querySelectorAll<HTMLElement>('[data-editor]')) mountEditor(editor);
  for (const input of root.querySelectorAll<HTMLInputElement>('input[data-suggest-url]')) mountSuggest(input);
  mountTrackSelection(root);
  mountTransferSelection(root);
  // Package entries save in one generation-checked request, even when the drag crosses many rows.
  for (const grip of root.querySelectorAll<HTMLElement>('[data-package-release]')) grip.hidden = false;
}
