/**
 * API errors as `application/problem+json` (RFC 9457) with a stable `code` and the request's ID
 * (docs/registry-spec.md section 7). Messages never carry internal paths or secrets.
 */

export type ProblemCode =
  | 'invalid-request'
  | 'sign-in-required'
  | 'account-required'
  | 'invalid-origin'
  | 'forbidden'
  | 'not-found'
  | 'conflict'
  | 'slug-taken'
  | 'last-owner'
  | 'invitation-expired'
  | 'terms-changed'
  | 'rights-undeclared'
  | 'preview-expired'
  | 'not-configured'
  | 'precondition-required'
  | 'generation-mismatch'
  | 'invalid-state'
  | 'upload-expired'
  | 'upload-incomplete'
  | 'quota-exceeded'
  | 'storage-unavailable'
  | 'idempotency-key-required'
  | 'idempotency-key-reused'
  | 'request-in-progress'
  | 'payload-too-large'
  | 'unsupported-media-type'
  | 'invalid-body'
  | 'accounts-unavailable'
  | 'release-taken-down'
  | 'release-held'
  | 'artifact-missing'
  | 'invalid-course'
  | 'chart-not-found'
  | 'invalid-manifest'
  | 'catalog-changed'
  | 'entry-not-allowed'
  | 'rate-limited'
  | 'intake-paused'
  | 'too-many-jobs'
  | 'draft-quota'
  | 'internal';

export interface ProblemIssue {
  path: string;
  message: string;
}

const TITLES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  410: 'Gone',
  411: 'Length Required',
  413: 'Content Too Large',
  415: 'Unsupported Media Type',
  416: 'Range Not Satisfiable',
  422: 'Unprocessable Content',
  428: 'Precondition Required',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  503: 'Service Unavailable',
};

/** Thrown by a handler to answer with a problem; anything else thrown answers 500 `internal`. */
export class Problem extends Error {
  readonly status: number;
  readonly code: ProblemCode;
  readonly issues: readonly ProblemIssue[] | undefined;

  constructor(status: number, code: ProblemCode, detail: string, issues?: readonly ProblemIssue[]) {
    super(detail);
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

export function problemResponse(problem: Problem, requestId: string): Response {
  const body = {
    type: 'about:blank',
    title: TITLES[problem.status] ?? 'Error',
    status: problem.status,
    detail: problem.message,
    code: problem.code,
    requestId,
    ...(problem.issues === undefined ? {} : { issues: problem.issues }),
  };
  return new Response(JSON.stringify(body), {
    status: problem.status,
    headers: {
      'content-type': 'application/problem+json',
      'cache-control': 'no-store',
      // The rate limits count per minute (src/http/rate-limit.ts).
      ...(problem.code === 'rate-limited' ? { 'retry-after': '60' } : {}),
    },
  });
}

export const notFound = (what: string) => new Problem(404, 'not-found', `${what} does not exist.`);
export const forbidden = (detail: string) => new Problem(403, 'forbidden', detail);
