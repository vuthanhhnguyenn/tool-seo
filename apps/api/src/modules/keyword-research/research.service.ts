// User edits on AI results, and what a rerun would throw away.
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type ClusterEdit,
  type ClusterHandoff,
  type Editable,
  effective,
  type KeywordEdit,
  type KeywordEdits,
} from '@seo/shared';
import { mapLimit } from '../../core/search/pool';
import { normKey } from './keyword';
import { parsePlannerCsv } from './planner-csv';
import { aiValue, BUSY_RUN, NOT_JUDGED, ResearchRepo } from './research.repo';

export type Step = 'filter' | 'cluster';

function apply<T>(
  field: Editable<T>,
  value: T | undefined,
  reset: boolean,
  user: string,
): Editable<T> {
  if (reset) return { ...field, edited: null, editedBy: null, editedAt: null };
  if (value === undefined) return field;
  return {
    ...field,
    edited: value,
    editedBy: user,
    editedAt: new Date().toISOString(),
  };
}

const touched = (...fields: Editable<unknown>[]) =>
  fields.some((f) => f.editedAt !== null);

@Injectable()
export class ResearchService {
  constructor(private readonly repo: ResearchRepo) {}

  async finishedRuns(limit: number) {
    return (await this.repo.runsPage(limit, 0, 'done', undefined, [])).items;
  }

  async detail(runId: number) {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt chạy ${runId}`);
    return {
      run,
      keywords: await this.repo.keywords(runId),
      clusters: await this.repo.clusters(runId),
    };
  }

  /** What competitor research is given for one cluster. */
  async handoff(clusterId: number): Promise<ClusterHandoff> {
    const c = await this.repo.cluster(clusterId);
    if (!c) throw new NotFoundException(`Không có cụm ${clusterId}`);
    const head = effective(c.headKeywordId);
    const members = (await this.repo.keywords(c.runId)).filter(
      (k) => effective(k.clusterId) === clusterId,
    );
    return {
      clusterId,
      name: effective(c.name),
      intent: effective(c.intent),
      focusKeyword: (await this.repo.keyword(head))?.text ?? effective(c.name),
      secondaryKeywords: members
        .filter((k) => k.id !== head)
        .map((k) => k.text),
    };
  }

  async editKeyword(id: number, edit: KeywordEdit, user: string) {
    const k = await this.repo.keyword(id);
    if (!k) throw new NotFoundException(`Không có từ khóa ${id}`);
    const reset = edit.reset ?? false;
    const from = effective(k.clusterId);
    const next = {
      status: apply(k.status, edit.status, reset, user),
      groupId: apply(k.groupId, edit.groupId, reset, user),
      clusterId: apply(k.clusterId, edit.clusterId, reset, user),
      location: apply(k.location, edit.location, reset, user),
    };
    await this.repo.updateKeyword(id, next);
    const moved = effective(next.clusterId);
    if (from !== null && from !== moved) await this.replaceHead(from, id, user);
    return { ...k, ...next };
  }

  /** A selection kept or dropped at once: one request, edits run a few at a time. */
  async editKeywords(
    edits: KeywordEdits['edits'],
    user: string,
  ): Promise<number> {
    // Moves between clusters may change a head, so those go one by one.
    const moves = edits.some((e) => e.clusterId !== undefined || e.reset);
    await mapLimit(edits, moves ? 1 : 8, ({ id, ...edit }) =>
      this.editKeyword(id, edit, user),
    );
    return edits.length;
  }

  /** A cluster whose head moved away takes its most searched remaining keyword. */
  private async replaceHead(clusterId: number, movedId: number, user: string) {
    const c = await this.repo.cluster(clusterId);
    if (!c || effective(c.headKeywordId) !== movedId) return;
    const next = (await this.repo.keywords(c.runId))
      .filter((k) => effective(k.clusterId) === clusterId)
      .sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1) || a.id - b.id)[0];
    if (next)
      await this.repo.updateCluster(clusterId, {
        headKeywordId: apply(c.headKeywordId, next.id, false, user),
      });
  }

  async editCluster(id: number, edit: ClusterEdit, user: string) {
    const c = await this.repo.cluster(id);
    if (!c) throw new NotFoundException(`Không có cụm ${id}`);
    const reset = edit.reset ?? false;
    await this.repo.updateCluster(id, {
      name: apply(c.name, edit.name, reset, user),
      headKeywordId: apply(c.headKeywordId, edit.headKeywordId, reset, user),
      intent: apply(c.intent, edit.intent, reset, user),
    });
    return this.repo.cluster(id);
  }

  /** Puts the volume of a Keyword Planner export onto matching keywords. */
  async addVolume(runId: number, file: Buffer): Promise<{ matched: number }> {
    await this.detail(runId);
    let rows: ReturnType<typeof parsePlannerCsv>;
    try {
      rows = parsePlannerCsv(file);
    } catch (error) {
      throw new BadRequestException({
        code: 'BAD_FILE',
        message: (error as Error).message,
      });
    }
    const volumes = new Map(rows.map((r) => [normKey(r.keyword), r.volume]));
    let matched = 0;
    for (const k of await this.repo.keywords(runId)) {
      const volume = volumes.get(normKey(k.text));
      if (volume === undefined || volume === null) continue;
      await this.repo.updateKeyword(k.id, { volume });
      matched++;
    }
    return { matched };
  }

  async lostEdits(runId: number, step: Step): Promise<number> {
    const keywords = await this.repo.keywords(runId);
    const clusterEdits =
      (await this.repo.clusters(runId)).filter((c) =>
        touched(c.name, c.headKeywordId, c.intent),
      ).length + keywords.filter((k) => touched(k.clusterId)).length;
    if (step === 'cluster') return clusterEdits;
    return (
      clusterEdits + keywords.filter((k) => touched(k.status, k.groupId)).length
    );
  }

  async prepareAssign(runId: number): Promise<void> {
    const { run } = await this.detail(runId);
    if (!['done', 'failed'].includes(run.status))
      throw new BadRequestException('Lượt chạy đang bận');
    await this.repo.resetProgress(runId);
    await this.repo.setStatus(runId, 'clustering');
  }

  /** Picks a failed run up where it stopped; nothing it holds is thrown away. */
  async prepareResume(runId: number): Promise<'collect' | 'filter' | 'assign'> {
    const { run, keywords, clusters } = await this.detail(runId);
    if (run.status !== 'failed')
      throw new ConflictException('Chỉ chạy tiếp được lượt bị lỗi');
    const step =
      clusters.length > 0
        ? 'assign'
        : keywords.length > run.seeds.length
          ? 'filter'
          : 'collect';
    for (const k of keywords)
      if (k.reason === NOT_JUDGED && k.status.edited === null)
        await this.repo.updateKeyword(k.id, {
          status: aiValue('new' as const),
          reason: null,
        });
    await this.repo.resetProgress(runId);
    await this.repo.setStatus(
      runId,
      (
        {
          collect: 'collecting',
          filter: 'filtering',
          assign: 'clustering',
        } as const
      )[step],
    );
    return step;
  }

  /** Clears what the step will write again. Needs confirm when user edits would be lost. */
  async prepareRerun(
    runId: number,
    step: Step,
    confirm: boolean,
  ): Promise<void> {
    await this.detail(runId);
    const lost = await this.lostEdits(runId, step);
    if (lost > 0 && !confirm)
      throw new ConflictException({
        code: 'EDITS_WOULD_BE_LOST',
        message: `Chạy lại sẽ mất ${lost} mục bạn đã sửa`,
        lostEdits: lost,
      });
    await this.repo.resetProgress(runId);
    // Grouping again replaces every cluster itself.
    if (step === 'cluster') return;
    await this.repo.clearClusters(runId);
    for (const k of await this.repo.keywords(runId))
      await this.repo.updateKeyword(k.id, {
        clusterId: aiValue<number | null>(null),
        status: aiValue('new' as const),
        groupId: aiValue<number | null>(null),
        dropReason: null,
        confidence: null,
        relevance: null,
        reason: null,
      });
  }

  /** Refuses to gather locations while another step is still running. */
  async prepareLocations(runId: number): Promise<void> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt chạy ${runId}`);
    if (BUSY_RUN.includes(run.status))
      throw new ConflictException(
        'Lượt chạy đang chạy, đợi xong rồi gom địa điểm',
      );
  }
}
