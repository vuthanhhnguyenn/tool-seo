import { Body, Controller, Post } from '@nestjs/common';
import { z } from 'zod';
import { parse } from '../common/parse';
import { SuggestClient } from './suggest.client';

/** The writer asks for at most six prefixes: the main keyword and four common ones. */
const SuggestBody = z.object({
  queries: z
    .array(
      z.string().trim().min(1, { message: 'Từ khóa không được để trống' }),
    )
    .min(1, { message: 'Cần ít nhất một từ khóa' })
    .max(6, { message: 'Chỉ nhận tối đa 6 từ khóa' }),
});

@Controller()
export class SearchController {
  constructor(private readonly client: Pick<SuggestClient, 'query'>) {}

  /**
   * Google and DuckDuckGo suggestions, merged in query order and deduplicated.
   * A missing source just contributes nothing, so the writer never fails on this.
   */
  @Post('search/suggest')
  async suggest(@Body() body: unknown): Promise<{ suggestions: string[] }> {
    const { queries } = parse(SuggestBody, body);
    const answers = await Promise.all(queries.map((q) => this.client.query(q)));
    const seen = new Set<string>();
    const suggestions: string[] = [];
    for (const answer of answers)
      for (const item of [...(answer.google ?? []), ...(answer.ddg ?? [])])
        if (!seen.has(item)) {
          seen.add(item);
          suggestions.push(item);
        }
    return { suggestions };
  }
}
