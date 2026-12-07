import * as v from 'valibot';
import { Problem } from './problem.ts';

/** The largest JSON request body the publisher API reads. */
export const MAX_JSON_BODY_BYTES = 64 * 1024;

/** Reads a JSON body of at most `MAX_JSON_BODY_BYTES` and validates it, answering 413, 415, 400 or 422 otherwise. */
export async function readJSONBody<const Schema extends v.GenericSchema>(
  request: Request,
  schema: Schema,
): Promise<v.InferOutput<Schema>> {
  const type = request.headers.get('content-type') ?? '';
  if (!/^application\/json\s*(?:;|$)/i.test(type)) {
    throw new Problem(415, 'unsupported-media-type', 'Send the body as application/json.');
  }
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_JSON_BODY_BYTES) throw tooLarge();
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_JSON_BODY_BYTES) throw tooLarge();
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Problem(400, 'invalid-body', 'The body is not UTF-8 JSON.');
  }
  const result = v.safeParse(schema, value);
  if (!result.success) {
    throw new Problem(
      422,
      'invalid-request',
      'The body does not match the request schema.',
      result.issues.map((issue) => ({ path: issuePath(issue.path), message: issue.message })),
    );
  }
  return result.output;
}

const tooLarge = () => new Problem(413, 'payload-too-large', `The body is larger than ${MAX_JSON_BODY_BYTES} bytes.`);

function issuePath(path: readonly { key: unknown }[] | undefined): string {
  if (path === undefined) return '';
  return path.map((item) => `/${String(item.key).replaceAll('~', '~0').replaceAll('/', '~1')}`).join('');
}

/** Whether a string holds a C0 or C1 control character, which names and slugs refuse. */
export function hasControlCharacter(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

/** A display name: trimmed, 1 to 64 characters, no control characters. */
export const displayNameSchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1, 'A display name is required.'),
  v.maxLength(64, 'A display name is at most 64 characters.'),
  v.check((value) => !hasControlCharacter(value), 'A display name holds no control characters.'),
);
