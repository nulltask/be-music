import { actionIcon } from './action-icon.ts';
import type { Locale } from '@be-music/service-web-theme';
import { html, nothing, type TemplateResult } from '@be-music/service-web-theme/server';
import type { Hono } from 'hono';
import type { AppContext, AppEnv } from '../context.ts';
import { REPORT_CATEGORIES } from '../db/schema.ts';
import { Problem } from '../http/problem.ts';
import { problemText } from '../http/problem-text.ts';
import { deliverOutbox } from '../api/v0-releases.ts';
import {
  fileReport,
  reportSchema,
  RIGHTS_REPORT_FIELDS,
  RIGHTS_REPORT_LENGTHS,
  type RightsReportField,
} from '../releases/reports.ts';
import { authorOrSignIn, frameFor, idParam, page, parse, text } from './page-kit.ts';

type Category = (typeof REPORT_CATEGORIES)[number];

/** The report form's text (docs/registry-spec.md section 10). */
const TEXT = {
  en: {
    heading: 'Report this release',
    lead: 'Tell the moderators what is wrong. Only they read your report.',
    category: 'What is wrong',
    categories: {
      rights: 'It infringes my rights, or those of someone I represent',
      abuse: 'Abusive or illegal content',
      impersonation: 'It pretends to come from someone else',
      malware: 'Malware or a harmful file',
      broken: 'It does not load or play',
      other: 'Something else',
    } satisfies Record<Category, string>,
    details: 'Details',
    contact: 'Contact (an email address or a URL; required for a rights report)',
    rights: 'About the right (all required)',
    rightsLead: 'A rights report suspends distribution until a moderator reviews the case and makes a decision.',
    name: 'Name of the rights holder or their agent',
    work: 'The work (the song, sound, image or chart, and where it was published)',
    basis: 'Basis of the right (for example, you made the work, or its rights holder asked you to act for them)',
    submit: 'Send the report',
    sent: 'Thank you. The moderators will look at your report.',
    missing: 'A rights report also needs: ',
    fields: {
      name: 'the name',
      contact: 'the contact',
      work: 'the work',
      basis: 'the basis of the right',
    } satisfies Record<RightsReportField, string>,
    separator: ', ',
  },
  ja: {
    heading: 'このリリースを通報する',
    lead: '問題の内容をモデレーターに知らせてください。通報はモデレーターだけが読みます。',
    category: '問題の種類',
    categories: {
      rights: '自分（または代理する人）の権利を侵害している',
      abuse: '攻撃的な内容、違法な内容',
      impersonation: '他人になりすまして公開している',
      malware: 'マルウェアや有害なファイル',
      broken: '読み込めない、プレイできない',
      other: 'その他',
    } satisfies Record<Category, string>,
    details: '詳しい内容',
    contact: '連絡先（メールアドレスか URL。権利侵害の通報では必須）',
    rights: '権利について（すべて必須）',
    rightsLead: '権利侵害の通報があると、モデレーターが判断するまで該当するリリースの配信を停止します。',
    name: '権利者または代理人の氏名',
    work: '対象の作品（曲、音声、画像、譜面など。公開されている場所も）',
    basis: '権利の根拠（自分で制作した、権利者から依頼を受けているなど）',
    submit: '通報する',
    sent: '通報を受け付けました。モデレーターが確認します。',
    missing: '権利侵害の通報には、次の項目も必要です：',
    fields: {
      name: '氏名',
      contact: '連絡先',
      work: '対象の作品',
      basis: '権利の根拠',
    } satisfies Record<RightsReportField, string>,
    separator: '、',
  },
} as const;

interface ReportFormState extends Partial<Record<RightsReportField, string>> {
  category?: string;
  details?: string;
  /** Why the form was refused, in the page's language. */
  error?: string;
}

/** The report form for one release; a refused form comes back with what was sent. */
export function reportBody(locale: Locale, releaseId: string, state: ReportFormState = {}): TemplateResult {
  const t = TEXT[locale];
  return html`<div class="grid max-w-prose gap-4">
    <h1 class="text-2xl font-semibold tracking-tight">${t.heading}</h1>
    <p class="text-muted-foreground text-sm">${t.lead}</p>
    ${
      state.error === undefined
        ? nothing
        : html`<div class="alert" data-variant="destructive" role="alert"><section>${state.error}</section></div>`
    }
    <form class="group/report grid gap-3" method="post" action=${`/report/${releaseId}`}>
      <fieldset class="grid gap-1 text-sm">
        <legend class="font-medium">${t.category}</legend>
        ${REPORT_CATEGORIES.map(
          (category) =>
            html`<label class="flex items-center gap-2"
              ><input
                class="input"
                type="radio"
                name="category"
                value=${category}
                required
                ?checked=${state.category === category}
              />
              ${t.categories[category]}</label
            >`,
        )}
      </fieldset>
      <label class="grid gap-1 text-sm"
        >${t.details}
        <textarea
          class="textarea"
          name="details"
          placeholder=${locale === 'ja' ? '問題のある箇所とその理由' : 'Describe the issue and where it occurs'}
          rows="6"
          required
          maxlength="4000"
        >
${state.details ?? ''}</textarea
        ><span class="text-muted-foreground text-xs"
          >${locale === 'ja' ? '4000文字まで' : 'Up to 4000 characters'}</span
        ></label
      >
      <label class="grid gap-1 text-sm"
        >${t.contact}
        <input class="input" name="contact" maxlength=${RIGHTS_REPORT_LENGTHS.contact} value=${state.contact ?? ''}
      /></label>
      <fieldset class="hidden gap-3 text-sm group-has-[input[value=rights]:checked]/report:grid" data-rights>
        <legend class="font-medium">${t.rights}</legend>
        <p class="text-muted-foreground">${t.rightsLead}</p>
        <label class="grid gap-1"
          >${t.name} <input class="input" name="name" maxlength=${RIGHTS_REPORT_LENGTHS.name} value=${state.name ?? ''}
        /></label>
        ${(['work', 'basis'] as const).map(
          (field) =>
            html`<label class="grid gap-1"
              >${t[field]}
              <textarea class="textarea" name=${field} rows="3" maxlength=${RIGHTS_REPORT_LENGTHS[field]}>
${state[field] ?? ''}</textarea>
            </label>`,
        )}
      </fieldset>
      <div><button class="btn" type="submit">${actionIcon('Send')} ${t.submit}</button></div>
    </form>
  </div>`;
}

/** The page after a report was filed. */
function sentBody(locale: Locale): TemplateResult {
  const t = TEXT[locale];
  return html`<div class="grid gap-4">
    <h1 class="text-2xl font-semibold tracking-tight">${t.heading}</h1>
    <p role="status">${t.sent}</p>
  </div>`;
}

/**
 * Reporting a release from its track page (docs/registry-spec.md section 10): the page over `POST /v0/reports`. A
 * report needs a signed-in Account, as the API does, so the operator can tell reporters apart.
 */
export function mountReportPages(pages: Hono<AppEnv>): void {
  pages.get('/report/:id', async (c) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const frame = await frameFor(c, author.actor);
    return page(c, frame, TEXT[frame.locale].heading, reportBody(frame.locale, idParam(c)));
  });

  pages.post('/report/:id', async (c: AppContext) => {
    const author = await authorOrSignIn(c);
    if ('response' in author) return author.response;
    const releaseId = idParam(c);
    const form = await c.req.formData();
    const sent: ReportFormState = { category: text(form, 'category'), details: text(form, 'details') };
    for (const field of RIGHTS_REPORT_FIELDS) {
      const value = text(form, field);
      if (value !== undefined) sent[field] = value;
    }
    const frame = await frameFor(c, author.actor);
    try {
      const input = parse(reportSchema, {
        ...sent,
        releaseId,
        category: sent.category ?? '',
        details: sent.details ?? '',
      });
      await fileReport(c, author.actor, input);
      deliverOutbox(c);
    } catch (error) {
      if (!(error instanceof Problem) || error.status >= 500 || error.status === 404) throw error;
      const t = TEXT[frame.locale];
      const missing =
        sent.category === 'rights'
          ? RIGHTS_REPORT_FIELDS.filter((field) => error.issues?.some((issue) => issue.path === field))
          : [];
      const explained =
        missing.length > 0
          ? t.missing + missing.map((field) => t.fields[field]).join(t.separator)
          : (problemText(frame.locale, error.code) ?? error.message);
      return page(
        c,
        frame,
        t.heading,
        reportBody(frame.locale, releaseId, { ...sent, error: explained }),
        error.status,
      );
    }
    return page(c, frame, TEXT[frame.locale].heading, sentBody(frame.locale));
  });
}
