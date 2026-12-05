// Budget gate and lookups: nothing here runs before the user approves a number.
import { BadRequestException, Injectable } from '@nestjs/common';
import { effective, type Quote } from '@seo/shared';
import { allocate } from '../../core/search/budget';
import { SearchError } from '../../core/search/geekflare.client';
import { SerpService } from '../../core/search/serp.service';
import { normKey } from './keyword';
import { aiValue, type KeywordRow, ResearchRepo } from './research.repo';

const CREDITS_PER_LOOKUP = 2;
const MIN_RESULTS = 5;
const ASKED = 'Đã thử hỏi câu liên quan cho từ gốc';
const usable = (count: number) => (count >= MIN_RESULTS ? 'done' : 'failed');
/** Requests in flight; the client still starts at most one per second. */
const PARALLEL = 4;

@Injectable()
export class SerpStepService {
  constructor(
    private readonly repo: ResearchRepo,
    private readonly serp: SerpService,
  ) {}

  private wanted(runId: number): KeywordRow[] {
    return this.repo
      .keywords(runId)
      .filter((k) => effective(k.status) === 'keep' && k.serpState !== 'done');
  }

  private mustRun(runId: number) {
    const run = this.repo.run(runId);
    if (!run) throw new BadRequestException(`Không có lượt chạy ${runId}`);
    return run;
  }

  quote(runId: number): Quote {
    const run = this.mustRun(runId);
    const wanted = this.wanted(runId);
    const cached = wanted.filter((k) => this.serp.isFresh(k.text)).length;
    const hasAds = this.repo.keywords(runId).some((k) => k.source === 'ads');
    const seedTries =
      run.notes.includes(ASKED) || hasAds ? 0 : run.seeds.length;
    const need = wanted.length - cached + seedTries;
    return {
      need,
      cached,
      cap: run.budget,
      credits: Math.min(need, run.budget) * CREDITS_PER_LOOKUP,
      waiting: Math.max(0, need - run.budget),
      creditsLeft: this.serp.creditsLeft,
    };
  }

  /** Throws 400 when a search must not start. */
  check(runId: number, lookups: number): void {
    const run = this.mustRun(runId);
    if (run.status !== 'awaiting_budget')
      throw new BadRequestException('Lượt chạy chưa ở bước chờ duyệt hạn mức');
    if (!Number.isInteger(lookups) || lookups < 0 || lookups > run.budget)
      throw new BadRequestException(`Số lượt tra phải từ 0 đến ${run.budget}`);
  }

  /** Takes the user's approval: the run leaves the gate at once, so it cannot be spent twice. */
  approve(runId: number, lookups: number): void {
    this.check(runId, lookups);
    this.repo.setStatus(runId, 'searching');
  }

  /** Back to the gate for keywords that are still waiting. */
  reopen(runId: number): void {
    const { status } = this.mustRun(runId);
    if (!['done', 'failed', 'awaiting_budget'].includes(status))
      throw new BadRequestException('Lượt chạy đang bận');
    this.repo.setStatus(runId, 'awaiting_budget');
  }

  /** True when a job picked up again after a restart only has clustering left. */
  alreadySearched(runId: number): boolean {
    return this.mustRun(runId).status === 'clustering';
  }

  async search(runId: number, lookups: number): Promise<void> {
    // A queued job arrives already approved.
    if (this.mustRun(runId).status !== 'searching')
      this.approve(runId, lookups);
    let left = await this.askSeeds(runId, lookups);

    const wanted = this.wanted(runId);
    const fresh = wanted.filter((k) => this.serp.isFresh(k.text));
    for (const k of fresh)
      this.repo.updateKeyword(k.id, {
        serpState: usable(this.serp.peek(k.text)?.length ?? 0),
      });

    const rest = wanted.filter((k) => !fresh.includes(k));
    // Seeds first, then volume, then how sure the filter was.
    const ordered = [...rest].sort(
      (a, b) =>
        Number(b.source === 'seed') - Number(a.source === 'seed') ||
        (b.volume ?? -1) - (a.volume ?? -1) ||
        (b.confidence ?? 0) - (a.confidence ?? 0) ||
        a.id - b.id,
    );
    const picked = allocate(
      ordered.map((k, rank) => ({ k, rank, groupId: effective(k.groupId) })),
      left,
    ).map((x) => x.k);
    for (const k of rest)
      this.repo.updateKeyword(k.id, { serpState: 'pending' });

    let broke = false;
    const queue = [...picked];
    const worker = async () => {
      for (;;) {
        if (broke || left <= 0) return;
        const k = queue.shift();
        if (!k) return;
        // Reserved before the call, so parallel workers never spend past the approval.
        left--;
        await lookup(k);
      }
    };
    const lookup = async (k: KeywordRow) => {
      try {
        const r = await this.serp.get(k.text);
        this.repo.updateKeyword(k.id, {
          serpState: usable(r.results.length),
        });
      } catch (error) {
        if (error instanceof SearchError && error.code !== 'FAILED') {
          broke = true;
          this.repo.note(
            runId,
            error.code === 'NO_CREDIT'
              ? 'Dừng tra: đã hết điểm tìm kiếm'
              : `Dừng tra: ${error.message}`,
          );
        } else {
          this.repo.updateKeyword(k.id, { serpState: 'failed' });
          this.repo.note(runId, `Tra lỗi: "${k.text}"`);
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    this.repo.setStatus(runId, 'clustering');
  }

  /** One try per seed for "people also ask"; the results wait for the user's review. */
  private async askSeeds(runId: number, lookups: number): Promise<number> {
    const run = this.mustRun(runId);
    // Google Ads ideas already cover what people search; this slow lookup mostly fails anyway.
    const hasAds = this.repo.keywords(runId).some((k) => k.source === 'ads');
    if (run.notes.includes(ASKED) || lookups === 0 || hasAds) return lookups;
    let left = lookups;
    for (const seed of run.seeds) {
      if (left <= 0) break;
      left--;
      try {
        const r = await this.serp.related(seed);
        const have = new Set(
          this.repo.keywords(runId).map((k) => normKey(k.text)),
        );
        const found = [
          ...r.questions.map((text) => ({ text, source: 'paa' as const })),
          ...r.related.map((text) => ({ text, source: 'related' as const })),
        ].filter((k) => {
          const key = normKey(k.text);
          if (have.has(key)) return false;
          have.add(key);
          return true;
        });
        this.repo.addKeywords(runId, found, 'review');
        for (const k of this.repo.keywords(runId))
          if (found.some((f) => f.text === k.text))
            this.repo.updateKeyword(k.id, {
              groupId: aiValue<number | null>(run.groupId),
            });
      } catch {
        this.repo.note(runId, `Không lấy được câu hỏi liên quan cho "${seed}"`);
      }
    }
    this.repo.note(runId, ASKED);
    return left;
  }
}
