import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Req,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { ENV, type Env } from '../../core/config/env';
import { BatchesService } from './batches.service';

type RequestWithUser = Request & { userEmail?: string | null };

@Controller('writing-batches')
export class BatchesController {
  constructor(
    private readonly batches: BatchesService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get('capabilities')
  capabilities() {
    return this.batches.capabilities();
  }

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  preview(@Body() body: unknown) {
    return this.batches.preview(body);
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  create(@Body() body: unknown, @Req() req: RequestWithUser) {
    return this.batches.create(this.owner(req), body);
  }

  @Get()
  list(
    @Req() req: RequestWithUser,
    @Query('limit') limitText = '10',
    @Query('offset') offsetText = '0',
    @Query('q') query?: string,
  ) {
    const limit = Number(limitText);
    const offset = Number(offsetText);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new BadRequestException('limit phải là số nguyên từ 1 đến 50');
    }
    if (!Number.isInteger(offset) || offset < 0) {
      throw new BadRequestException('offset phải là số nguyên không âm');
    }
    return this.batches.list(this.owner(req), limit, offset, query);
  }

  @Get(':id')
  get(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.batches.get(id, this.owner(req), true);
  }

  @Post(':id/cancel')
  cancel(@Param('id') id: string, @Req() req: RequestWithUser) {
    return this.batches.cancel(id, this.owner(req));
  }

  @Post(':id/retry')
  retry(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: RequestWithUser,
  ) {
    return this.batches.retry(id, this.owner(req), body);
  }

  private owner(req: RequestWithUser): string {
    if (!this.env.AUTH_ENABLED) return 'local@seo-tool';
    if (!req.userEmail) throw new UnauthorizedException('Missing user email');
    return req.userEmail;
  }
}
