import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Đọc .env (không thêm thư viện ngoài danh sách thiết kế) và trỏ mọi kết nối sang cơ sở dữ liệu kiểm thử. */
export function applyTestEnv(): void {
  const file = resolve(__dirname, '../.env');
  const src = existsSync(file) ? file : resolve(__dirname, '../.env.example');
  for (const line of readFileSync(src, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
  const testDb = process.env.TEST_DATABASE_URL;
  if (!testDb) throw new Error('Thiếu TEST_DATABASE_URL');
  process.env.DATABASE_URL = `${testDb}${testDb.includes('?') ? '&' : '?'}connection_limit=25`;
  process.env.REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/15';
  process.env.OUTBOX_FORWARDER_ENABLED = 'false';
  process.env.ERROR_CODES_PATH = resolve(__dirname, '../../shared/error-codes.json');
  process.env.JWT_PRIVATE_KEY_FILE = resolve(__dirname, '../../shared/keys/jwt_private.pem');
  process.env.JWT_PUBLIC_KEY_FILE = resolve(__dirname, '../../shared/keys/jwt_public.pem');
}
