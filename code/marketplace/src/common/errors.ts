import { readFileSync } from 'node:fs';

// Lỗi nghiệp vụ dùng mã trong shared/error-codes.json (thiết kế 7.6, CONSTRAINTS 4.3).

type CodeEntry = { http: number; message: string };
let registry: Record<string, CodeEntry> | null = null;

export function loadErrorCodes(path: string): void {
  const raw = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  registry = Object.fromEntries(Object.entries(raw).filter(([k]) => !k.startsWith('_'))) as Record<string, CodeEntry>;
}

export function lookupErrorCode(code: string): CodeEntry {
  const entry = registry?.[code];
  if (!entry) return { http: 500, message: 'Lỗi hệ thống' };
  return entry;
}

export class AppError extends Error {
  constructor(
    readonly code: string,
    readonly details: Record<string, unknown> = {},
    message?: string,
  ) {
    super(message ?? code);
  }
}

/** Ném bên trong $transaction để hủy giao dịch khi hết hàng (thiết kế 3.4). */
export class OutOfStockError extends AppError {
  constructor(productId: number) {
    super('OUT_OF_STOCK', { product_id: productId });
  }
}
