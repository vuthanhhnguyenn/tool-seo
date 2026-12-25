import { Module } from '@nestjs/common';
import { FreeImagesService } from './free-images.service';
import { ImageSourcesController } from './image-sources.controller';
import { SiteImageIndex } from './site-image-index';
import { SiteImagesService } from './site-images.service';
import { WebImagesService } from './web-images.service';

@Module({
  controllers: [ImageSourcesController],
  providers: [
    SiteImageIndex,
    SiteImagesService,
    FreeImagesService,
    WebImagesService,
  ],
})
export class ImageSourcesModule {}
