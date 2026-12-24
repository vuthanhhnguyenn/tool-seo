import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ManagedRuleLevelSchema,
  ResetRuleOverrideSchema,
  RollbackRuleAuditSchema,
  RuleAuditTargetSchema,
  RuleModuleSchema,
  RulePlaygroundChatRequestSchema,
  RuleStressTestRequestSchema,
  UpdatePhraseGroupSchema,
  UpdateRuleOverrideSchema,
} from '@seo/shared';
import { CurrentUser } from '../../auth/current-user.decorator';
import { parse } from '../../common/parse';
import { RuleManagementService } from './rule-management.service';
import { RulePlaygroundService } from './rule-playground.service';

@Controller('rules/manage')
export class RuleManagementController {
  constructor(
    private readonly service: RuleManagementService,
    private readonly playground: RulePlaygroundService,
  ) {}

  @Get('rules')
  listRules(
    @Query('module') moduleRaw?: string,
    @Query('level') levelRaw?: string,
    @Query('q') q?: string,
    @Query('days') daysRaw?: string,
    @Query('limit') limitRaw?: string,
    @Query('page') pageRaw?: string,
  ) {
    const module = moduleRaw ? parse(RuleModuleSchema, moduleRaw) : undefined;
    const level = levelRaw
      ? parse(ManagedRuleLevelSchema, levelRaw)
      : undefined;
    const days = daysRaw ? Number(daysRaw) : 30;
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      throw new BadRequestException('days phải là số nguyên từ 1 đến 365');
    }
    let limit: number | undefined;
    if (limitRaw !== undefined && limitRaw !== '') {
      limit = Number(limitRaw);
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
        throw new BadRequestException('limit phải là số nguyên từ 1 đến 100');
      }
    }
    let page: number | undefined;
    if (pageRaw !== undefined && pageRaw !== '') {
      page = Number(pageRaw);
      if (!Number.isInteger(page) || page < 1) {
        throw new BadRequestException('page phải là số nguyên >= 1');
      }
    }
    return this.service.listRules({ module, level, q, days, limit, page });
  }

  @Patch('rules/:key')
  updateRule(
    @Param('key') key: string,
    @Body() body: unknown,
    @CurrentUser() actor: string,
  ) {
    return this.service.updateRule(
      decodeURIComponent(key),
      parse(UpdateRuleOverrideSchema, body),
      actor,
    );
  }

  @Post('rules/:key/reset')
  resetRule(
    @Param('key') key: string,
    @Body() body: unknown,
    @CurrentUser() actor: string,
  ) {
    const { reason } = parse(ResetRuleOverrideSchema, body);
    return this.service.resetRule(decodeURIComponent(key), reason, actor);
  }

  @Get('phrases')
  listPhrases() {
    return this.service.listPhraseGroups();
  }

  @Patch('phrases/:groupKey')
  updatePhraseGroup(
    @Param('groupKey') groupKey: string,
    @Body() body: unknown,
    @CurrentUser() actor: string,
  ) {
    return this.service.updatePhraseGroup(
      groupKey,
      parse(UpdatePhraseGroupSchema, body),
      actor,
    );
  }

  @Post('phrases/:groupKey/reset')
  resetPhraseGroup(
    @Param('groupKey') groupKey: string,
    @Body() body: unknown,
    @CurrentUser() actor: string,
  ) {
    const { reason } = parse(ResetRuleOverrideSchema, body);
    return this.service.resetPhraseGroup(groupKey, reason, actor);
  }

  @Get('health')
  health(@Query('days') daysRaw = '30') {
    const days = Number(daysRaw);
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      throw new BadRequestException('days phải là số nguyên từ 1 đến 365');
    }
    return this.service.healthSummary(days);
  }

  @Get('audit-logs')
  auditLogs(
    @Query('targetType') targetTypeRaw?: string,
    @Query('targetKey') targetKey?: string,
    @Query('limit') limitRaw = '30',
    @Query('offset') offsetRaw?: string,
    @Query('page') pageRaw?: string,
  ) {
    const limit = Number(limitRaw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('limit phải là số nguyên từ 1 đến 100');
    }
    let offset = 0;
    if (pageRaw !== undefined && pageRaw !== '') {
      const page = Number(pageRaw);
      if (!Number.isInteger(page) || page < 1) {
        throw new BadRequestException('page phải là số nguyên >= 1');
      }
      offset = (page - 1) * limit;
    } else if (offsetRaw !== undefined && offsetRaw !== '') {
      offset = Number(offsetRaw);
      if (!Number.isInteger(offset) || offset < 0) {
        throw new BadRequestException('offset phải là số nguyên không âm');
      }
    }
    const targetType = targetTypeRaw
      ? parse(RuleAuditTargetSchema, targetTypeRaw)
      : undefined;
    return this.service.listAuditLogs({
      targetType,
      targetKey: targetKey?.trim() || undefined,
      limit,
      offset,
    });
  }

  @Post('audit-logs/:id/rollback')
  rollback(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() actor: string,
  ) {
    const { reason } = parse(RollbackRuleAuditSchema, body);
    return this.service.rollbackAudit(id, reason, actor);
  }

  @Post('playground/chat')
  playgroundChat(@Body() body: unknown) {
    return this.playground.chat(parse(RulePlaygroundChatRequestSchema, body));
  }

  @Post('playground/stress-test')
  playgroundStressTest(@Body() body: unknown) {
    return this.playground.stressTest(
      parse(RuleStressTestRequestSchema, body),
    );
  }
}
