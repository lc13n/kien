import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { applyTestEnv } from './env';

// Dựng lại lược đồ kiểm thử từ đúng các tệp di trú (gồm cả tệp cấp quyền), không dùng db push.
export default async function globalSetup(): Promise<void> {
  applyTestEnv();
  execSync('npx prisma migrate reset --force --skip-seed --skip-generate', {
    cwd: resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL },
    stdio: 'inherit',
  });
}
