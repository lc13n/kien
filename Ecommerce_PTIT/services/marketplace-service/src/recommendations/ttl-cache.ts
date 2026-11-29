/**
 * Bộ nhớ đệm nhỏ trong tiến trình, mỗi mục sống `ttlMs`, giữ tối đa `maxEntries` mục (đầy thì bỏ mục cũ nhất).
 * Dùng cho kết quả gợi ý công khai (giống nhau với mọi người xem) để trang chủ, trang sản phẩm không chạy lại
 * chục câu SQL mỗi lượt mở. Mỗi bản service giữ bộ nhớ riêng; dữ liệu cũ nhất là `ttlMs`.
 *
 * Lưu Promise thay vì kết quả: nhiều lượt cùng lúc hỏi một khóa chỉ chạy một lần tính (lỗi thì bỏ khỏi bộ nhớ).
 */
export class TtlCache<T> {
  private readonly entries = new Map<string, { value: Promise<T>; expiresAt: number }>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string, load: () => Promise<T>): Promise<T> {
    const t = this.now();
    const hit = this.entries.get(key);
    if (hit && hit.expiresAt > t) return hit.value;
    if (hit) this.entries.delete(key);

    const value = load();
    this.entries.set(key, { value, expiresAt: t + this.ttlMs });
    value.catch(() => {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
    });
    // Map giữ thứ tự thêm vào: mục đầu tiên là mục cũ nhất
    while (this.entries.size > this.maxEntries) {
      this.entries.delete(this.entries.keys().next().value!);
    }
    return value;
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}
