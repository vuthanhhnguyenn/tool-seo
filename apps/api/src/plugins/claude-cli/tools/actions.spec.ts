import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { ACTION_GROUPS, ACTIONS, NOT_OFFERED } from './actions';
import { inputOf } from './tool-runner';

const API = resolve(__dirname, '../../..');
const WRITER = resolve(API, '../../writer/writer');
const read = (dir: string, wanted: RegExp) =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((f) => wanted.test(f))
    .map((f) => readFileSync(join(dir, f), 'utf8'));
/** Same shape for `:id`, `{article_id}` and `{id:text}`. */
const plain = (path: string) =>
  path.replace(/:\w+(?=\/|$)|\{[^}]+\}/g, '{}').replace(/(.)\/$/, '$1');

function routes(): string[] {
  const found: string[] = [];
  for (const code of read(API, /\.controller\.ts$/)) {
    const base = /@Controller\((?:'([^']*)')?\)/.exec(code)?.[1] ?? '';
    for (const [, method, path] of code.matchAll(
      /@(Get|Post|Put|Patch|Delete)\((?:'([^']*)')?\)/g,
    ))
      found.push(
        `${method.toUpperCase()} ${plain(`/${[base, path].filter(Boolean).join('/')}`)}`,
      );
  }
  for (const code of read(WRITER, /routes.*\.py$|main\.py$/)) {
    const bases = new Map(
      [...code.matchAll(/(\w+) = APIRouter\(prefix="([^"]*)"/g)].map((m) => [
        m[1],
        m[2],
      ]),
    );
    for (const [, name, method, path] of code.matchAll(
      /@(\w+)\.(get|post|put|patch|delete)\("([^"]*)"/g,
    ))
      found.push(`${method.toUpperCase()} ${plain(bases.get(name)! + path)}`);
  }
  // The Writer's own channel and the pages the API serves itself never reach the web app.
  return found.filter(
    (r) => !/ \/internal\//.test(r) && !/^POST \/images\/generate$/.test(r),
  );
}

describe('actions Claude can be given', () => {
  it('cover every function of the tool, or say why not', () => {
    const offered = new Set(
      ACTIONS.flatMap((a) =>
        a.route ? [`${a.route[0]} ${plain(a.route[1])}`] : [],
      ),
    );
    const all = routes();
    expect(all.length).toBeGreaterThan(100);
    const skipped = Object.keys(NOT_OFFERED);
    const missing = all.filter(
      (route) =>
        !offered.has(route) &&
        !skipped.some((s) =>
          s.startsWith('ALL ')
            ? route.slice(route.indexOf(' ') + 1).startsWith(s.slice(4))
            : s === route,
        ),
    );
    // The message is for whoever just added a route.
    if (missing.length > 0)
      throw new Error(
        `Chưa khai quyền cho Claude (cách làm: docs/quyen-cho-claude.md):\n${missing.join('\n')}`,
      );
    // And the other way round: no action points at a route that is gone.
    expect([...offered].filter((route) => !all.includes(route))).toEqual([]);
  });

  it('have unique names Claude Code accepts and a schema it can read', () => {
    const ids = ACTIONS.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => !/^[a-z_]{3,48}$/.test(id))).toEqual([]);
    for (const action of ACTIONS) {
      const schema = z.toJSONSchema(inputOf(action), {
        io: 'input',
        unrepresentable: 'any',
      });
      expect(schema.type).toBe('object');
      expect(Boolean(action.route)).toBe(!action.input);
    }
    expect(ACTION_GROUPS.every((g) => g.actions.length > 0)).toBe(true);
  });

  it('mark every deletion as needing a yes', () => {
    const deletes = ACTIONS.filter((a) => a.route?.[0] === 'DELETE');
    expect(deletes.filter((a) => a.risk !== 'danger').map((a) => a.id)).toEqual(
      ['articles_unskip_finding'],
    );
  });
});
