import { INestApplication, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { APP_CONFIG, type AppConfig } from './config/config';
import { loadErrorCodes } from './common/errors';
import { AllExceptionsFilter } from './common/http-exception.filter';
import { SerializeInterceptor } from './common/serialize.interceptor';

/** Dựng ứng dụng dùng chung cho main.ts, kiểm thử và xuất OpenAPI. */
export async function createApp(opts: { logger?: false } = {}): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { logger: opts.logger, bufferLogs: false });
  const cfg = app.get<AppConfig>(APP_CONFIG);
  loadErrorCodes(cfg.errorCodesPath);

  // X-Request-ID chuyển tiếp qua cả ba dịch vụ để lần theo một yêu cầu (thiết kế 8.7).
  app.use((req: Request, res: Response, next: NextFunction) => {
    const id = (req.headers['x-request-id'] as string) || randomUUID();
    req.headers['x-request-id'] = id;
    res.setHeader('x-request-id', id);
    next();
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new SerializeInterceptor());
  app.enableShutdownHooks();
  return app;
}

export function buildOpenApi(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('Marketplace Service')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  return SwaggerModule.createDocument(app, config);
}
