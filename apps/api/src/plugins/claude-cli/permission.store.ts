import { Inject, Injectable } from '@nestjs/common';
import type { ClaudeActionGroup, ClaudeRisk } from '@seo/shared';
import type { Db } from 'mongodb';
import { CORE, type SettingDoc } from '../../core/db/collections';
import { MONGO } from '../../core/db/mongo.module';
import { ACTION_GROUPS, ACTIONS } from './tools/actions';

const SETTING_ID = 'claude-cli-permissions';
/** Kept next to the single choices; no action id has a capital letter. */
const LEVEL = 'byRisk';

/** What the owner lets Claude do. Until they choose, Claude can look at everything and change nothing. */
@Injectable()
export class PermissionStore {
  constructor(@Inject(MONGO) private readonly db: Db) {}

  async granted(): Promise<Set<string>> {
    const { risks, single } = await this.saved();
    return new Set(
      ACTIONS.filter((a) => single[a.id] ?? risks.includes(a.risk)).map(
        (a) => a.id,
      ),
    );
  }

  async groups(): Promise<ClaudeActionGroup[]> {
    const granted = await this.granted();
    return ACTION_GROUPS.map(({ id, title, actions }) => ({
      id,
      title,
      actions: actions.map((a) => ({
        id: a.id,
        title: a.title,
        risk: a.risk,
        granted: granted.has(a.id),
      })),
    }));
  }

  async save(grants: Record<string, boolean>): Promise<ClaudeActionGroup[]> {
    const known = new Set(ACTIONS.map((a) => a.id));
    const set = Object.fromEntries(
      Object.entries(grants)
        .filter(([id]) => known.has(id))
        .map(([id, on]) => [`value.${id}`, on]),
    );
    if (Object.keys(set).length > 0)
      await this.db
        .collection<SettingDoc>(CORE.settings)
        .updateOne({ _id: SETTING_ID }, { $set: set }, { upsert: true });
    return this.groups();
  }

  /** Forgets the single choices, so a function added later follows the level too. */
  async setLevel(risks: ClaudeRisk[]): Promise<ClaudeActionGroup[]> {
    await this.db
      .collection<SettingDoc>(CORE.settings)
      .updateOne(
        { _id: SETTING_ID },
        { $set: { value: { [LEVEL]: risks } } },
        { upsert: true },
      );
    return this.groups();
  }

  private async saved(): Promise<{
    risks: ClaudeRisk[];
    single: Record<string, boolean | undefined>;
  }> {
    const doc = await this.db
      .collection<SettingDoc>(CORE.settings)
      .findOne({ _id: SETTING_ID });
    const { [LEVEL]: risks, ...single } = (doc?.value ?? {}) as Record<
      string,
      unknown
    >;
    return {
      risks: (risks as ClaudeRisk[] | undefined) ?? ['read'],
      single: single as Record<string, boolean | undefined>,
    };
  }
}
