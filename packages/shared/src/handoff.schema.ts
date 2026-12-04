// The only types both modules rely on. Changing them needs both owners.
import { z } from "zod";

export const IntentSchema = z.enum([
  "informational",
  "commercial",
  "transactional",
  "navigational",
]);
export type Intent = z.infer<typeof IntentSchema>;

/** One cluster, as keyword research hands it to competitor research. */
export const ClusterHandoffSchema = z.object({
  clusterId: z.number(),
  name: z.string(),
  intent: IntentSchema.nullable(),
  focusKeyword: z.string(),
  secondaryKeywords: z.array(z.string()),
});
export type ClusterHandoff = z.infer<typeof ClusterHandoffSchema>;
