// Fills search volume from an API. A keyword is paid for once per 30 days.
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { effective, type VolumeFetch } from '@seo/shared';
import type { VolumeSource, VolumeStore } from '../../core/search/volume';
import { ResearchRepo } from './research.repo';

const FRESH_MS = 30 * 24 * 60 * 60 * 1000;
const BATCH = 1000;

const key = (text: string) =>
  text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

/** Google Ads refuses a whole request over one long keyword or odd symbol. */
const accepted = (text: string) =>
  text.length <= 80 &&
  text.split(' ').length <= 10 &&
  !/[,!@%^()={};~`<>?\\|*]/.test(text);

@Injectable()
export class VolumeService {
  constructor(
    private readonly repo: ResearchRepo,
    private readonly source: VolumeSource,
    private readonly store: VolumeStore,
  ) {}

  async fetch(runId: number): Promise<VolumeFetch> {
    if (!this.repo.run(runId))
      throw new NotFoundException(`Không có lượt chạy ${runId}`);
    const missing = this.repo
      .keywords(runId)
      .filter((k) => effective(k.status) !== 'drop' && k.volume === null);
    let matched = 0;
    const fill = (id: number, volume: number | null) => {
      if (volume === null) return;
      this.repo.updateKeyword(id, { volume });
      matched++;
    };

    const unknown: { id: number; word: string }[] = [];
    let skipped = 0;
    for (const k of missing) {
      const word = key(k.text);
      const saved = this.store.read(word);
      if (saved && Date.now() - Date.parse(saved.fetchedAt) < FRESH_MS)
        fill(k.id, saved.volume);
      else if (accepted(word)) unknown.push({ id: k.id, word });
      else skipped++;
    }

    const words = [...new Set(unknown.map((u) => u.word))].slice(0, BATCH);
    if (words.length === 0) return { matched, asked: 0, skipped, cost: 0 };
    let answer: Awaited<ReturnType<VolumeSource['volumes']>>;
    try {
      answer = await this.source.volumes(words);
    } catch (error) {
      throw new BadRequestException({
        code: 'VOLUME_FAILED',
        message: (error as Error).message,
      });
    }
    const fetchedAt = new Date().toISOString();
    for (const word of words)
      this.store.write(word, {
        volume: answer.volumes.get(word) ?? null,
        fetchedAt,
      });
    for (const u of unknown) fill(u.id, answer.volumes.get(u.word) ?? null);
    return { matched, asked: words.length, skipped, cost: answer.cost };
  }
}
