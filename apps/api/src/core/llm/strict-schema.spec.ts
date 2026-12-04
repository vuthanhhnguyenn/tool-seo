import { z } from 'zod';
import { toStrictSchema } from './strict-schema';

describe('toStrictSchema', () => {
  it('marks every key required and closes objects, nested too', () => {
    const s = toStrictSchema(
      z.object({
        a: z.string(),
        b: z.object({ c: z.number() }),
        d: z.array(z.object({ e: z.string() })),
      }),
    ) as any;
    expect(s.additionalProperties).toBe(false);
    expect(s.required.sort()).toEqual(['a', 'b', 'd']);
    expect(s.properties.b.additionalProperties).toBe(false);
    expect(s.properties.b.required).toEqual(['c']);
    expect(s.properties.d.items.additionalProperties).toBe(false);
    expect(s.$schema).toBeUndefined();
  });
});
