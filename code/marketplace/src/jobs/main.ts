import { PrismaClient } from '@prisma/client';
import { loadConfig } from '../config/config';
import { toWire } from '../common/serialize.interceptor';
import { JOBS } from './jobs';

// Lệnh chạy một lần rồi thoát (thiết kế 8.3): node dist/jobs/main.js <tên-tác-vụ>

async function main(): Promise<void> {
  const name = process.argv[2];
  const job = name ? JOBS[name] : undefined;
  if (!job) {
    console.error(`Tác vụ không hợp lệ. Chọn một trong: ${Object.keys(JOBS).join(', ')}`);
    process.exit(64);
  }
  const cfg = loadConfig();
  const prisma = new PrismaClient();
  const started = Date.now();
  try {
    const result = await job(prisma, cfg);
    console.log(JSON.stringify({ job: name, ok: true, ms: Date.now() - started, result: toWire(result) }));
  } catch (e) {
    console.error(JSON.stringify({ job: name, ok: false, error: (e as Error).message }));
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void main();
