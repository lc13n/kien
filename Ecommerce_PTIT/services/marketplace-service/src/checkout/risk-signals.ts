import { createHmac } from 'node:crypto';

/**
 * Tín hiệu chống gian lận gửi kèm order.placed (P7, RSK-04). Chỉ gửi mã băm HMAC-SHA256 với khóa bí mật
 * `RISK_HASH_SECRET` (chỉ marketplace giữ), nên approval-service so được "hai đơn cùng số điện thoại" mà không
 * biết số điện thoại, và không ai đoán ngược được số từ mã băm nếu không có khóa.
 */

/** Số điện thoại về dạng 0xxxxxxxxx: bỏ ký tự không phải số, +84/84 đầu số thành 0. Rỗng → null */
export function normalizePhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('84') && digits.length >= 11) digits = `0${digits.slice(2)}`;
  return digits.length >= 9 ? digits : null;
}

/**
 * Địa chỉ để so sánh: mã phường/xã + phần chữ bỏ dấu tiếng Việt, viết thường, bỏ khoảng trắng và dấu câu.
 * "12 Nguyễn Trãi, P. Bến Thành" và "12 nguyen trai p ben thanh" ra cùng một chuỗi.
 */
export function normalizeAddress(
  wardCode: string | null | undefined,
  text: string | null | undefined,
): string | null {
  if (!wardCode || !text) return null;
  const plain = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return plain ? `${wardCode}|${plain}` : null;
}

/** Mã thiết bị web gửi lên: chỉ nhận chuỗi chữ số, chữ, gạch nối, 8–64 ký tự; sai thì bỏ qua (không lỗi) */
export function normalizeDeviceId(raw: string | string[] | undefined): string | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return null;
  const v = value.trim().toLowerCase();
  return /^[a-z0-9-]{8,64}$/.test(v) ? v : null;
}

/** Băm một giá trị đã chuẩn hóa; null giữ nguyên null */
export function riskHash(secret: string, kind: string, value: string | null): string | null {
  if (!value) return null;
  return createHmac('sha256', secret).update(`${kind}:${value}`).digest('hex');
}
