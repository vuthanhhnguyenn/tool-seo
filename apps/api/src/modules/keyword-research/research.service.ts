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
} from '@seo/shared';
import { normKey } from './keyword';
import { parsePlannerCsv } from './planner-csv';
import { aiValue, ResearchRepo } from './research.repo';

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

  detail(runId: number) {
    const run = this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt chạy ${runId}`);
    return {
      run,
      keywords: this.repo.keywords(runId),
      clusters: this.repo.clusters(runId),
    };
  }

  /** What competitor research is given for one cluster. */
  handoff(clusterId: number): ClusterHandoff {
    const c = this.repo.cluster(clusterId);
    if (!c) throw new NotFoundException(`Không có cụm ${clusterId}`);
    const head = effective(c.headKeywordId);
    const members = this.repo
      .keywords(c.runId)
      .filter((k) => effective(k.clusterId) === clusterId);
    return {
      clusterId,
      name: effective(c.name),
      intent: effective(c.intent),
      focusKeyword: this.repo.keyword(head)?.text ?? effective(c.name),
      secondaryKeywords: members
        .filter((k) => k.id !== head)
        .map((k) => k.text),
    };
  }

  editKeyword(id: number, edit: KeywordEdit, user: string) {
    const k = this.repo.keyword(id);
    if (!k) throw new NotFoundException(`Không có từ khóa ${id}`);
    const reset = edit.reset ?? false;
    const from = effective(k.clusterId);
    this.repo.updateKeyword(id, {
      status: apply(k.status, edit.status, reset, user),
      groupId: apply(k.groupId, edit.groupId, reset, user),
      clusterId: apply(k.clusterId, edit.clusterId, reset, user),
    });
    if (from !== null && from !== effective(this.repo.keyword(id)!.clusterId))
      this.replaceHead(from, id, user);
    return this.repo.keyword(id);
  }

  /** A cluster whose head moved away takes its most searched remaining keyword. */
  private replaceHead(clusterId: number, movedId: number, user: string) {
    const c = this.repo.cluster(clusterId);
    if (!c || effective(c.headKeywordId) !== movedId) return;
    const next = this.repo
      .keywords(c.runId)
      .filter((k) => effective(k.clusterId) === clusterId)
      .sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1) || a.id - b.id)[0];
    if (next)
      this.repo.updateCluster(clusterId, {
        headKeywordId: apply(c.headKeywordId, next.id, false, user),
      });
  }

  editCluster(id: number, edit: ClusterEdit, user: string) {
    const c = this.repo.cluster(id);
    if (!c) throw new NotFoundException(`Không có cụm ${id}`);
    const reset = edit.reset ?? false;
    this.repo.updateCluster(id, {
      name: apply(c.name, edit.name, reset, user),
      headKeywordId: apply(c.headKeywordId, edit.headKeywordId, reset, user),
      intent: apply(c.intent, edit.intent, reset, user),
    });
    return this.repo.cluster(id);
  }

  /** Puts the volume of a Keyword Planner export onto matching keywords. */
  addVolume(runId: number, file: Buffer): { matched: number } {
    this.detail(runId);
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
    for (const k of this.repo.keywords(runId)) {
      const volume = volumes.get(normKey(k.text));
      if (volume === undefined || volume === null) continue;
      this.repo.updateKeyword(k.id, { volume });
      matched++;
    }
    return { matched };
  }

  lostEdits(runId: number, step: Step): number {
    const keywords = this.repo.keywords(runId);
    const clusterEdits =
      this.repo
        .clusters(runId)
        .filter((c) => touched(c.name, c.headKeywordId, c.intent)).length +
      keywords.filter((k) => touched(k.clusterId)).length;
    if (step === 'cluster') return clusterEdits;
    return (
      clusterEdits + keywords.filter((k) => touched(k.status, k.groupId)).length
    );
  }

  /** Clears what the step will write again. Needs confirm when user edits would be lost. */
  prepareRerun(runId: number, step: Step, confirm: boolean): void {
    this.detail(runId);
    const lost = this.lostEdits(runId, step);
    if (lost > 0 && !confirm)
      throw new ConflictException({
        code: 'EDITS_WOULD_BE_LOST',
        message: `Chạy lại sẽ mất ${lost} mục bạn đã sửa`,
        lostEdits: lost,
      });
    this.repo.resetProgress(runId);
    // A cluster rerun starts from what is on screen, so unchecked words keep their place.
    if (step === 'cluster') {
      for (const k of this.repo.keywords(runId))
        this.repo.updateKeyword(k.id, {
          clusterId: aiValue(k.clusterId.ai),
        });
      return;
    }
    this.repo.clearClusters(runId);
    for (const k of this.repo.keywords(runId))
      this.repo.updateKeyword(k.id, {
        clusterId: aiValue<number | null>(null),
        status: aiValue('new' as const),
        groupId: aiValue<number | null>(null),
        dropReason: null,
        confidence: null,
        reason: null,
      });
  }
}
