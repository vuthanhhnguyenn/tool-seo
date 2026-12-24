import { Module } from '@nestjs/common';
import { WriterKnowledge } from './writer-knowledge';
import { WriterProxyController } from './writer-proxy.controller';

@Module({
  controllers: [WriterProxyController],
  providers: [WriterKnowledge],
  exports: [WriterKnowledge],
})
export class WriterModule {}
