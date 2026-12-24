import { globSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const APP = resolve(__dirname, '../../../../web/src/app');
const MAP = resolve(__dirname, '../../../prompts/claude-cli/project.md');

/** "/writing/{số}" and "/writing/[id]" are the same page. */
const shape = (path: string) =>
  path.replace(/\{[^}]*\}|\[[^\]]*\]/g, '*').replace(/\?.*$/, '');

it('tells Claude about every page of the tool, and only about pages that exist', () => {
  const pages = globSync('**/page.tsx', { cwd: APP }).map((file) =>
    shape(`/${dirname(file)}`.replace(/^\/\.$/, '/').replaceAll('\\', '/')),
  );
  const told = [
    ...readFileSync(MAP, 'utf8').matchAll(/^\| (\/\S*(?: \S+\})?) \|/gm),
  ].map((row) => shape(row[1]));
  // Missing here: add a row to prompts/claude-cli/project.md.
  expect([...new Set(told)].sort()).toEqual(pages.sort());
});
