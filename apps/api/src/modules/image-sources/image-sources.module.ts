import { Module } from '@nestjs/common';
import { FreeImagesService } from './free-images.service';
import { ImageSourcesController } from './image-sources.controller';
import { SiteImagesService } from './site-images.service';

@Module({
  controllers: [ImageSourcesController],
  providers: [SiteImagesService, FreeImagesService],
})
export class ImageSourcesModule {}
