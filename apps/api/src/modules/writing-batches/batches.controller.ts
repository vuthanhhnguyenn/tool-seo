import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Req,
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
  list() {
    return this.batches.list();
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.batches.get(id, true);
  }

  @Post(':id/cancel')
  cancel(@Param('id') id: string) {
    return this.batches.cancel(id);
  }

  @Post(':id/retry')
  retry(
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    return this.batches.retry(id, body);
  }

  private owner(req: RequestWithUser): string {
    if (!this.env.AUTH_ENABLED) return 'local@seo-tool';
    if (!req.userEmail) throw new UnauthorizedException('Missing user email');
    return req.userEmail;
  }
}
