/**
 * Phần tính toán thuần của hệ gợi ý (P7): không đụng database, nên test được đủ từng trường hợp.
 * recommendations.service.ts lấy dữ liệu bằng SQL rồi gọi các hàm ở đây; script đo chất lượng (REC-06) cũng dùng lại.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Một lần mua: một sản phẩm trong một đơn tổng của một người mua */
export interface Purchase {
  buyerId: string;
  orderId: string;
  productId: string;
  /** Lúc đặt đơn */
  at: Date;
}

/** Một cặp "thường được mua cùng" theo một chiều (product → related) */
export interface RelationRow {
  productId: string;
  relatedId: string;
  /** 1–1000 */
  score: number;
  /** Số người mua cả hai món */
  buyers: number;
}

export interface BoughtTogetherOptions {
  /** Hai lần mua ở hai đơn khác nhau cách nhau tối đa chừng này ngày thì vẫn tính là mua cùng */
  gapDays: number;
  /** Cặp có ít người mua chung hơn mức này thì bỏ */
  minBuyers: number;
  /** Mỗi sản phẩm giữ tối đa chừng này cặp điểm cao nhất */
  topK: number;
}

/**
 * REC-03: "Thường được mua cùng". Hai sản phẩm A, B được tính là mua cùng bởi một người khi người đó mua
 * cả hai trong cùng một đơn tổng, hoặc ở hai đơn cách nhau không quá `gapDays` ngày. Mỗi người chỉ tính
 * một lần cho mỗi cặp dù mua nhiều lần.
 *
 * Điểm = số người mua cả hai / căn(số người mua A × số người mua B) × 1000 (độ tương đồng cosine), làm tròn
 * số nguyên. Chia như vậy để món ai cũng mua (cáp sạc) không dính vào mọi sản phẩm. Trả cả hai chiều.
 */
export function computeBoughtTogether(
  purchases: Purchase[],
  opts: BoughtTogetherOptions,
): RelationRow[] {
  const gapMs = opts.gapDays * DAY_MS;
  const byBuyer = new Map<string, Purchase[]>();
  for (const p of purchases) {
    const list = byBuyer.get(p.buyerId);
    if (list) list.push(p);
    else byBuyer.set(p.buyerId, [p]);
  }

  /** Số người mua của từng sản phẩm */
  const buyersOf = new Map<string, number>();
  /** Số người mua chung của từng cặp, khóa "a|b" với a < b */
  const pairBuyers = new Map<string, number>();

  for (const list of byBuyer.values()) {
    for (const productId of new Set(list.map((p) => p.productId))) {
      buyersOf.set(productId, (buyersOf.get(productId) ?? 0) + 1);
    }
    // Các cặp của người này (mỗi cặp một lần)
    const pairs = new Set<string>();
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!;
        const b = list[j]!;
        if (a.productId === b.productId) continue;
        const together =
          a.orderId === b.orderId || Math.abs(a.at.getTime() - b.at.getTime()) <= gapMs;
        if (!together) continue;
        pairs.add(
          a.productId < b.productId
            ? `${a.productId}|${b.productId}`
            : `${b.productId}|${a.productId}`,
        );
      }
    }
    for (const key of pairs) pairBuyers.set(key, (pairBuyers.get(key) ?? 0) + 1);
  }

  const byProduct = new Map<string, RelationRow[]>();
  const push = (row: RelationRow) => {
    const list = byProduct.get(row.productId);
    if (list) list.push(row);
    else byProduct.set(row.productId, [row]);
  };
  for (const [key, together] of pairBuyers) {
    if (together < opts.minBuyers) continue;
    const [a, b] = key.split('|') as [string, string];
    const score = Math.max(
      1,
      Math.min(
        1000,
        Math.round((together / Math.sqrt(buyersOf.get(a)! * buyersOf.get(b)!)) * 1000),
      ),
    );
    push({ productId: a, relatedId: b, score, buyers: together });
    push({ productId: b, relatedId: a, score, buyers: together });
  }

  const rows: RelationRow[] = [];
  for (const list of byProduct.values()) {
    list.sort(
      (x, y) => y.score - x.score || y.buyers - x.buyers || x.relatedId.localeCompare(y.relatedId),
    );
    rows.push(...list.slice(0, opts.topK));
  }
  return rows;
}

/** Loại tín hiệu của người xem, theo thứ tự trọng số giảm dần */
export type SignalType = 'CART' | 'VIEWED' | 'LIKED' | 'PURCHASED' | 'FOLLOWED_SHOP';

/** Trọng số mặc định của từng loại tín hiệu (REC-05) */
export const SIGNAL_WEIGHTS: Record<SignalType, number> = {
  CART: 4,
  VIEWED: 3,
  LIKED: 3,
  PURCHASED: 2,
  FOLLOWED_SHOP: 1,
};

/** Cách một ứng viên được tìm ra từ một tín hiệu */
export type CandidateVia = 'SIMILAR' | 'BOUGHT_TOGETHER' | 'ACCESSORY' | 'SHOP';

/** Lý do hiện trên thẻ gợi ý */
export type ReasonType =
  | 'VIEWED_SIMILAR'
  | 'LIKED_SIMILAR'
  | 'BOUGHT_TOGETHER'
  | 'ACCESSORY'
  | 'FOLLOWED_SHOP'
  | 'TRENDING';

export interface Reason {
  type: ReasonType;
  /** Câu hiện trên thẻ, ví dụ "Vì bạn đã xem iPhone 15" */
  text: string;
}

/** Một lần một ứng viên được tìm ra từ một tín hiệu */
export interface CandidateSource {
  signal: SignalType;
  via: CandidateVia;
  /** Tên sản phẩm (hoặc shop) của tín hiệu, để viết lý do */
  signalName: string;
  /** Độ mạnh của quan hệ, 0–1 */
  strength: number;
}

export interface Candidate {
  productId: string;
  categoryId: string;
  shopId: string;
  soldRecent: number;
  sources: CandidateSource[];
}

export interface RankOptions {
  limit: number;
  /** Mỗi danh mục tối đa chừng này món ở lượt đầu (đủ thì lượt sau mới nới) */
  perCategory: number;
  /** Không gợi ý các món này (đã mua, đang trong giỏ, đang là tín hiệu) */
  exclude: Set<string>;
}

export interface Ranked {
  productId: string;
  score: number;
  reason: Reason;
}

/** Cắt tên dài cho vừa dòng lý do trên thẻ */
export function shortName(name: string, max = 32): string {
  const clean = name.replace(
    /^(Điện thoại|Máy tính bảng|Laptop|Tai nghe Bluetooth|Máy chơi game)\s+/i,
    '',
  );
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/** Viết lý do từ nguồn đóng góp nhiều điểm nhất */
export function reasonOf(source: CandidateSource): Reason {
  const name = shortName(source.signalName);
  if (source.via === 'SHOP')
    return { type: 'FOLLOWED_SHOP', text: `Từ shop bạn theo dõi: ${name}` };
  if (source.via === 'ACCESSORY') return { type: 'ACCESSORY', text: `Phụ kiện cho ${name}` };
  if (source.via === 'BOUGHT_TOGETHER')
    return { type: 'BOUGHT_TOGETHER', text: `Thường mua cùng ${name}` };
  if (source.signal === 'LIKED')
    return { type: 'LIKED_SIMILAR', text: `Giống ${name} bạn đã thích` };
  return { type: 'VIEWED_SIMILAR', text: `Vì bạn đã xem ${name}` };
}

/**
 * REC-05: chấm điểm và chọn gợi ý. Điểm một ứng viên = tổng (trọng số tín hiệu × độ mạnh quan hệ) của mọi
 * nguồn, cộng tối đa 0,5 theo mức bán chạy (so với món bán chạy nhất trong các ứng viên). Lý do lấy từ nguồn
 * đóng góp nhiều nhất. Lượt đầu giới hạn mỗi danh mục `perCategory` món cho danh sách đa dạng; chưa đủ thì
 * lượt sau lấy tiếp các món còn lại theo điểm.
 */
export function rankCandidates(candidates: Candidate[], opts: RankOptions): Ranked[] {
  const maxSold = Math.max(1, ...candidates.map((c) => c.soldRecent));
  // Gộp ứng viên trùng (một món được tìm ra từ nhiều tín hiệu)
  const merged = new Map<string, Candidate>();
  for (const c of candidates) {
    if (opts.exclude.has(c.productId)) continue;
    const have = merged.get(c.productId);
    if (have) have.sources.push(...c.sources);
    else merged.set(c.productId, { ...c, sources: [...c.sources] });
  }

  const scored = [...merged.values()]
    .filter((c) => c.sources.length > 0)
    .map((c) => {
      let best = c.sources[0]!;
      let bestPoints = -1;
      let score = 0;
      for (const s of c.sources) {
        const points = SIGNAL_WEIGHTS[s.signal] * Math.max(0, Math.min(1, s.strength));
        score += points;
        if (points > bestPoints) {
          bestPoints = points;
          best = s;
        }
      }
      score += 0.5 * (c.soldRecent / maxSold);
      return { c, score, reason: reasonOf(best) };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.c.soldRecent - a.c.soldRecent ||
        a.c.productId.localeCompare(b.c.productId),
    );

  const picked: Ranked[] = [];
  const taken = new Set<string>();
  const perCategory = new Map<string, number>();
  for (const s of scored) {
    if (picked.length >= opts.limit) break;
    const n = perCategory.get(s.c.categoryId) ?? 0;
    if (n >= opts.perCategory) continue;
    perCategory.set(s.c.categoryId, n + 1);
    taken.add(s.c.productId);
    picked.push({ productId: s.c.productId, score: s.score, reason: s.reason });
  }
  for (const s of scored) {
    if (picked.length >= opts.limit) break;
    if (taken.has(s.c.productId)) continue;
    taken.add(s.c.productId);
    picked.push({ productId: s.c.productId, score: s.score, reason: s.reason });
  }
  return picked;
}

/** Bù danh sách bằng hàng bán chạy (lý do "Đang bán chạy") cho tới đủ `limit`, bỏ các món đã có hoặc bị loại */
export function fillWithTrending(
  picked: Ranked[],
  trending: string[],
  limit: number,
  exclude: Set<string>,
): Ranked[] {
  const out = [...picked];
  const have = new Set(out.map((r) => r.productId));
  for (const id of trending) {
    if (out.length >= limit) break;
    if (have.has(id) || exclude.has(id)) continue;
    have.add(id);
    out.push({ productId: id, score: 0, reason: { type: 'TRENDING', text: 'Đang bán chạy' } });
  }
  return out;
}

/** Độ mạnh của "tương tự" theo độ lệch giá: cùng giá = 1, lệch đúng biên độ = 0,2 */
export function similarStrength(priceGap: number, maxGap: number): number {
  if (maxGap <= 0) return 0.2;
  return Math.max(0.2, 1 - (0.8 * Math.abs(priceGap)) / maxGap);
}

/** Một ca đo REC-06 */
export interface LeaveOutCase {
  buyerId: string;
  /** Các món đã mua trước đơn cuối */
  history: string[];
  /** Món bị giấu (thuộc đơn cuối) */
  heldOut: string;
  /**
   * Số ngày từ đơn trước tới đơn cuối. Nhỏ (ví dụ ≤ 14): mua tiếp đồ đi kèm, đúng việc của "mua cùng".
   * Lớn: thường là một lần mua sắm mới không liên quan, không bộ gợi ý nào đoán được từ lịch sử.
   */
  daysSincePrevious: number;
}

/** Kết quả đo REC-06 */
export interface HitRateResult {
  /** Số người mua được đo */
  users: number;
  /** Số người có món bị giấu nằm trong top K */
  hits: number;
  rate: number;
}

/**
 * REC-06: tách dữ liệu để đo. Với mỗi người mua có ít nhất 2 sản phẩm khác nhau: giấu sản phẩm mua sau cùng
 * (món đó chưa từng được người này mua trước đó), phần còn lại là lịch sử dùng để gợi ý. Cả đơn cuối của người
 * này bị loại khỏi dữ liệu học, để bộ gợi ý không "nhìn trộm" đáp án; đơn của người khác vẫn giữ (đó chính là
 * thứ bộ gợi ý học được).
 */
export function leaveLastOut(purchases: Purchase[]): {
  train: Purchase[];
  cases: LeaveOutCase[];
} {
  const byBuyer = new Map<string, Purchase[]>();
  for (const p of purchases) {
    const list = byBuyer.get(p.buyerId);
    if (list) list.push(p);
    else byBuyer.set(p.buyerId, [p]);
  }
  const train: Purchase[] = [];
  const cases: LeaveOutCase[] = [];
  for (const [buyerId, list] of byBuyer) {
    list.sort((a, b) => a.at.getTime() - b.at.getTime() || a.orderId.localeCompare(b.orderId));
    const last = list[list.length - 1]!;
    const lastOrder = list.filter((p) => p.orderId === last.orderId);
    const before = list.filter((p) => p.orderId !== last.orderId);
    const history = [...new Set(before.map((p) => p.productId))];
    const heldOut = lastOrder.map((p) => p.productId).find((id) => !history.includes(id));
    if (history.length === 0 || !heldOut) {
      train.push(...list);
      continue;
    }
    const previous = before[before.length - 1]!;
    const daysSincePrevious = (last.at.getTime() - previous.at.getTime()) / DAY_MS;
    cases.push({ buyerId, history, heldOut, daysSincePrevious });
    train.push(...before);
  }
  return { train, cases };
}

/** Tỉ lệ trúng: món bị giấu có nằm trong K gợi ý đầu không */
export function hitRate(
  cases: Array<{ heldOut: string; recommended: string[] }>,
  k: number,
): HitRateResult {
  const hits = cases.filter((c) => c.recommended.slice(0, k).includes(c.heldOut)).length;
  return { users: cases.length, hits, rate: cases.length ? hits / cases.length : 0 };
}
