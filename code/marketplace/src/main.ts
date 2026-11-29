import 'reflect-metadata';
import { SwaggerModule } from '@nestjs/swagger';
import { buildOpenApi, createApp } from './bootstrap';
import { APP_CONFIG, type AppConfig } from './config/config';

async function main(): Promise<void> {
  const app = await createApp();
  const cfg = app.get<AppConfig>(APP_CONFIG);
  SwaggerModule.setup('api/docs', app, buildOpenApi(app));
  await app.listen(cfg.port);
}

void main();
