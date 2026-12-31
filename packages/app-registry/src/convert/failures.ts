/**
 * The failures of a conversion that the rest of the service acts on, each made and recognised here. A Durable Object's
 * RPC and a stored job keep only an error's message, so the message is what tells one failure from another: worded in
 * two places, a changed word would turn a failure that passes into one that is final.
 */

const NOT_STARTED = 'The Container did not start: ';
const UNKNOWN_RECIPE = 'No such recipe: ';
const EXITED = ' exited with ';

/** The Container of a conversion did not start. */
export function containerNotStarted(cause: unknown): Error {
  return new Error(NOT_STARTED + (cause instanceof Error ? cause.message : String(cause)));
}

/** The code does not know a recipe: a mistake, or an instance that still runs the code of before a deployment. */
export function unknownRecipe(recipeId: string): Error {
  return new Error(UNKNOWN_RECIPE + recipeId);
}

/** What a command of the Container that ended with an error says. */
export function commandFailure(command: string, exitCode: number, output: string): string {
  return `${command}${EXITED}${exitCode}: ${output}`;
}

/** Whether an error says FFmpeg ran and refused, which is final, and not that the Container did not answer. */
export function isConversionRefusal(error: unknown): boolean {
  return error instanceof Error && error.message.includes(`ffmpeg${EXITED}`);
}

/**
 * Whether a conversion failed because its instance was not ready for it: the platform had no Container to give it and
 * says to try again, its Container did not start, or the instance still runs the code of before a deployment and does
 * not know a recipe that the deployment added (seen a minute after one; the instances are replaced within minutes).
 */
export function isConverterUnavailable(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message.startsWith(NOT_STARTED) ||
      error.message.startsWith(UNKNOWN_RECIPE) ||
      // The platform's words.
      /no container instance/i.test(error.message))
  );
}
