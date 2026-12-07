import type { DraftDoc } from "@seo/shared";

export type Claim = DraftDoc["draft"]["claims"][number];

export type FixFinding = { ruleId: string; message: string; quote: string | null };

/** One AI rewrite of one part, based on the text it was given. */
export type FixProposal = { text: string; claims: Claim[]; findings: FixFinding[]; before: string };

/** Section index → proposal; -1 is the sapo. */
export type FixProposals = Record<number, FixProposal>;

/** Keeps the proposal only while the part still holds the text the AI read. */
export function addProposal(all: FixProposals, index: number, proposal: FixProposal, currentText: string): FixProposals {
  if (currentText === proposal.before) return { ...all, [index]: proposal };
  return all;
}

export function dropProposal(all: FixProposals, index: number): FixProposals {
  const next = { ...all };
  delete next[index];
  return next;
}
