import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  parseWrittenArticle,
  type ClaudeMessage,
  type ClaudeSendSchema,
  type ClaudeSource,
  type ClaudeSourceItem,
  type ClaudeSourceTopic,
  type ClaudeStatus,
  type ClaudeStep,
  type ClaudeStreamEvent,
  type ClaudeThread,
  type ClaudeThreadSummary,
} from '@seo/shared';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { CatalogService } from '../../core/catalog/catalog.service';
import { ArticleSaver } from './article-saver';
import { checkArticle } from './check-article';
import { ClaudeCliRunner } from './claude-cli.runner';
import {
  analyzePrompt,
  analyzeRunPrompt,
  pageList,
  systemPrompt,
  writePrompt,
} from './prompts';
import { ResearchSource } from './research-source';
import { SkillStore } from './skill.store';
import {
  ThreadStore,
  type StoredMessage,
  type ThreadDoc,
} from './thread.store';
import { ToolServer } from './tools/tool-server';

/** Each run is a program of a few hundred MB, and there is one user. */
const MAX_RUNS = 2;
const HISTORY_CHARS = 100_000;

type Listener = (event: ClaudeStreamEvent) => void;
type Run = {
  text: string;
  activity: string | null;
  abort: AbortController;
  listeners: Set<Listener>;
  finished: Promise<void>;
};
type Send = z.output<typeof ClaudeSendSchema>;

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
    const now = new Date().toISOString();
    let prompt = input.text;
    let text = input.text;
    let article: ThreadDoc['article'] = null;
    const source = input.source && (await this.sources.load(input.source));
    if (input.mode === 'analyze') {
      if (input.source && source) {
        const terms = source.topics.flatMap((t) => [t.keyword, t.name]);
        prompt = analyzeRunPrompt(
          input.source.type,
          source.text(),
          pageList(this.catalog, terms),
          input.text,
        );
        const what = input.source.type === 'keywords' ? 'từ khóa' : 'đối thủ';
        text = `Phân tích ${what}: ${source.label}${input.text && `\n\n${input.text}`}`;
      } else prompt = analyzePrompt(input.text);
    }
    if (input.mode === 'write' && input.brief) {
      const written = writePrompt(
        input.brief,
        this.catalog,
        source?.text(input.brief.keyword),
      );
      prompt = written.prompt;
      text = `Viết bài: ${input.brief.keyword}`;
      article = {
        keyword: input.brief.keyword,
        facts: written.facts,
        catalogText: written.catalogText,
        secondary: input.brief.secondary,
        briefFacts: input.brief.facts,
        pageType: input.brief.pageType,
        groupId: source?.groupId ?? null,
        intent:
          source?.topics.find((t) => t.keyword === input.brief?.keyword)
            ?.intent ?? null,
        competitorRunId:
          input.source?.type === 'competitors' ? input.source.id : null,
      };
    }
    const message: StoredMessage = {
      id: randomUUID(),
      role: 'user',
      mode: input.mode,
      text,
      createdAt: now,
      request: { prompt, model: input.model, web: input.web },
    };

    const existing = input.threadId ? await this.require(input.threadId) : null;
    const threadId = existing?._id ?? randomUUID();
    await this.launch(threadId, user, async () => {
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
      data: { text: run.text, activity: run.activity },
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
    const steps: ClaudeStep[] = [];
    const system = systemPrompt(await this.skills.list());
    const tools = this.tools.open({
      user,
      threadId,
      questionId: question.id,
      signal: run.abort.signal,
      onStart: (title) => {
        run.activity = title;
        this.emit(run, {
          name: 'activity',
          data: { label: title, clear: false },
        });
      },
      onStep: (step) => steps.push(step),
    });

    const ask = (sessionId: string, resume: boolean, prompt: string) =>
      this.runner.run(
        {
          prompt,
          systemPrompt: system,
          model: request.model,
          web: request.web,
          sessionId,
          resume,
          signal: run.abort.signal,
          tools,
        },
        (event) => {
          if (event.type === 'delta') {
            run.text += event.text;
            run.activity = null;
            this.emit(run, { name: 'delta', data: { text: event.text } });
            return;
          }
          if (event.clear) run.text = '';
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
    try {
      if (thread.sessionId)
        outcome = await ask(sessionId, true, request.prompt);
      // The CLI keeps sessions on its own disk: after a move or a new login the history is sent as text.
      const lost =
        outcome?.type === 'error' &&
        (outcome.code === 'session_missing' || outcome.code === 'other') &&
        run.text === '' &&
        steps.length === 0;
      if (!thread.sessionId || lost) {
        sessionId = randomUUID();
        outcome = await ask(
          sessionId,
          false,
          withHistory(earlier, request.prompt),
        );
      }
    } finally {
      tools.close();
    }

    const failed = outcome?.type === 'error' ? outcome.message : undefined;
    const text =
      outcome?.type === 'result' ? outcome.text || run.text : run.text;
    const article = failed || !outcome ? null : thread.article;
    const findings = article
      ? await checkArticle(
          text,
          article.keyword,
          article.facts,
          article.catalogText,
        )
      : undefined;
    await this.store.append(
      threadId,
      {
        id: randomUUID(),
        role: 'assistant',
        mode: question.mode,
        text,
        createdAt: new Date().toISOString(),
        ...(outcome ? {} : { stopped: true }),
        ...(failed ? { error: failed } : {}),
        ...(findings ? { findings, keyword: article?.keyword } : {}),
        ...(steps.length > 0 ? { steps } : {}),
      },
      failed ? {} : { sessionId },
    );
  }

  private emit(run: Run, event: ClaudeStreamEvent): void {
    for (const listener of run.listeners) listener(event);
  }
}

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
    .map((m) => `${m.role === 'user' ? 'Người dùng' : 'Trợ lý'}: ${m.text}`)
    .join('\n\n')
    .slice(-HISTORY_CHARS);
  return `<cuoc_tro_chuyen_truoc>\n${history}\n</cuoc_tro_chuyen_truoc>\n\n${prompt}`;
}
