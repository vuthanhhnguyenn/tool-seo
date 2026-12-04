import { z } from 'zod';

type Json = Record<string, unknown>;

function close(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(close);
  if (!node || typeof node !== 'object') return node;
  const out: Json = {};
  for (const [k, v] of Object.entries(node as Json)) out[k] = close(v);
  if (
    out.type === 'object' &&
    out.properties &&
    typeof out.properties === 'object'
  ) {
    out.required = Object.keys(out.properties);
    out.additionalProperties = false;
  }
  return out;
}

/** JSON Schema for strict structured output: every key required, no extra keys, no $schema. */
export function toStrictSchema(schema: z.ZodType): object {
  const json = close(z.toJSONSchema(schema)) as Json;
  delete json.$schema;
  return json;
}
