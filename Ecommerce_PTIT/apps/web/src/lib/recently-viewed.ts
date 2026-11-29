/**
 * Sản phẩm vừa xem (P7, REC-05; chủ đồ án chốt lưu trong trình duyệt, không thêm bảng): tối đa 20 mã, mới nhất
 * trước. Trình duyệt chặn lưu trữ (chế độ riêng tư, chặn dữ liệu trang) thì coi như chưa xem gì, trang vẫn chạy.
 */
const KEY = 'hk-recently-viewed';
const MAX = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const listeners = new Set<() => void>();

export function getRecentlyViewed(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(raw)
      ? raw.filter((x): x is string => typeof x === 'string' && UUID.test(x)).slice(0, MAX)
      : [];
  } catch {
    return [];
  }
}

/** Ghi nhận vừa xem một sản phẩm (đưa lên đầu danh sách) */
export function addRecentlyViewed(productId: string): void {
  if (!UUID.test(productId)) return;
  const next = [productId, ...getRecentlyViewed().filter((id) => id !== productId)].slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    return;
  }
  listeners.forEach((l) => l());
}

/** Xóa lịch sử vừa xem (nút "Xóa" ở khối Sản phẩm vừa xem) */
export function clearRecentlyViewed(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    return;
  }
  listeners.forEach((l) => l());
}

export function subscribeRecentlyViewed(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
