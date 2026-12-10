import { Module } from '@nestjs/common';
import { JudgeService } from './judge/judge.service';
import { RuleManagementController } from './management/rule-management.controller';
import { RuleManagementRepo } from './management/rule-management.repo';
import { RuleManagementService } from './management/rule-management.service';
import { RulePlaygroundService } from './management/rule-playground.service';
import { RulesController } from './rules.controller';

@Module({
  controllers: [RulesController, RuleManagementController],
  providers: [
    JudgeService,
    RuleManagementRepo,
    RuleManagementService,
    RulePlaygroundService,
  ],
  exports: [JudgeService, RuleManagementService, RulePlaygroundService],
})
export class RulesModule {}
