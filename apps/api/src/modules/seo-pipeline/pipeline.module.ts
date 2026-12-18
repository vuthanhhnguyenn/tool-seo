import { Module } from '@nestjs/common';
import { SeoPipelineController } from './pipeline.controller';
import { SeoPipelineService } from './pipeline.service';

@Module({
  controllers: [SeoPipelineController],
  providers: [SeoPipelineService],
  exports: [SeoPipelineService],
})
export class SeoPipelineModule {}
