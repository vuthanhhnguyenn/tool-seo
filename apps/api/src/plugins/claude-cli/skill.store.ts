import { HttpException, Inject, Injectable } from '@nestjs/common';
import {
  ClaudeSkillNameSchema,
  ClaudeSkillSaveSchema,
  parseSkillHeader,
  SKILL_FILE,
  type ClaudeSkill,
  type ClaudeSkillFile,
} from '@seo/shared';
import type { Collection, Db } from 'mongodb';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MONGO } from '../../core/db/mongo.module';

const DIR = resolve(__dirname, '../../../prompts/claude-cli/skills');
const COLLECTION = 'claude_cli_skills';
const MAX_SKILLS = 40;

export type SkillDoc = {
  _id: string;
  enabled: boolean;
  /** Null: a built-in skill that was only switched on or off. */
  files: ClaudeSkillFile[] | null;
  updatedAt: string;
};

const refuse = (status: number, code: string, message: string) =>
  new HttpException({ code, message }, status);

/** Skills that ship with the tool, with the owner's changes from the database on top. */
@Injectable()
export class SkillStore {
  private readonly builtin = readBuiltin();

  constructor(@Inject(MONGO) private readonly db: Db) {}

  async list(): Promise<ClaudeSkill[]> {
    const docs = new Map((await this.docs()).map((d) => [d._id, d]));
    const names = [...new Set([...this.builtin.keys(), ...docs.keys()])];
    return names.sort().flatMap((name) => {
      const doc = docs.get(name);
      const original = this.builtin.get(name);
      const files = doc?.files ?? original;
      // A built-in skill removed from the code leaves only its switch behind.
      if (!files) return [];
      const main = files.find((f) => f.path === SKILL_FILE)?.content ?? '';
      return {
        name,
        description: parseSkillHeader(main)?.description ?? '',
        enabled: doc?.enabled ?? true,
        builtin: original !== undefined,
        edited: original !== undefined && Boolean(doc?.files),
        updatedAt: doc?.updatedAt ?? null,
        files,
      };
    });
  }

  async save(
    name: string,
    input: { files: ClaudeSkillFile[]; enabled: boolean },
  ): Promise<ClaudeSkill> {
    const main = input.files.find((f) => f.path === SKILL_FILE)?.content ?? '';
    if (
      !ClaudeSkillNameSchema.safeParse(name).success ||
      parseSkillHeader(main)?.name !== name
    )
      throw refuse(
        400,
        'SKILL_NAME',
        'Tên skill phải trùng với name ghi trong SKILL.md',
      );
    const all = await this.list();
    if (!all.some((s) => s.name === name) && all.length >= MAX_SKILLS)
      throw refuse(
        409,
        'TOO_MANY_SKILLS',
        `Chỉ lưu tối đa ${MAX_SKILLS} skill`,
      );
    const files = [...input.files].sort(byPath);
    const same =
      JSON.stringify(files) === JSON.stringify(this.builtin.get(name));
    await this.write({
      _id: name,
      enabled: input.enabled,
      files: same ? null : files,
      updatedAt: new Date().toISOString(),
    });
    return this.get(name);
  }

  /** Changes only the files given. */
  async merge(name: string, changed: ClaudeSkillFile[]): Promise<ClaudeSkill> {
    const old = (await this.list()).find((s) => s.name === name);
    const files = new Map((old?.files ?? []).map((f) => [f.path, f]));
    for (const file of changed) files.set(file.path, file);
    const checked = ClaudeSkillSaveSchema.safeParse({
      files: [...files.values()],
      enabled: old?.enabled ?? true,
    });
    if (!checked.success)
      throw refuse(
        400,
        'BAD_SKILL',
        checked.error.issues.map((i) => i.message).join('; '),
      );
    return this.save(name, checked.data);
  }

  async setEnabled(name: string, enabled: boolean): Promise<ClaudeSkill> {
    const { files } = await this.get(name);
    return this.save(name, { files, enabled });
  }

  /** A built-in skill goes back to its original text; any other is deleted. */
  async remove(name: string): Promise<void> {
    await this.erase(name);
  }

  async get(name: string): Promise<ClaudeSkill> {
    const skill = (await this.list()).find((s) => s.name === name);
    if (!skill) throw refuse(404, 'SKILL_NOT_FOUND', 'Không tìm thấy skill');
    return skill;
  }

  private get skills(): Collection<SkillDoc> {
    return this.db.collection<SkillDoc>(COLLECTION);
  }

  private docs(): Promise<SkillDoc[]> {
    return this.skills.find().toArray();
  }

  private async write(doc: SkillDoc): Promise<void> {
    await this.skills.replaceOne({ _id: doc._id }, doc, { upsert: true });
  }

  private async erase(name: string): Promise<void> {
    await this.skills.deleteOne({ _id: name });
  }
}

const byPath = (a: ClaudeSkillFile, b: ClaudeSkillFile) =>
  // SKILL.md first, then the documents by name.
  Number(b.path === SKILL_FILE) - Number(a.path === SKILL_FILE) ||
  a.path.localeCompare(b.path);

function readBuiltin(): Map<string, ClaudeSkillFile[]> {
  if (!existsSync(DIR)) return new Map();
  const folders = readdirSync(DIR, { withFileTypes: true }).filter((d) =>
    d.isDirectory(),
  );
  return new Map(
    folders.map(({ name }) => {
      const files = readdirSync(join(DIR, name), {
        recursive: true,
        withFileTypes: true,
      })
        .filter((f) => f.isFile())
        .map((f) => {
          const file = join(f.parentPath, f.name);
          return {
            path: file.slice(join(DIR, name).length + 1).replaceAll('\\', '/'),
            content: readFileSync(file, 'utf8'),
          };
        });
      return [name, files.sort(byPath)] as const;
    }),
  );
}
