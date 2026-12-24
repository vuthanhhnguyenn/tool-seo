import { Inject, Injectable } from '@nestjs/common';
import {
  ArticleDetailSchema,
  parseWrittenArticle,
  signJwt,
  type DraftDoc,
} from '@seo/shared';
import { z } from 'zod';
import { ENV, type Env } from '../../../core/config/env';
import { ArticleSaver } from '../article-saver';
import { SkillStore } from '../skill.store';
import { ACTIONS, type Action } from './actions';
import { fitResult } from './fit-result';

const TIMEOUT_MS = 14 * 60_000;
const PARAM = /\{(\w+)(:text)?\}/g;

export type ToolContext = {
  user: string;
  signal: AbortSignal;
  granted: ReadonlySet<string>;
};

export type ToolContent =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };

/** An answer Claude can read and act on, not a crash. */
export class ToolError extends Error {}

/** Everything Claude may send to an action: the numbers in its path, its query and its body. */
export function inputOf(action: Action): z.ZodObject {
  if (action.input) return z.object(action.input);
  const shape: Record<string, z.ZodType> = {};
  for (const [, name, text] of (action.route?.[1] ?? '').matchAll(PARAM))
    shape[name] = text ? z.string().min(1) : z.number().int().min(0);
  return z.object({
    ...shape,
    ...action.query,
    ...(action.body ? { body: action.body } : {}),
  });
}

/**
 * Carries out actions by calling the API the same way the web app does, so every check,
 * lock and history of the tool also applies to Claude.
 */
@Injectable()
export class ToolRunner {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly saver: ArticleSaver,
    private readonly skills: SkillStore,
  ) {}

  /** Checks the input and returns what will be sent. */
  prepare(action: Action, args: unknown) {
    const parsed = inputOf(action).safeParse(args ?? {});
    if (!parsed.success)
      throw new ToolError(
        `Dữ liệu chưa đúng: ${z.prettifyError(parsed.error)}`,
      );
    const input = parsed.data;
    const path = (action.route?.[1] ?? action.id).replace(PARAM, (_, name) =>
      encodeURIComponent(String(input[name as string])),
    );
    const query = new URLSearchParams();
    const values = input as Record<string, string | number | undefined>;
    for (const name of Object.keys(action.query ?? {})) {
      const value = values[name];
      if (value !== undefined) query.set(name, String(value));
    }
    return {
      input,
      path: query.size ? `${path}?${query}` : path,
      body: action.fixedBody ?? input.body,
    };
  }

  async run(
    action: Action,
    { input, path, body }: ReturnType<ToolRunner['prepare']>,
    context: ToolContext,
  ): Promise<string | ToolContent[]> {
    if (action.returnsImages && action.route)
      return imageContent(
        await this.call(action.route[0], path, body, context),
      );
    if (action.route)
      return fitResult(await this.call(action.route[0], path, body, context));
    switch (action.id) {
      case 'tool_overview':
        return fitResult(await this.overview(context));
      case 'articles_save_written':
        return fitResult(await this.saveArticle(input, context));
      case 'articles_edit_text':
        return fitResult(await this.editText(input, context));
      case 'research_add_volume':
        return fitResult(await this.addVolume(input, context));
      case 'skills_save':
        return fitResult(await this.saveSkill(input));
      default:
        throw new Error(`Action ${action.id} has no handler`);
    }
  }

  private async call(
    method: string,
    path: string,
    body: unknown,
    context: ToolContext,
  ): Promise<unknown> {
    const headers: Record<string, string> = {
      'x-api-key': this.env.API_KEY,
      'x-user-email': context.user,
    };
    if (this.env.AUTH_ENABLED) {
      const now = Math.floor(Date.now() / 1000);
      headers.authorization = `Bearer ${await signJwt(
        { sub: context.user, iat: now, exp: now + 300, iss: 'seo-tool' },
        this.env.AUTH_SECRET,
      )}`;
    }
    if (body !== undefined) headers['content-type'] = 'application/json';
    let response: Response;
    try {
      response = await fetch(`http://127.0.0.1:${this.env.PORT}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.any([
          context.signal,
          AbortSignal.timeout(TIMEOUT_MS),
        ]),
      });
    } catch {
      throw new ToolError(
        context.signal.aborted
          ? 'Người dùng đã dừng'
          : 'Tool không trả lời kịp, thử lại sau',
      );
    }
    const text = await response.text();
    if (response.headers.get('content-type')?.includes('text/event-stream'))
      return streamResult(text);
    if (!response.ok) throw new ToolError(errorText(response.status, text));
    if (!text) return { ok: true };
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }

  private async overview(context: ToolContext) {
    const counts: Record<string, unknown> = {};
    const total = z.object({ total: z.number() });
    const read = async (
      id: string,
      label: string,
      count: (data: unknown) => unknown,
    ) => {
      if (!context.granted.has(id)) return;
      const action = ACTIONS.find((a) => a.id === id)!;
      const request = this.prepare(action, action.query?.limit && { limit: 1 });
      counts[label] = await this.call('GET', request.path, undefined, context)
        .then(count)
        .catch((error: Error) => `không đọc được: ${error.message}`);
    };
    const all = (data: unknown) => total.parse(data).total;
    await Promise.all([
      read('research_list', 'Lượt nghiên cứu từ khóa', all),
      read('competitors_list', 'Lượt phân tích đối thủ', all),
      read('articles_list', 'Bài viết trong tool', all),
      read('batches_list', 'Lô viết bài', all),
      read('pipelines_list', 'Quy trình SEO', all),
      read('catalog_summary', 'Dữ liệu website đã đồng bộ', (data) => data),
    ]);
    return counts;
  }

  private async saveArticle(
    input: Record<string, unknown>,
    context: ToolContext,
  ) {
    const request = input as {
      keyword: string;
      secondary: string[];
      pageType: 'blog' | 'product';
      intent: 'informational';
      groupId?: number;
      facts: string;
      competitorRunId?: number;
      markdown: string;
    };
    const article = parseWrittenArticle(request.markdown);
    if (!article?.title || !article.meta || article.sections.length === 0)
      throw new ToolError(
        'Không đọc được bài. markdown phải mở đầu bằng khối --- có title, meta, slug, rồi dòng # H1, mở bài và các mục ##.',
      );
    const articleId = await this.saver
      .save(
        article,
        {
          keyword: request.keyword,
          secondary: request.secondary,
          pageType: request.pageType,
          intent: request.intent,
          groupId: request.groupId ?? null,
          briefFacts: request.facts,
          competitorRunId: request.competitorRunId ?? null,
          facts: '',
          catalogText: '',
        },
        context.user,
      )
      .catch((error: Error) => {
        throw new ToolError(error.message);
      });
    const saved = ArticleDetailSchema.parse(
      await this.call(
        'GET',
        `/writing/articles/${articleId}`,
        undefined,
        context,
      ),
    );
    return {
      articleId,
      openAt: `/writing/${articleId}`,
      findings: saved.draftReport?.findings ?? [],
    };
  }

  /** Replaces exact sentences, so a small fix does not send the whole article back and forth. */
  private async editText(input: Record<string, unknown>, context: ToolContext) {
    const { id, edits } = input as {
      id: number;
      edits: { find: string; replace: string }[];
    };
    const detail = ArticleDetailSchema.parse(
      await this.call('GET', `/writing/articles/${id}`, undefined, context),
    );
    if (!detail.draft) throw new ToolError('Bài này chưa có nội dung');
    const draft = applyEdits(detail.draft, edits);
    return this.call('PUT', `/writing/articles/${id}/draft`, draft, context);
  }

  /** The page takes a Keyword Planner file, so the numbers are sent as one. */
  private addVolume(input: Record<string, unknown>, context: ToolContext) {
    const { id, volumes } = input as {
      id: number;
      volumes: { keyword: string; volume: number }[];
    };
    const csv = [
      'Keyword,Avg. monthly searches',
      ...volumes.map((v) => `"${v.keyword.replaceAll('"', '""')}",${v.volume}`),
    ].join('\n');
    return this.call(
      'POST',
      `/research/runs/${id}/volume`,
      { file: Buffer.from(csv).toString('base64') },
      context,
    );
  }

  private async saveSkill(input: Record<string, unknown>) {
    const { name, files } = input as {
      name: string;
      files: { path: string; content: string }[];
    };
    const skill = await this.skills.merge(name, files).catch((error: Error) => {
      throw new ToolError(error.message);
    });
    return { saved: skill.name, files: skill.files.map((f) => f.path) };
  }
}

const LookedSchema = z.object({
  images: z.array(
    z.object({
      url: z.string(),
      mimeType: z.string().optional(),
      data: z.string().optional(),
      error: z.string().optional(),
    }),
  ),
});

/** Each picture after its address, so Claude knows which one it is looking at. */
export function imageContent(answer: unknown): ToolContent[] {
  return LookedSchema.parse(answer).images.flatMap(
    ({ url, mimeType, data, error }): ToolContent[] =>
      data && mimeType
        ? [
            { type: 'text', text: url },
            { type: 'image', data, mimeType },
          ]
        : [{ type: 'text', text: `${url}: không xem được (${error})` }],
  );
}

type Text = { get: () => string; set: (value: string) => void };

export function applyEdits(
  source: DraftDoc,
  edits: { find: string; replace: string }[],
): DraftDoc {
  const doc = structuredClone(source);
  const field = <K extends string>(owner: { [key in K]?: string }, key: K) => ({
    get: () => owner[key] ?? '',
    set: (value: string) => {
      owner[key] = value;
    },
  });
  const places: Text[] = [
    field(doc.draft, 'title'),
    field(doc.draft, 'h1'),
    field(doc.draft, 'meta'),
    field(doc.draft, 'slug'),
    field(doc.draft, 'intro'),
    ...doc.draft.sections.flatMap((s) => [
      field(s, 'heading'),
      field(s, 'text'),
    ]),
    ...doc.faq.flatMap((f) => [field(f, 'question'), field(f, 'answer')]),
  ];
  for (const { find, replace } of edits) {
    const found = places.flatMap((place) =>
      Array<Text>(place.get().split(find).length - 1).fill(place),
    );
    const short = find.length > 80 ? `${find.slice(0, 80)}…` : find;
    if (found.length === 0)
      throw new ToolError(
        `Không thấy "${short}" trong bài. Chưa sửa gì. Đọc lại bài bằng articles_get rồi chép đúng nguyên văn.`,
      );
    if (found.length > 1)
      throw new ToolError(
        `"${short}" xuất hiện ${found.length} lần. Chưa sửa gì. Chép dài hơn để chỉ đúng một chỗ.`,
      );
    // A function, so "$&" in the new text stays as typed.
    found[0].set(found[0].get().replace(find, () => replace));
  }
  return doc;
}

/** The Writer streams its AI steps; Claude only needs how they ended. */
export function streamResult(text: string): unknown {
  let result: unknown = null;
  for (const block of text.split('\n\n')) {
    const name = /^event: (.*)$/m.exec(block)?.[1];
    const raw = /^data: (.*)$/m.exec(block)?.[1];
    if (!name || !raw) continue;
    const data = JSON.parse(raw) as { message?: string };
    if (name === 'error')
      throw new ToolError(data.message ?? 'Bước này bị lỗi giữa chừng');
    if (name === 'done') result = { ok: true, ...data };
  }
  if (!result) throw new ToolError('Bước này dừng trước khi xong');
  return result;
}

function errorText(status: number, text: string): string {
  try {
    const { message } = JSON.parse(text) as { message?: string | string[] };
    if (message) return `Lỗi ${status}: ${[message].flat().join('; ')}`;
  } catch {
    /* not JSON */
  }
  return `Lỗi ${status}: ${text.slice(0, 300)}`;
}
