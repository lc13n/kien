import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, loadConfig } from '../config/config';
import { PrismaService } from './prisma.service';
import { RedisService } from './redis.service';

@Global()
@Module({
  providers: [{ provide: APP_CONFIG, useFactory: loadConfig }, PrismaService, RedisService],
  exports: [APP_CONFIG, PrismaService, RedisService],
})
export class CommonModule {}
