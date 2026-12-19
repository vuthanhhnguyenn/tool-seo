import { InjectQueue } from '@nestjs/bullmq';
import { Body, Controller, Get, Post, Put, Query } from '@nestjs/common';
import { CompanyInfoSchema, type CreateJobResponse } from '@seo/shared';
import type { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { parse } from '../common/parse';
import { CATALOG_QUEUE, DEFAULT_JOB_OPTIONS } from '../jobs/queues';
import { CatalogService } from './catalog.service';

@Controller()
export class CatalogController {
  constructor(
    private readonly catalog: CatalogService,
    @InjectQueue(CATALOG_QUEUE) private readonly queue: Queue,
  ) {}

  @Post('catalog/sync')
  async sync(): Promise<CreateJobResponse> {
    const jobId = randomUUID();
    await this.queue.add(CATALOG_QUEUE, {}, { jobId, ...DEFAULT_JOB_OPTIONS });
    return { jobId };
  }

  @Get('catalog/summary')
  summary() {
    return this.catalog.summary();
  }

  @Get('catalog/groups')
  groups() {
    return this.catalog.groups();
  }

  @Get('catalog/products')
  products(@Query('groupId') groupId?: string) {
    const id = Number(groupId);
    return this.catalog.products(
      groupId && Number.isInteger(id) ? id : undefined,
    );
  }

  @Get('catalog/outlines')
  outlines(@Query('q') q?: string) {
    return this.catalog.outlines(typeof q === 'string' ? q : '');
  }

  @Get('catalog/posts')
  posts(@Query('q') q?: string) {
    return this.catalog.posts(typeof q === 'string' ? q : '');
  }

  @Get('catalog/link-targets')
  linkTargets(@Query('q') q?: string | string[]) {
    const terms = Array.isArray(q) ? q : q ? [q] : [];
    return this.catalog.linkTargets(terms.filter((t) => typeof t === 'string'));
  }

  @Get('settings/company')
  company() {
    return this.catalog.company();
  }

  @Put('settings/company')
  async saveCompany(@Body() body: unknown) {
    const info = await this.catalog.saveCompany(parse(CompanyInfoSchema, body));
    return info;
  }
}
