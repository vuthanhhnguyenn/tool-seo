import type { RuleConfig } from '../config/rule-config';

export type Level = 'H' | 'B' | 'W';
export type Enforce = 'C' | 'J' | 'P';

export type Finding = {
  ruleId: string;
  level: Level;
  quote?: string;
  message: string;
};

export type Rule<I> = {
  id: string;
  level: Level;
  enforce: Enforce[];
  check?: (input: I, cfg: RuleConfig) => Finding[] | Promise<Finding[]>;
};

export type RuleReport = {
  ruleSetVersion: string;
  passed: boolean;
  findings: Finding[];
  /** The AI judge read this exact text and answered. */
  judged?: boolean;
};
