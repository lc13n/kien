import { Controller, Get } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { AppError } from './common/errors';
import { PrismaService } from './common/prisma.service';
import { RedisService } from './common/redis.service';

// Hai loại kiểm tra tách riêng (thiết kế 8.4): sống không đụng phụ thuộc; sẵn sàng kiểm tra CSDL và Redis.
@ApiExcludeController()
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      await this.redis.client.ping();
      return { status: 'ready' };
    } catch {
      throw new AppError('SERVICE_UNAVAILABLE');
    }
  }
}
