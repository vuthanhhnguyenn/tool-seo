import { BadRequestException } from '@nestjs/common';
import type { z } from 'zod';

/** Validates a request body or throws 400 naming the bad fields. */
export function parse<S extends z.ZodType>(
  schema: S,
  body: unknown,
): z.infer<S> {
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    throw new BadRequestException(
      parsed.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; '),
    );
  return parsed.data;
}
