// Tính tiền bằng bigint, số nguyên đồng (thiết kế 7.5, CONSTRAINTS mục 2).
// Không có phép tính tiền nào đi qua kiểu number.

/** Tỉ lệ thập phân dạng chuỗi ("0.05", "0.0200") → phân số tử/mẫu. */
export function parseRate(rate: string): { num: bigint; den: bigint } {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(rate.trim());
  if (!m) throw new Error(`Tỉ lệ không hợp lệ: ${rate}`);
  const frac = m[2] ?? '';
  const den = 10n ** BigInt(frac.length);
  return { num: BigInt(m[1]) * den + BigInt(frac || '0'), den };
}

/** a × num / den làm tròn ROUND_HALF_UP; chỉ nhận giá trị không âm. */
export function mulDivHalfUp(a: bigint, num: bigint, den: bigint): bigint {
  if (a < 0n || num < 0n || den <= 0n) throw new Error('mulDivHalfUp chỉ nhận giá trị không âm');
  return (a * num * 2n + den) / (2n * den);
}

/** làm_tròn(số_tiền × tỉ_lệ), làm tròn đúng một lần. */
export function applyRate(amount: bigint, rate: string): bigint {
  const { num, den } = parseRate(rate);
  return mulDivHalfUp(amount, num, den);
}

/** So sánh hai tỉ lệ dạng chuỗi: âm nếu a < b, 0 nếu bằng, dương nếu a > b. */
export function compareRates(a: string, b: string): number {
  const x = parseRate(a);
  const y = parseRate(b);
  const l = x.num * y.den;
  const r = y.num * x.den;
  return l < r ? -1 : l > r ? 1 : 0;
}

export function sum(values: bigint[]): bigint {
  return values.reduce((s, v) => s + v, 0n);
}

export function minBig(a: bigint, b: bigint): bigint {
  return a < b ? a : b;
}

/**
 * Phân bổ `total` theo tỉ lệ trọng số (đặc tả V5 mục 4.9.d, thiết kế 7.5):
 * mỗi phần tử trừ phần tử cuối nhận phần nguyên của tỉ lệ; phần dư do làm tròn dồn vào
 * phần tử đủ điều kiện cuối cùng để tổng phân bổ bằng đúng `total`.
 *
 * Lưu ý: CONSTRAINTS.md 2.4 (rút từ thiết kế V3) quy định phương pháp phần dư lớn nhất.
 * Thiết kế V4 và đặc tả V5 đổi thành dồn vào phần tử cuối — ở đây theo V4/V5.
 *
 * Thứ tự phần tử do phía gọi quyết định (luôn sắp theo định danh tăng dần).
 * Không phần tử nào nhận quá trọng số của chính nó.
 */
export function allocateProRata(total: bigint, weights: bigint[]): bigint[] {
  if (weights.length === 0) {
    if (total !== 0n) throw new Error('Không có đối tượng để phân bổ');
    return [];
  }
  if (total < 0n || weights.some((w) => w < 0n)) throw new Error('Phân bổ chỉ nhận giá trị không âm');
  const W = sum(weights);
  if (total > W) throw new Error('Mức phân bổ vượt tổng trọng số');
  if (W === 0n) return weights.map(() => 0n);

  const out = weights.map((w) => (total * w) / W);
  const last = weights.length - 1;
  out[last] = total - sum(out.slice(0, last));
  if (out[last] > weights[last]) {
    // Chỉ xảy ra khi phần tử cuối có trọng số rất nhỏ (vài đồng); chuyển phần tràn ngược lên các phần tử trước.
    let overflow = out[last] - weights[last];
    out[last] = weights[last];
    for (let i = last - 1; i >= 0 && overflow > 0n; i--) {
      const room = weights[i] - out[i];
      const take = minBig(room, overflow);
      out[i] += take;
      overflow -= take;
    }
  }
  return out;
}
