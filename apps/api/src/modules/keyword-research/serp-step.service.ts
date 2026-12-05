// Budget gate and lookups: nothing here runs before the user approves a number.
import { BadRequestException, Injectable } from '@nestjs/common';
import { effective, type Quote } from '@seo/shared';
import { allocate } from '../../core/search/budget';
import { SearchError } from '../../core/search/geekflare.client';
import { SerpService } from '../../core/search/serp.service';
import { type KeywordRow, ResearchRepo } from './research.repo';

const CREDITS_PER_LOOKUP = 2;
const MIN_RESULTS = 5;
const usable = (count: number) => (count >= MIN_RESULTS ? 'done' : 'failed');
/** Requests in flight; the client still starts at most one per second. */
const PARALLEL = 4;

@Injectable()
export class SerpStepService {
  constructor(
    private readonly repo: ResearchRepo,
    private readonly serp: SerpService,
  ) {}

  private waiting(runId: number): KeywordRow[] {
    return this.repo
      .keywords(runId)
      .filter((k) => effective(k.status) === 'keep' && k.serpState !== 'done');
  }

  /**
   * What must be checked on Google: the head of each group, doubtful words and words
   * outside any group. Once those are done, asking again checks the remaining guesses.
   */
  private wanted(runId: number): KeywordRow[] {
    const waiting = this.waiting(runId);
    const kept = this.repo
      .keywords(runId)
      .filter((k) => effective(k.status) === 'keep');
    const heads = new Set<number>();
    const clusters = new Set<number>();
    for (const c of this.repo.clusters(runId)) {
      const members = kept.filter((k) => effective(k.clusterId) === c.id);
      if (members.length === 0) continue;
      clusters.add(c.id);
      const head =
        members.find((m) => m.id === effective(c.headKeywordId)) ?? members[0];
      heads.add(head.id);
    }
    const targets = waiting.filter(
      (k) =>
        heads.has(k.id) ||
        k.doubtful ||
        !clusters.has(effective(k.clusterId) ?? -1),
    );
    return targets.length > 0 ? targets : waiting;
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
    const need = wanted.length - cached;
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
    const startedAt = Date.now();
    // A queued job arrives already approved.
    if (this.mustRun(runId).status !== 'searching')
      this.approve(runId, lookups);
    this.repo.resetProgress(runId);
    let left = lookups;
    const wanted = this.wanted(runId);
    // Anything already cached is checked for free, group member or not.
    for (const k of this.waiting(runId))
      if (this.serp.isFresh(k.text))
        this.repo.updateKeyword(k.id, {
          serpState: usable(this.serp.peek(k.text)?.length ?? 0),
        });

    const rest = wanted.filter((k) => !this.serp.isFresh(k.text));
    // Seeds first, then group heads before doubtful words, then volume.
    const ordered = [...rest].sort(
      (a, b) =>
        Number(b.source === 'seed') - Number(a.source === 'seed') ||
        Number(a.doubtful) - Number(b.doubtful) ||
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
    let done = 0;
    const report = () =>
      this.repo.progress(
        runId,
        picked.length ? (70 * done) / picked.length : 70,
        `Tra Google ${done}/${picked.length}`,
      );
    report();
    const queue = [...picked];
    const worker = async () => {
      for (;;) {
        if (broke || left <= 0) return;
        const k = queue.shift();
        if (!k) return;
        // Reserved before the call, so parallel workers never spend past the approval.
        left--;
        await lookup(k);
        done++;
        report();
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
    this.repo.note(
      runId,
      `Thời gian: tra Google ${Math.floor((Date.now() - startedAt) / 1000)} giây`,
    );
    this.repo.setStatus(runId, 'clustering');
  }
}
