import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/** So sánh thời gian hằng (thiết kế 7.7). Băm trước để hai vế luôn cùng độ dài. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a, 'utf8').digest();
  const hb = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Chữ ký HMAC-SHA256 trên toàn bộ tham số (thiết kế 3.9): sắp khóa theo bảng chữ cái,
 * nối "khóa=giá_trị" bằng "&", bỏ trường signature.
 */
export function signParams(params: Record<string, unknown>, secret: string): string {
  const canonical = Object.keys(params)
    .filter((k) => k !== 'signature' && params[k] !== undefined && params[k] !== null)
    .sort()
    .map((k) => `${k}=${String(params[k])}`)
    .join('&');
  return createHmac('sha256', secret).update(canonical, 'utf8').digest('hex');
}

export function verifyParams(params: Record<string, unknown>, secret: string): boolean {
  const sig = params.signature;
  if (typeof sig !== 'string') return false;
  return safeEqual(signParams(params, secret), sig);
}
