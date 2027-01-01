import { hasUnsentRegistration } from './registration.ts';
import { uploadsPending, type LiveUpload } from './upload-dock.ts';

/** The forms on their way to the server (client/in-place.ts). */
export const formsOnTheirWay = new Set<HTMLFormElement>();

/**
 * Whether loading the page again would lose something the author did: an upload other than `except` with work left, a
 * form still on its way, or a registration filled in and not sent, unless it was kept for after the reload
 * (`registrationKept`). Every reload the script does asks here first.
 */
export const reloadLoses = (except?: LiveUpload, registrationKept = false) =>
  uploadsPending(except) || formsOnTheirWay.size > 0 || (!registrationKept && hasUnsentRegistration(document));
