import { Injectable } from '@nestjs/common';
import { AiCallService } from '../../llm/ai-call.service';
import type { Finding } from '../engine/types';
import type { SourceRecord } from '../outline/outline.type';
import { judge } from './judge';

@Injectable()
export class JudgeService {
  constructor(private readonly ai: AiCallService) {}

  judge(
    ids: string[],
    text: string,
    sources: SourceRecord[] = [],
    ruleSetVersion = '',
  ): Promise<Finding[]> {
    return judge(this.ai, ids, text, sources, ruleSetVersion);
  }
}
