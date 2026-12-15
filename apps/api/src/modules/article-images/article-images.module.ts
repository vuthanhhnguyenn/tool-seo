import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { JobsModule } from '../../core/jobs/jobs.module';
import { ArticleImagesController } from './article-images.controller';
import { ArticleImagesProcessor } from './article-images.processor';
import { ARTICLE_IMAGES_QUEUE } from './queue';

@Module({
  imports: [JobsModule, BullModule.registerQueue({ name: ARTICLE_IMAGES_QUEUE })],
  controllers: [ArticleImagesController],
  providers: [ArticleImagesProcessor],
})
export class ArticleImagesModule {}
