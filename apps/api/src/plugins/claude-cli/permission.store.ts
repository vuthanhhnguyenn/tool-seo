import { Inject, Injectable } from '@nestjs/common';
import type { ClaudeActionGroup } from '@seo/shared';
import type { Db } from 'mongodb';
import { CORE, type SettingDoc } from '../../core/db/collections';
import { MONGO } from '../../core/db/mongo.module';
import { ACTION_GROUPS, ACTIONS } from './tools/actions';

const SETTING_ID = 'claude-cli-permissions';

/** What the owner lets Claude do. Until they choose, Claude can look at everything and change nothing. */
@Injectable()
export class PermissionStore {
  constructor(@Inject(MONGO) private readonly db: Db) {}

  async granted(): Promise<Set<string>> {
    const saved = await this.saved();
    return new Set(
      ACTIONS.filter((a) => saved[a.id] ?? a.risk === 'read').map((a) => a.id),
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

  private async saved(): Promise<Record<string, boolean>> {
    const doc = await this.db
      .collection<SettingDoc>(CORE.settings)
      .findOne({ _id: SETTING_ID });
    return (doc?.value ?? {}) as Record<string, boolean>;
  }
}
