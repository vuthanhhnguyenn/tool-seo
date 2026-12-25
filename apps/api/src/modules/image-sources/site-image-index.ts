import { Inject, Injectable } from '@nestjs/common';
import type { SaveSiteImages, SiteImage, SiteImageStatus } from '@seo/shared';
import type { Db } from 'mongodb';
import { ENV, type Env } from '../../core/config/env';
import { MONGO } from '../../core/db/mongo.module';

const SITE_IMAGES = 'site_images';
export type SiteImageDoc = { _id: string; label: string; syncedAt: string };

export const wordsOf = (value: string) =>
  value
    .normalize('NFC')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

type Entry = { url: string; label: string; words: Set<string>; text: string };

/**
 * The website's own picture list, kept in the tool. The person's browser reads the public list and
 * sends it here, so finding a picture does not depend on the website answering this server.
 */
@Injectable()
export class SiteImageIndex {
  private entries: Promise<Entry[]> | null = null;

  constructor(
    @Inject(MONGO) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
  ) {}

  private get collection() {
    return this.db.collection<SiteImageDoc>(SITE_IMAGES);
  }

  async status(): Promise<SiteImageStatus> {
    const [count, latest] = await Promise.all([
      this.collection.countDocuments(),
      this.collection.find().sort({ syncedAt: -1 }).limit(1).next(),
    ]);
    return {
      siteUrl: this.env.SITE_URL,
      count,
      syncedAt: latest?.syncedAt ?? null,
    };
  }

  /** One part of a reading. Only the last part drops pictures the website no longer lists. */
  async save({ startedAt, last, images }: SaveSiteImages): Promise<void> {
    if (images.length)
      await this.collection.bulkWrite(
        images.map(({ url, label }) => ({
          updateOne: {
            filter: { _id: url },
            update: { $set: { label, syncedAt: startedAt } },
            upsert: true,
          },
        })),
        { ordered: false },
      );
    if (last)
      await this.collection.deleteMany({ syncedAt: { $lt: startedAt } });
    this.entries = null;
  }

  async has(url: string): Promise<boolean> {
    return (await this.collection.countDocuments({ _id: url })) > 0;
  }

  /** Null before the first reading. Rare words count more: "nam châm" says more than "hộp". */
  async search(q: string, limit: number): Promise<SiteImage[] | null> {
    const entries = await this.load();
    if (entries.length === 0) return null;
    const asked = [...new Set(wordsOf(q))];
    const phrase = asked.join(' ');
    const weight = new Map(
      asked.map((word) => {
        const having = entries.filter((e) => e.words.has(word)).length;
        return [word, Math.log(1 + entries.length / (1 + having))];
      }),
    );
    const total = [...weight.values()].reduce((sum, w) => sum + w, 0);
    const seen = new Set<string>();
    return entries
      .map((entry) => ({
        entry,
        points:
          asked.reduce(
            (sum, word) =>
              sum + (entry.words.has(word) ? weight.get(word)! : 0),
            0,
          ) + (entry.text.includes(phrase) ? total / 2 : 0),
      }))
      .filter(({ points }) => points >= total / 3)
      .sort(
        (a, b) =>
          b.points - a.points || a.entry.words.size - b.entry.words.size,
      )
      .filter(
        ({ entry }) => !seen.has(entry.text) && Boolean(seen.add(entry.text)),
      )
      .slice(0, limit)
      .map(({ entry: { url, label } }) => ({
        url,
        previewUrl: url,
        name: '',
        alt: label,
        width: null,
        height: null,
        product: null,
        pageUrl: null,
      }));
  }

  private load(): Promise<Entry[]> {
    this.entries ??= this.collection
      .find()
      .toArray()
      .then((docs) =>
        docs.map(({ _id, label }) => {
          const words = wordsOf(label);
          return {
            url: _id,
            label,
            words: new Set(words),
            text: words.join(' '),
          };
        }),
      )
      .catch((error: Error) => {
        this.entries = null;
        throw error;
      });
    return this.entries;
  }
}
