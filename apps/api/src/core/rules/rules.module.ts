import { Module } from '@nestjs/common';
import { JudgeService } from './judge/judge.service';
import { RulesController } from './rules.controller';

@Module({
  controllers: [RulesController],
  providers: [JudgeService],
  exports: [JudgeService],
})
export class RulesModule {}
