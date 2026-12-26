import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  parseWrittenArticle,
  type FindingDto,
  type ClaudeMessage,
  type ClaudeSendSchema,
  type ClaudeSource,
  type ClaudeSourceItem,
  type ClaudeSourceTopic,
  type ClaudeStatus,
  type ClaudeAsk,
  type ClaudeStreamEvent,
  type ClaudeThread,
  type ClaudeThreadSummary,
} from '@seo/shared';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { ENV, type Env } from '../../core/config/env';
import { CatalogService } from '../../core/catalog/catalog.service';
import { ArticleSaver } from './article-saver';
import { checkArticle } from './check-article';
import { WriterKnowledge } from '../../core/writer/writer-knowledge';
import { readImages, type CliImage } from './cli-image';
import { applyFixes, unsupported } from './fact-check';
import { ClaudeCliRunner } from './claude-cli.runner';
import {
  analyzePrompt,
  analyzeRunPrompt,
  factCheckPrompt,
  imagesNote,
  fixable,
  pageList,
  revisePrompt,
  systemPrompt,
  writePrompt,
  writingGuide,
} from './prompts';
import { ResearchSource } from './research-source';
import { SkillStore } from './skill.store';
import {
  ThreadStore,
  type StoredMessage,
  type ThreadDoc,
} from './thread.store';
import { Trail } from './trail';
import { ToolServer } from './tools/tool-server';

/** Each run is a program of a few hundred MB, and there is one user. */
const MAX_RUNS = 2;
const HISTORY_CHARS = 100_000;
/** Pictures sent again when the CLI has lost the session. */
const HISTORY_IMAGES = 10;

type Listener = (event: ClaudeStreamEvent) => void;
type Run = {
  text: string;
  activity: string | null;
  trail: Trail;
  abort: AbortController;
  listeners: Set<Listener>;
  finished: Promise<void>;
};
type Send = z.output<typeof ClaudeSendSchema>;
type Article = NonNullable<ThreadDoc['article']>;

const conflict = (code: string, message: string) =>
  new ConflictException({ code, message });

/** Answers keep running when the browser leaves; a page that comes back picks the run up again. */
@Injectable()
export class ClaudeCliService implements OnModuleDestroy {
  private readonly log = new Logger(ClaudeCliService.name);
  private readonly runs = new Map<string, Run>();
  private readonly saving = new Map<string, Promise<{ articleId: number }>>();

  constructor(
    private readonly runner: ClaudeCliRunner,
    private readonly store: ThreadStore,
    private readonly catalog: CatalogService,
    private readonly sources: ResearchSource,
    private readonly saver: ArticleSaver,
    private readonly tools: ToolServer,
    private readonly skills: SkillStore,
    private readonly knowledge: WriterKnowledge,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.stopAll();
  }

  async status(fresh = false): Promise<ClaudeStatus> {
    const [active, cli] = await Promise.all([
      this.store.isActive(),
      this.runner.status(fresh),
    ]);
    return { active, ...cli };
  }

  async setActive(active: boolean): Promise<ClaudeStatus> {
    await this.store.setActive(active);
    if (!active) await this.stopAll();
    return this.status(true);
  }

  async list(): Promise<ClaudeThreadSummary[]> {
    return (await this.store.list()).map((t) => ({
      ...t,
      running: this.runs.has(t.id),
    }));
  }

  async get(id: string): Promise<ClaudeThread> {
    const doc = await this.require(id);
    return {
      id,
      title: doc.title,
      updatedAt: doc.updatedAt,
      running: this.runs.has(id),
      messages: doc.messages.map(toMessage),
    };
  }

  async delete(id: string): Promise<void> {
    await this.stop(id);
    await this.store.delete(id);
  }

  async stop(id: string): Promise<void> {
    const run = this.runs.get(id);
    run?.abort.abort();
    await run?.finished;
  }

  async send(input: Send, user: string): Promise<{ threadId: string }> {
    await this.requireReady();
    const images = readImages(input.images).map((image) => ({
      ...image,
      _id: randomUUID(),
    }));
    const now = new Date().toISOString();
    let prompt = input.text;
    let text = input.text;
    let article: ThreadDoc['article'] = null;
    let web = input.web;
    const source = input.source && (await this.sources.load(input.source));
    if (input.mode === 'analyze') {
      if (input.source && source) {
        const terms = source.topics.flatMap((t) => [t.keyword, t.name]);
        prompt = analyzeRunPrompt(
          input.source.type,
          source.text(),
          pageList(this.catalog, terms),
          input.text,
          await this.knowledge.note(source.topics[0]?.keyword ?? source.label),
        );
        const what = input.source.type === 'keywords' ? 'từ khóa' : 'đối thủ';
        text = `Phân tích ${what}: ${source.label}${input.text && `\n\n${input.text}`}`;
      } else prompt = analyzePrompt(input.text);
    }
    if (input.mode === 'write' && input.brief) {
      const { brief } = input;
      const [skills, knowledge, topic] = await Promise.all([
        this.skills.list(),
        this.knowledge.about([brief.keyword, ...brief.secondary]),
        this.knowledge.topic(brief.keyword, brief.secondary, {
          pageType: brief.pageType,
          frame: brief.style?.frame,
        }),
      ]);
      // Nothing in the tool describes this product, so Claude reads about it before writing.
      web ||= topic?.listed === false;
      const written = writePrompt(brief, this.catalog, {
        research: source?.text(brief.keyword),
        knowledge,
        guide: writingGuide(skills),
        topic,
      });
      prompt = written.prompt;
      text = `Viết bài: ${input.brief.keyword}`;
      article = {
        keyword: input.brief.keyword,
        facts: written.facts,
        catalogText: written.catalogText,
        knowledge,
        secondary: input.brief.secondary,
        briefFacts: input.brief.facts,
        pageType: input.brief.pageType,
        questions: brief.questions,
        notes: brief.notes,
        intents: brief.intents,
        style: brief.style && { ...brief.style, targetWords: brief.words },
        autoSave: input.save,
        groupId: brief.groupId ?? source?.groupId ?? null,
        intent:
          brief.intents[0] ??
          source?.topics.find((t) => t.keyword === input.brief?.keyword)
            ?.intent ??
          null,
        competitorRunId:
          input.source?.type === 'competitors' ? input.source.id : null,
      };
    }
    // A plain question already says what the pictures are for.
    if (images.length > 0 && input.mode !== 'ask')
      prompt += imagesNote(images.length);
    const message: StoredMessage = {
      id: randomUUID(),
      role: 'user',
      mode: input.mode,
      text,
      createdAt: now,
      ...(images.length > 0 && { images: images.map((i) => i._id) }),
      request: { prompt, model: input.model, web },
    };

    const existing = input.threadId ? await this.require(input.threadId) : null;
    const threadId = existing?._id ?? randomUUID();
    await this.launch(threadId, user, async () => {
      await this.store.addImages(images.map((i) => ({ ...i, threadId })));
      if (existing)
        await this.store.append(threadId, message, article ? { article } : {});
      else
        await this.store.create({
          _id: threadId,
          title: text.replace(/\s+/g, ' ').slice(0, 80),
          sessionId: null,
          article,
          createdAt: now,
          updatedAt: now,
          messages: [message],
        });
    });
    return { threadId };
  }

  async image(id: string): Promise<CliImage> {
    const [image] = await this.store.getImages([id]);
    if (!image)
      throw new NotFoundException({
        code: 'IMAGE_NOT_FOUND',
        message: 'Không tìm thấy ảnh',
      });
    return image;
  }

  listSources(): Promise<ClaudeSourceItem[]> {
    return this.sources.list();
  }

  async topics(source: ClaudeSource): Promise<ClaudeSourceTopic[]> {
    return (await this.sources.load(source)).topics;
  }

  /** Two quick clicks share one save; an article already saved is not saved twice. */
  saveArticle(
    threadId: string,
    messageId: string,
    user: string,
  ): Promise<{ articleId: number }> {
    const running = this.saving.get(messageId);
    if (running) return running;
    const save = this.saveOnce(threadId, messageId, user).finally(() =>
      this.saving.delete(messageId),
    );
    this.saving.set(messageId, save);
    return save;
  }

  private async saveOnce(threadId: string, messageId: string, user: string) {
    const thread = await this.require(threadId);
    const message = thread.messages.find((m) => m.id === messageId);
    const article =
      message?.role === 'assistant' && !message.stopped && !message.error
        ? parseWrittenArticle(message.text)
        : null;
    if (!article || !thread.article)
      throw conflict(
        'NOT_AN_ARTICLE',
        'Câu trả lời này không phải một bài viết hoàn chỉnh',
      );
    if (message?.articleId && (await this.saver.exists(message.articleId)))
      return { articleId: message.articleId };
    const articleId = await this.saver.save(
      article,
      {
        ...thread.article,
        keyword: message?.keyword ?? thread.article.keyword,
      },
      user,
    );
    await this.store.setArticleId(threadId, messageId, articleId);
    return { articleId };
  }

  /** Asks the last question again after an error, a stop or a restart of the API. */
  async retry(threadId: string, user: string): Promise<{ threadId: string }> {
    await this.requireReady();
    const { messages } = await this.require(threadId);
    const last = messages.at(-1);
    if (!messages.some((m) => m.request))
      throw conflict('NOTHING_TO_RETRY', 'Không có câu hỏi nào để gửi lại');
    await this.launch(threadId, user, async () => {
      if (last?.role === 'assistant')
        await this.store.removeMessage(threadId, last.id);
    });
    return { threadId };
  }

  /** Sends the text so far, then what follows. Returns the unsubscribe function. */
  subscribe(threadId: string, listener: Listener): () => void {
    const run = this.runs.get(threadId);
    if (!run) {
      listener({ name: 'done', data: {} });
      return () => undefined;
    }
    listener({
      name: 'snapshot',
      data: {
        text: run.text,
        activity: run.activity,
        steps: run.trail.steps,
        ms: run.trail.ms,
      },
    });
    run.listeners.add(listener);
    return () => run.listeners.delete(listener);
  }

  private async stopAll(): Promise<void> {
    await Promise.all([...this.runs.keys()].map((id) => this.stop(id)));
  }

  private async require(id: string): Promise<ThreadDoc> {
    const doc = await this.store.get(id);
    if (!doc)
      throw new NotFoundException({
        code: 'THREAD_NOT_FOUND',
        message: 'Không tìm thấy cuộc trò chuyện',
      });
    return doc;
  }

  private async requireReady(): Promise<void> {
    const status = await this.status();
    if (!status.active)
      throw conflict('PLUGIN_OFF', 'Trợ lý riêng đang tắt. Hãy bật lại trước.');
    if (status.problem) throw conflict('CLI_NOT_READY', status.problem);
  }

  /** Reserves the thread before the first write, so two quick clicks cannot start two runs. */
  private async launch(
    threadId: string,
    user: string,
    save: () => Promise<void>,
  ): Promise<void> {
    if (this.runs.has(threadId))
      throw conflict('THREAD_BUSY', 'Câu trước đang được trả lời');
    if (this.runs.size >= MAX_RUNS)
      throw conflict(
        'TOO_MANY_RUNS',
        `Đang có ${MAX_RUNS} câu được trả lời. Chờ xong một câu rồi gửi tiếp.`,
      );
    let finish = () => {};
    const run: Run = {
      text: '',
      activity: 'Đang khởi động Claude Code',
      trail: new Trail((step) => {
        this.emit(run, { name: 'step', data: step });
        if (step.kind === 'note') return;
        run.activity = step.running ? step.title : 'Đang xem kết quả';
        this.emit(run, {
          name: 'activity',
          data: { label: run.activity, clear: false },
        });
      }),
      abort: new AbortController(),
      listeners: new Set(),
      finished: new Promise((resolve) => (finish = resolve)),
    };
    this.runs.set(threadId, run);
    const end = () => {
      this.runs.delete(threadId);
      this.emit(run, { name: 'done', data: {} });
      finish();
    };
    try {
      await save();
    } catch (error) {
      end();
      throw error;
    }
    void this.answer(threadId, run, user)
      .catch((error: unknown) => this.log.error('Run failed', error))
      .finally(end);
  }

  private async answer(
    threadId: string,
    run: Run,
    user: string,
  ): Promise<void> {
    const thread = await this.require(threadId);
    const question = thread.messages.findLast((m) => m.request);
    if (!question?.request) return;
    const { request } = question;
    const { trail } = run;
    const webSteps = new Map<string, ReturnType<Trail['begin']>>();
    const asks = new Map<string, ClaudeAsk>();
    const system = systemPrompt(
      await this.skills.list(),
      this.env,
      this.catalog.summary(),
    );
    const tools = this.tools.open({
      user,
      threadId,
      questionId: question.id,
      signal: run.abort.signal,
      begin: (title, detail) => trail.begin(title, detail),
      onAsk: (ask) => asks.set([ask.kind, ask.id, ask.detail].join(' '), ask),
    });

    // Quiet: the answer is for the tool, so the article on the page stays as it is.
    const ask = (
      sessionId: string,
      resume: boolean,
      prompt: string,
      quiet = false,
      images: CliImage[] = [],
    ) =>
      this.runner.run(
        {
          prompt,
          images,
          systemPrompt: system,
          model: request.model,
          web: request.web,
          sessionId,
          resume,
          signal: run.abort.signal,
          tools,
        },
        (event) => {
          if (quiet) return;
          if (event.type === 'delta') {
            run.text += event.text;
            run.activity = null;
            this.emit(run, { name: 'delta', data: { text: event.text } });
            return;
          }
          if (event.type === 'step') {
            webSteps.set(
              event.id,
              trail.begin(event.title, event.detail, event.id),
            );
            return;
          }
          if (event.type === 'step_end') {
            webSteps.get(event.id)?.({ ok: event.ok });
            return;
          }
          if (event.clear) {
            trail.note(run.text);
            run.text = '';
          }
          run.activity = event.label;
          this.emit(run, {
            name: 'activity',
            data: { label: event.label, clear: event.clear },
          });
        },
      );

    const earlier = thread.messages.slice(0, thread.messages.indexOf(question));
    let sessionId = thread.sessionId ?? randomUUID();
    let outcome: Awaited<ReturnType<typeof ask>> = null;
    let written: { text: string; findings: FindingDto[] } | null = null;
    try {
      if (thread.sessionId)
        outcome = await ask(
          sessionId,
          true,
          request.prompt,
          false,
          await this.store.getImages(question.images ?? []),
        );
      // The CLI keeps sessions on its own disk: after a move or a new login the history is sent as text.
      const lost =
        outcome?.type === 'error' &&
        (outcome.code === 'session_missing' || outcome.code === 'other') &&
        run.text === '' &&
        trail.steps.length === 0;
      if (!thread.sessionId || lost) {
        sessionId = randomUUID();
        outcome = await ask(
          sessionId,
          false,
          withHistory(earlier, request.prompt),
          false,
          await this.store.getImages(
            [...earlier, question]
              .flatMap((m) => m.images ?? [])
              .slice(-HISTORY_IMAGES),
          ),
        );
      }
      if (
        question.mode === 'write' &&
        thread.article &&
        outcome?.type === 'result'
      )
        written = await this.improve(
          outcome.text || run.text,
          thread.article,
          run,
          (prompt) => ask(sessionId, true, prompt, true),
        );
      if (written && thread.article && !run.abort.signal.aborted)
        written = await this.checkFacts(
          written,
          thread.article,
          run,
          (prompt) => ask(sessionId, true, prompt, true),
        );
    } finally {
      tools.close();
    }

    const failed = outcome?.type === 'error' ? outcome.message : undefined;
    const text =
      written?.text ??
      (outcome?.type === 'result' ? outcome.text || run.text : run.text);
    const article = failed || !outcome ? null : thread.article;
    const findings =
      written?.findings ?? (article ? await check(text, article) : undefined);
    const answerId = randomUUID();
    await this.store.append(
      threadId,
      {
        id: answerId,
        role: 'assistant',
        mode: question.mode,
        text,
        createdAt: new Date().toISOString(),
        ...(outcome ? {} : { stopped: true }),
        ...(failed ? { error: failed } : {}),
        ...(findings ? { findings, keyword: article?.keyword } : {}),
        ...(trail.steps.length > 0 ? { steps: trail.result() } : {}),
        ms: trail.ms,
        ...(asks.size > 0 ? { asks: [...asks.values()] } : {}),
      },
      failed ? {} : { sessionId },
    );
    // Not saved: the answer stays here with its button "Lưu vào Bài viết".
    if (written && article?.autoSave && !run.abort.signal.aborted)
      await this.saveArticle(threadId, answerId, user).catch((error: Error) =>
        this.log.warn(`Article not saved: ${error.message}`),
      );
  }

  /** Fixes by the code rules; a second round only while keyword, links or pictures are missing. Each new text is kept only when it really is better. */
  private async improve(
    text: string,
    article: Article,
    run: Run,
    ask: (prompt: string) => Promise<{ type: string; text?: string } | null>,
  ): Promise<{ text: string; findings: FindingDto[] } | null> {
    const findings = await check(text, article);
    if (!findings) return null;
    let best = { text, findings };
    for (let round = 0; round < 2; round++) {
      const wrong = fixable(best.findings);
      const missing = missingPictures(best.text);
      const thin =
        missing.length > 0 || wrong.some((f) => MUST_FILL.has(f.ruleId));
      const enough = round === 0 ? wrong.length === 0 && !thin : !thin;
      if (enough || run.abort.signal.aborted) break;
      const count = wrong.length + missing.length;
      // The article stays on the page while it is written again.
      const end = run.trail.begin(
        'Tự sửa theo bộ quy tắc',
        `${count} điểm cần sửa`,
      );
      const outcome = await ask(revisePrompt(wrong, missing));
      const next = outcome?.type === 'result' ? (outcome.text ?? '') : '';
      const nextFindings = next ? await check(next, article) : undefined;
      const better =
        nextFindings !== undefined &&
        weight(nextFindings) + missingPictures(next).length <
          weight(best.findings) + missing.length &&
        words(next) > words(best.text) * 0.85;
      end({
        ok: true,
        detail: better
          ? `còn ${nextFindings.length} trên ${best.findings.length} điểm`
          : 'bản sửa không tốt hơn nên giữ bản trước',
      });
      if (!better) break;
      best = { text: next, findings: nextFindings };
    }
    return best;
  }

  /** Reads the finished article against the product data; only the places that are wrong change. */
  private async checkFacts(
    written: { text: string; findings: FindingDto[] },
    article: Article,
    run: Run,
    ask: (prompt: string) => Promise<{ type: string; text?: string } | null>,
  ): Promise<{ text: string; findings: FindingDto[] }> {
    const end = run.trail.begin('Đối chiếu với dữ liệu sản phẩm');
    const source = [article.catalogText, article.knowledge, article.facts].join(
      '\n',
    );
    const outcome = await ask(
      factCheckPrompt(unsupported(written.text, source)),
    );
    const fixed = applyFixes(written.text, outcome?.text ?? '', source);
    const findings = fixed.count ? await check(fixed.text, article) : undefined;
    const blocking = (list: FindingDto[]) =>
      list.filter((f) => f.level !== 'W').length;
    const kept =
      findings !== undefined &&
      blocking(findings) <= blocking(written.findings);
    end({
      ok: outcome?.type === 'result',
      detail:
        outcome?.type !== 'result'
          ? 'không đối chiếu được, giữ bản trước'
          : kept
            ? `đã sửa ${fixed.count} chỗ`
            : 'không có chỗ cần sửa',
    });
    return kept ? { text: fixed.text, findings } : written;
  }

  private emit(run: Run, event: ClaudeStreamEvent): void {
    for (const listener of run.listeners) listener(event);
  }
}

const check = (text: string, article: Article) =>
  checkArticle(text, article.keyword, article.facts, article.catalogText);

/** Keyword density and internal links: an article without them is not finished. */
const MUST_FILL = new Set(['WR-65', 'WR-69']);
const MIN_PICTURES = 3;

function missingPictures(text: string): string[] {
  const count = parseWrittenArticle(text)?.images.filter((i) => i.alt).length;
  return count !== undefined && count < MIN_PICTURES
    ? [`bài mới có ${count} ảnh, cần ít nhất ${MIN_PICTURES} ảnh có alt`]
    : [];
}

/** One finding that blocks approval counts more than any number of hints. */
const weight = (findings: FindingDto[]) =>
  findings.reduce((sum, f) => sum + (f.level === 'W' ? 1 : 100), 0);
const words = (text: string) => text.split(/\s+/).length;

/** The prompt behind a question stays on the server. */
function toMessage(stored: StoredMessage): ClaudeMessage {
  const message = { ...stored };
  delete message.request;
  return message;
}

function withHistory(earlier: StoredMessage[], prompt: string): string {
  if (earlier.length === 0) return prompt;
  const history = earlier
    .filter((m) => m.text)
    .map((m) => {
      const pictures = m.images ? ` [kèm ${m.images.length} ảnh]` : '';
      return `${m.role === 'user' ? 'Người dùng' : 'Trợ lý'}${pictures}: ${m.text}`;
    })
    .join('\n\n')
    .slice(-HISTORY_CHARS);
  return `<cuoc_tro_chuyen_truoc>\n${history}\n</cuoc_tro_chuyen_truoc>\n\n${prompt}`;
}
