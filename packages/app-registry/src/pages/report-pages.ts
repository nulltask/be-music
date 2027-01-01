import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { Hono } from 'hono';
import { deliverOutbox } from '../api/v0-releases.ts';
import type { Actor, AppContext, AppEnv } from '../context.ts';
import { REPORT_CATEGORIES } from '../db/schema.ts';
import { problemText } from '../http/problem-text.ts';
import { Problem } from '../http/problem.ts';
import {
  fileReport,
  loadReportTarget,
  refusedReportFields,
  REPORT_DETAILS_LENGTH,
  reportSchema,
  RIGHTS_REPORT_LENGTHS,
  type ReportField,
  type ReportTarget,
  type ReportCategory,
} from '../releases/reports.ts';
import { actionIcon } from './action-icon.ts';
import { entityIcon } from './entity-icon.ts';
import { authorOrSignIn, frameFor, idParam, localeOf, orNotFound, page, parse, seeOther, text } from './page-kit.ts';
import { publisherLabel } from './publisher-label.ts';
import { submitButton } from './team-pages.ts';
import { pageText } from './text.ts';

const TRACKS_PATH = '/tracks';

/** The report form's text (docs/registry-spec.md section 10). */
const TEXT = {
  en: {
    heading: 'Report this track',
    lead: 'Choose what is wrong and say why. Only the operators read your report.',
    category: 'What is wrong',
    categories: {
      rights: 'It infringes someone’s rights',
      abuse: 'Inappropriate or illegal content',
      impersonation: 'It pretends to come from someone else',
      malware: 'It contains malware or a harmful file',
      broken: 'It does not load or play',
      other: 'Something else',
    } satisfies Record<ReportCategory, string>,
    details: 'Reason',
    detailsHint: (max: number) => `Up to ${max} characters`,
    contact: 'Contact (optional)',
    contactHint: 'An email address or a URL',
    rights: 'About the rights holder (optional)',
    rightsLead: 'Your report stops this track’s distribution until the operators finish their review.',
    name: 'Name of the rights holder or their agent',
    work: 'The work whose rights are infringed',
    workHint: 'The song, image or other work, and the URL where it was published',
    basis: 'Basis of the right',
    basisHint: 'For example, you made it, or its rights holder asked you to act for them',
    submit: 'Send report',
    sending: 'Sending…',
    cancel: 'Cancel',
    errors: {
      category: 'Choose what is wrong.',
      details: 'Enter the reason.',
      contact: 'Enter an email address or a URL.',
    } satisfies Partial<Record<ReportField, string>>,
    tooLong: (max: number) => `Use at most ${max} characters.`,
    sent: 'We received your report. The operators will review it.',
    sentRights: 'This track’s distribution stays stopped until they finish.',
    back: 'Back to the track',
    allTracks: 'All tracks',
    notFound: 'Track not found',
    notFoundLead: 'The link may be wrong, or the track may no longer be available.',
    signIn: 'Sign in to send a report.',
    guest: 'Guest accounts cannot send reports. First add a passkey or link Google or Discord to your account.',
  },
  ja: {
    heading: 'この楽曲を通報',
    lead: '問題の種類と理由を入力してください。内容は運営だけが確認します。',
    category: '問題の種類',
    categories: {
      rights: '権利を侵害している',
      abuse: '不適切または違法な内容',
      impersonation: '他人になりすましている',
      malware: 'マルウェアや有害なファイルを含む',
      broken: '読み込めない・プレイできない',
      other: 'その他',
    } satisfies Record<ReportCategory, string>,
    details: '通報理由',
    detailsHint: (max: number) => `${max} 文字まで`,
    contact: '連絡先（任意）',
    contactHint: 'メールアドレスか URL',
    rights: '権利者の情報（任意）',
    rightsLead: '通報すると、運営が確認を終えるまで、この楽曲の配信を停止します。',
    name: '権利者または代理人の氏名',
    work: '権利を侵害されている作品',
    workHint: '曲名・画像などと、公開場所の URL',
    basis: '権利の根拠',
    basisHint: '例：自分で制作した、権利者から依頼を受けた',
    submit: '通報する',
    sending: '送信しています…',
    cancel: 'キャンセル',
    errors: {
      category: '問題の種類を選んでください。',
      details: '通報理由を入力してください。',
      contact: '連絡先をメールアドレスか URL で入力してください。',
    } satisfies Partial<Record<ReportField, string>>,
    tooLong: (max: number) => `${max} 文字以内で入力してください。`,
    sent: '通報を受け付けました。運営が内容を確認します。',
    sentRights: '確認が終わるまで、この楽曲の配信を停止します。',
    back: '楽曲ページに戻る',
    allTracks: '楽曲一覧へ',
    notFound: '楽曲が見つかりません',
    notFoundLead: 'リンクが正しくないか、楽曲が公開されていない可能性があります。',
    signIn: '通報するには、ログインしてください。',
    guest: 'ゲストアカウントでは通報できません。先にパスキーを追加するか、Google または Discord と連携してください。',
  },
} as const;

type Text = (typeof TEXT)[Locale];

const LENGTHS = { details: REPORT_DETAILS_LENGTH, ...RIGHTS_REPORT_LENGTHS } as const;
/** The fields in the order the form shows them. */
const FIELD_ORDER = ['category', 'details', 'contact', 'name', 'work', 'basis'] as const satisfies ReportField[];

interface ReportFormState {
  typed: Partial<Record<ReportField, string>>;
  refused: ReadonlySet<ReportField>;
  /** Why the report was refused, where no field is to blame. */
  error?: string;
}

/** What the report is about, so that nobody reports another track by mistake. */
const targetCard = (locale: Locale, target: ReportTarget, issuer: string | undefined) =>
  html`<div class="card gap-1 px-3 py-2.5 text-sm" data-report-target>
    <p class="flex items-start gap-1.5 font-medium">
      <span class="mt-0.5">${entityIcon('track')}</span><span class="min-w-0 wrap-anywhere">${target.title}</span>
    </p>
    <p class="text-muted-foreground flex flex-wrap items-center gap-x-2">
      <span class="wrap-anywhere">${target.artist}</span
      ><span aria-hidden="true">·</span> ${publisherLabel(target.publisher, issuer)}<span aria-hidden="true">·</span>
      <span>${pageText(locale).publish.revision(target.revision)}</span>
    </p>
  </div>`;

function formFields(t: Text, { typed, refused }: ReportFormState) {
  const first = FIELD_ORDER.find((field) => refused.has(field));
  const errorId = (field: ReportField) => `report-${field}-error`;
  const errorOf = (field: ReportField) => {
    if (!refused.has(field)) return nothing;
    const message = field in t.errors ? t.errors[field as keyof typeof t.errors] : undefined;
    const max = field === 'category' ? undefined : LENGTHS[field];
    return html`<p class="text-destructive" id=${errorId(field)} data-field-error=${field}>
      ${max !== undefined && (message === undefined || (typed[field]?.length ?? 0) > max) ? t.tooLong(max) : message}
    </p>`;
  };
  const textField = (
    field: Exclude<ReportField, 'category'>,
    input: { label: string; hint: string; rows?: number },
  ) => {
    const { label, hint, rows } = input;
    const wrong = refused.has(field);
    const described = [hint === '' ? '' : `report-${field}-hint`, wrong ? errorId(field) : '']
      .filter(Boolean)
      .join(' ');
    return html`<div class="grid gap-1">
      <label class="font-medium" for=${`report-${field}`}>${label}</label>
      ${
        rows === undefined
          ? html`<input
              class="input"
              id=${`report-${field}`}
              name=${field}
              maxlength=${LENGTHS[field]}
              value=${typed[field] ?? ''}
              aria-invalid=${wrong ? 'true' : nothing}
              aria-describedby=${described || nothing}
              ?autofocus=${field === first}
            />`
          : html`<textarea
              class="textarea"
              id=${`report-${field}`}
              name=${field}
              rows=${rows}
              maxlength=${LENGTHS[field]}
              aria-invalid=${wrong ? 'true' : nothing}
              aria-describedby=${described || nothing}
              ?autofocus=${field === first}
            >
${typed[field] ?? ''}</textarea>`
      }
      ${hint === '' ? nothing : html`<p class="text-muted-foreground text-xs" id=${`report-${field}-hint`}>${hint}</p>`}
      ${wrong ? errorOf(field) : nothing}
    </div>`;
  };
  // Folded until asked for; what was typed there, and what is wrong with it, stays in view.
  const open = (['name', 'work', 'basis'] as const).some((field) => typed[field] !== undefined);
  return html`<fieldset class="grid gap-1" aria-describedby=${refused.has('category') ? errorId('category') : nothing}>
      <legend class="mb-1 font-medium">${t.category}</legend>
      ${REPORT_CATEGORIES.map(
        (category, index) =>
          html`<label class="flex items-center gap-2 py-2 sm:py-0.5"
            ><input
              class="input"
              type="radio"
              name="category"
              value=${category}
              ?checked=${typed.category === category}
              ?autofocus=${first === 'category' && index === 0}
            />
            ${t.categories[category]}</label
          >`,
      )}
      ${errorOf('category')}
    </fieldset>
    <p class="hidden items-start gap-2 group-has-[input[value=rights]:checked]/report:flex" data-rights-notice>
      <span class="mt-0.5">${actionIcon('TriangleAlert')}</span><span>${t.rightsLead}</span>
    </p>
    ${textField('details', { label: t.details, hint: t.detailsHint(LENGTHS.details), rows: 6 })}
    ${textField('contact', { label: t.contact, hint: t.contactHint })}
    <details class="hidden group-has-[input[value=rights]:checked]/report:block" data-rights ?open=${open}>
      <summary class="cursor-pointer font-medium">${t.rights}</summary>
      <div class="mt-3 grid gap-4">
        ${textField('name', { label: t.name, hint: '' })}
        ${textField('work', { label: t.work, hint: t.workHint, rows: 3 })}
        ${textField('basis', { label: t.basis, hint: t.basisHint, rows: 3 })}
      </div>
    </details>`;
}

const NOTHING_TYPED: ReportFormState = { typed: {}, refused: new Set() };

/** The report form for one release; a refused form comes back with what was sent and what each field lacks. */
export function reportBody(
  locale: Locale,
  input: { releaseId: string; target: ReportTarget; issuer?: string | undefined },
  state: ReportFormState = NOTHING_TYPED,
): TemplateResult {
  const t = TEXT[locale];
  return html`<div class="grid max-w-prose gap-4">
    <div class="grid gap-2">
      <h1 class="text-2xl font-semibold tracking-tight">${t.heading}</h1>
      <p class="text-muted-foreground text-sm">${t.lead}</p>
    </div>
    ${targetCard(locale, input.target, input.issuer)}
    ${
      state.error === undefined
        ? nothing
        : html`<div class="alert" data-variant="destructive" role="alert"><section>${state.error}</section></div>`
    }
    <form
      class="group/report grid gap-4 text-sm"
      method="post"
      action=${`/report/${input.releaseId}`}
      id="report-form"
      novalidate
      data-update
    >
      ${formFields(t, state)}
      <div class="flex flex-wrap items-center gap-2">
        ${submitButton('report-form', html`${actionIcon('Flag')} ${t.submit}`, t.sending)}
        <a class="btn" data-variant="outline" href=${input.target.href ?? TRACKS_PATH}>${t.cancel}</a>
      </div>
    </form>
  </div>`;
}

/** The page after a report was filed. A rights report stopped the track, whose page is gone until it is decided. */
function sentBody(locale: Locale, target: ReportTarget, rights: boolean): TemplateResult {
  const t = TEXT[locale];
  const href = rights ? null : target.href;
  return html`<div class="grid max-w-prose gap-4">
    <h1 class="text-2xl font-semibold tracking-tight">${t.heading}</h1>
    <div class="grid gap-1 text-sm" role="status">
      <p class="flex items-start gap-2">
        <span class="mt-0.5">${actionIcon('Check')}</span
        ><span>${t.sent}${rights ? html`<br />${t.sentRights}` : nothing}</span>
      </p>
    </div>
    <div>
      <a class="btn" data-variant="outline" href=${href ?? TRACKS_PATH}>${href === null ? t.allTracks : t.back}</a>
    </div>
  </div>`;
}

const notFoundBody = (t: Text) =>
  html`<div class="grid max-w-prose gap-4">
    <h1 class="text-2xl font-semibold tracking-tight">${t.notFound}</h1>
    <p class="text-sm">${t.notFoundLead}</p>
    <div><a class="btn" data-variant="outline" href=${TRACKS_PATH}>${t.allTracks}</a></div>
  </div>`;

/** What was typed, as the chosen kind asks for it: the items of a rights report count only for one. */
function typedReport(form: FormData): ReportFormState['typed'] {
  const category = text(form, 'category');
  const rights = category === 'rights';
  const typed: ReportFormState['typed'] = {};
  const values = {
    category,
    details: text(form, 'details'),
    contact: text(form, 'contact'),
    ...(rights ? { name: text(form, 'name'), work: text(form, 'work'), basis: text(form, 'basis') } : {}),
  };
  for (const field of FIELD_ORDER) {
    const value = values[field];
    if (value !== undefined) typed[field] = value;
  }
  return typed;
}

/**
 * Reporting a release from its track page (docs/registry-spec.md section 10): the page over `POST /v0/reports`. A
 * report needs a signed-in Account, as the API does, so the operator can tell reporters apart.
 */
export function mountReportPages(pages: Hono<AppEnv>): void {
  const reporter = (c: AppContext) =>
    authorOrSignIn(c, (locale) => {
      const { heading, signIn, guest } = TEXT[locale];
      return { heading, lead: signIn, guestLead: guest };
    });
  const targetOf = (c: AppContext, actor: Actor) => orNotFound(loadReportTarget(c, actor, idParam(c)));
  const notFoundPage = async (c: AppContext, actor: Actor) => {
    const frame = await frameFor(c, actor);
    const t = TEXT[frame.locale];
    return page(c, frame, t.notFound, notFoundBody(t), 404);
  };

  pages.get('/report/:id', async (c) => {
    const author = await reporter(c);
    if ('response' in author) return author.response;
    const target = await targetOf(c, author.actor);
    if (target === undefined) return notFoundPage(c, author.actor);
    const frame = await frameFor(c, author.actor);
    const sent = c.req.query('sent');
    return page(
      c,
      frame,
      TEXT[frame.locale].heading,
      sent === undefined
        ? reportBody(frame.locale, { releaseId: idParam(c), target, issuer: c.env.AUTH_ISSUER })
        : sentBody(frame.locale, target, sent === 'rights'),
    );
  });

  pages.post('/report/:id', async (c: AppContext) => {
    const author = await reporter(c);
    if ('response' in author) return author.response;
    const releaseId = idParam(c);
    const target = await targetOf(c, author.actor);
    if (target === undefined) return notFoundPage(c, author.actor);
    const typed = typedReport(await c.req.formData());
    const refusedPage = async (state: Omit<ReportFormState, 'typed'>, status: number) => {
      const frame = await frameFor(c, author.actor);
      const input = { releaseId, target, issuer: c.env.AUTH_ISSUER };
      return page(c, frame, TEXT[frame.locale].heading, reportBody(frame.locale, input, { typed, ...state }), status);
    };
    const refused = refusedReportFields(typed);
    if (refused.size > 0) return refusedPage({ refused }, 400);
    try {
      await fileReport(c, author.actor, parse(reportSchema, { ...typed, releaseId }));
    } catch (error) {
      if (!(error instanceof Problem) || error.status >= 500 || error.status === 404) throw error;
      const locale = localeOf(c);
      return refusedPage({ refused, error: problemText(locale, error.code) ?? error.message }, error.status);
    }
    deliverOutbox(c);
    return seeOther(c, `/report/${releaseId}?sent=${typed.category}`);
  });
}

/** What a report says is wrong, in the words its reporter chose. */
export const reportCategoryLabel = (locale: Locale, category: ReportCategory): string =>
  TEXT[locale].categories[category];
