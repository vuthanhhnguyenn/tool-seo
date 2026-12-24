import { Inject, Injectable } from '@nestjs/common';
import type {
  ClaudeArticleBrief,
  ClaudeMessage,
  ClaudeModel,
  ClaudeThreadSummary,
  Intent,
  WritingStyle,
} from '@seo/shared';
import type { Collection, Db } from 'mongodb';
import { CORE, type SettingDoc } from '../../core/db/collections';
import type { CliImage } from './cli-image';
import { MONGO } from '../../core/db/mongo.module';

const THREADS = 'claude_cli_threads';
/** Apart from the threads: one document holds at most 16 MB. */
const IMAGES = 'claude_cli_images';
const SETTING_ID = 'claude-cli';

/** The user's side keeps what was really sent, so a failed answer can be asked again. */
export type StoredMessage = ClaudeMessage & {
  request?: { prompt: string; model: ClaudeModel; web: boolean };
};

export type StoredImage = CliImage & { _id: string; threadId: string };

export type ThreadDoc = {
  _id: string;
  title: string;
  /** Session of the CLI on this machine; null until one answer came back. */
  sessionId: string | null;
  /** Set once an article was asked for: later versions are checked against it too. */
  article: {
    keyword: string;
    facts: string;
    catalogText: string;
    knowledge?: string;
    /** For saving to "Bài viết"; absent in threads older than that button. */
    secondary?: string[];
    briefFacts?: string;
    pageType?: ClaudeArticleBrief['pageType'];
    groupId?: number | null;
    intent?: Intent | null;
    competitorRunId?: number | null;
    intents?: Intent[];
    questions?: string[];
    notes?: string;
    style?: WritingStyle;
    /** Save each finished article right away. */
    autoSave?: boolean;
  } | null;
  createdAt: string;
  updatedAt: string;
  messages: StoredMessage[];
};

@Injectable()
export class ThreadStore {
  constructor(@Inject(MONGO) private readonly db: Db) {}

  private get threads(): Collection<ThreadDoc> {
    return this.db.collection<ThreadDoc>(THREADS);
  }

  private get images(): Collection<StoredImage> {
    return this.db.collection<StoredImage>(IMAGES);
  }

  async addImages(images: StoredImage[]): Promise<void> {
    if (images.length > 0) await this.images.insertMany(images);
  }

  /** In the order of the ids. */
  async getImages(ids: string[]): Promise<StoredImage[]> {
    if (ids.length === 0) return [];
    const found = await this.images.find({ _id: { $in: ids } }).toArray();
    return ids.flatMap((id) => found.find((image) => image._id === id) ?? []);
  }

  async isActive(): Promise<boolean> {
    const doc = await this.db
      .collection<SettingDoc>(CORE.settings)
      .findOne({ _id: SETTING_ID });
    return (doc?.value as { active?: unknown } | undefined)?.active === true;
  }

  async setActive(active: boolean): Promise<void> {
    await this.db
      .collection<SettingDoc>(CORE.settings)
      .updateOne(
        { _id: SETTING_ID },
        { $set: { value: { active } } },
        { upsert: true },
      );
  }

  async list(): Promise<Omit<ClaudeThreadSummary, 'running'>[]> {
    const docs = await this.threads
      .find({}, { projection: { title: 1, updatedAt: 1 } })
      .sort({ updatedAt: -1 })
      .limit(100)
      .toArray();
    return docs.map((d) => ({
      id: d._id,
      title: d.title,
      updatedAt: d.updatedAt,
    }));
  }

  get(id: string): Promise<ThreadDoc | null> {
    return this.threads.findOne({ _id: id });
  }

  async create(doc: ThreadDoc): Promise<void> {
    await this.threads.insertOne(doc);
  }

  /** Does nothing when the thread was deleted meanwhile. */
  async append(
    id: string,
    message: StoredMessage,
    set: Partial<Pick<ThreadDoc, 'sessionId' | 'article'>> = {},
  ): Promise<void> {
    await this.threads.updateOne(
      { _id: id },
      {
        $push: { messages: message },
        $set: { ...set, updatedAt: message.createdAt },
      },
    );
  }

  async removeMessage(id: string, messageId: string): Promise<void> {
    await this.threads.updateOne(
      { _id: id },
      { $pull: { messages: { id: messageId } } },
    );
  }

  async setArticleId(
    id: string,
    messageId: string,
    articleId: number,
  ): Promise<void> {
    await this.threads.updateOne(
      { _id: id, 'messages.id': messageId },
      { $set: { 'messages.$.articleId': articleId } },
    );
  }

  async delete(id: string): Promise<void> {
    await this.threads.deleteOne({ _id: id });
    await this.images.deleteMany({ threadId: id });
  }
}
