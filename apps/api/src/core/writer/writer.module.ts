import { Module } from '@nestjs/common';
import { WriterProxyController } from './writer-proxy.controller';

@Module({ controllers: [WriterProxyController] })
export class WriterModule {}
