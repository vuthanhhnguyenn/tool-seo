import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  AddPipelineItemSchema,
  CreatePipelineSchema,
  UpdatePipelineItemSchema,
} from '@seo/shared';
import type { ZodType } from 'zod';
import { CurrentUser } from '../../core/auth/current-user.decorator';
import { SeoPipelineService } from './pipeline.service';

function parseBody<T>(schema: ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new BadRequestException(
      result.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; '),
    );
  }
  return result.data;
}

@Controller('pipelines')
export class SeoPipelineController {
  constructor(private readonly service: SeoPipelineService) {}

  @Get()
  list(
    @Query('limit') limitText?: string,
    @Query('offset') offsetText?: string,
    @Query('q') query?: string,
  ) {
    if (limitText === undefined && offsetText === undefined && query === undefined) {
      return this.service.list(50);
    }
    const limit = Number(limitText ?? '20');
    const offset = Number(offsetText ?? '0');
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('limit phải là số nguyên từ 1 đến 100');
    }
    if (!Number.isInteger(offset) || offset < 0) {
      throw new BadRequestException('offset phải là số nguyên không âm');
    }
    return this.service.listPage(limit, offset, query);
  }

  @Post()
  create(@Body() body: unknown, @CurrentUser() user: string) {
    return this.service.create(parseBody(CreatePipelineSchema, body), user);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.service.get(id);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.service.remove(id);
  }

  @Post(':id/items')
  addItem(@Param('id') id: string, @Body() body: unknown) {
    return this.service.addItem(id, parseBody(AddPipelineItemSchema, body));
  }

  @Patch(':id/items/:clusterId')
  updateItem(
    @Param('id') id: string,
    @Param('clusterId', ParseIntPipe) clusterId: number,
    @Body() body: unknown,
  ) {
    return this.service.updateItem(
      id,
      clusterId,
      parseBody(UpdatePipelineItemSchema, body),
    );
  }

  @Delete(':id/items/:clusterId')
  removeItem(
    @Param('id') id: string,
    @Param('clusterId', ParseIntPipe) clusterId: number,
  ) {
    return this.service.removeItem(id, clusterId);
  }
}
