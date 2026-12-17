import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { JobsModule } from '../../core/jobs/jobs.module';
import { ImagesController } from './images.controller';
import { ImagesProcessor } from './images.processor';
import { IMAGES_QUEUE } from './queue';

@Module({
  imports: [JobsModule, BullModule.registerQueue({ name: IMAGES_QUEUE })],
  controllers: [ImagesController],
  providers: [ImagesProcessor],
})
export class ImagesModule {}
