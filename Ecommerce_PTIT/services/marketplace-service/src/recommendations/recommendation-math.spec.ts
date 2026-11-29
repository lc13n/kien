import {
  computeBoughtTogether,
  fillWithTrending,
  hitRate,
  leaveLastOut,
  rankCandidates,
  reasonOf,
  shortName,
  similarStrength,
  type Candidate,
  type Purchase,
} from './recommendation-math';

const day = (n: number) => new Date(Date.UTC(2026, 9, 1) + n * 24 * 60 * 60 * 1000);
const buy = (buyerId: string, orderId: string, productId: string, at = day(0)): Purchase => ({
  buyerId,
  orderId,
  productId,
  at,
});
const opts = { gapDays: 14, minBuyers: 1, topK: 20 };

describe('computeBoughtTogether (REC-03)', () => {
  it('cùng một đơn thì tính là mua cùng, trả cả hai chiều', () => {
    const rows = computeBoughtTogether([buy('u1', 'o1', 'A'), buy('u1', 'o1', 'B')], opts);
    expect(rows).toEqual(
      expect.arrayContaining([
        { productId: 'A', relatedId: 'B', score: 1000, buyers: 1 },
        { productId: 'B', relatedId: 'A', score: 1000, buyers: 1 },
      ]),
    );
    expect(rows).toHaveLength(2);
  });

  it('hai đơn cách nhau trong hạn thì tính, quá hạn thì không', () => {
    const near = computeBoughtTogether(
      [buy('u1', 'o1', 'A', day(0)), buy('u1', 'o2', 'B', day(14))],
      opts,
    );
    expect(near).toHaveLength(2);
    const far = computeBoughtTogether(
      [buy('u1', 'o1', 'A', day(0)), buy('u1', 'o2', 'B', day(15))],
      opts,
    );
    expect(far).toEqual([]);
  });

  it('hai người khác nhau mua lẻ từng món thì không thành cặp', () => {
    expect(computeBoughtTogether([buy('u1', 'o1', 'A'), buy('u2', 'o2', 'B')], opts)).toEqual([]);
  });

  it('một người mua lặp lại nhiều lần chỉ tính một người cho mỗi cặp', () => {
    const rows = computeBoughtTogether(
      [
        buy('u1', 'o1', 'A'),
        buy('u1', 'o1', 'B'),
        buy('u1', 'o2', 'A', day(1)),
        buy('u1', 'o2', 'B', day(1)),
      ],
      opts,
    );
    expect(rows.find((r) => r.productId === 'A')).toMatchObject({ buyers: 1, score: 1000 });
  });

  it('bỏ cặp ít người mua chung hơn ngưỡng', () => {
    const purchases = [
      buy('u1', 'o1', 'A'),
      buy('u1', 'o1', 'B'),
      buy('u2', 'o2', 'A'),
      buy('u2', 'o2', 'C'),
      buy('u3', 'o3', 'A'),
      buy('u3', 'o3', 'C'),
    ];
    const rows = computeBoughtTogether(purchases, { ...opts, minBuyers: 2 });
    expect(rows.map((r) => `${r.productId}>${r.relatedId}`).sort()).toEqual(['A>C', 'C>A']);
  });

  it('món ai cũng mua bị giảm điểm so với món hay đi cùng nhau', () => {
    // Cáp (X) được mọi người mua; ốp (C) chỉ người mua điện thoại (P) mua
    const purchases = [
      ...['u1', 'u2', 'u3'].flatMap((u) => [
        buy(u, `${u}o`, 'P'),
        buy(u, `${u}o`, 'C'),
        buy(u, `${u}o`, 'X'),
      ]),
      ...['u4', 'u5', 'u6', 'u7', 'u8', 'u9'].map((u) => buy(u, `${u}o`, 'X')),
    ];
    const rows = computeBoughtTogether(purchases, opts).filter((r) => r.productId === 'P');
    expect(rows[0]).toMatchObject({ relatedId: 'C', score: 1000 });
    // 3 / căn(3 × 9) × 1000 ≈ 577
    expect(rows[1]).toMatchObject({ relatedId: 'X', score: 577 });
  });

  it('mỗi sản phẩm giữ tối đa topK cặp, điểm cao trước', () => {
    const purchases = ['B', 'C', 'D'].map((p) => buy('u1', 'o1', p)).concat(buy('u1', 'o1', 'A'));
    const rows = computeBoughtTogether(purchases, { ...opts, topK: 2 });
    expect(rows.filter((r) => r.productId === 'A')).toHaveLength(2);
  });
});

const cand = (productId: string, over: Partial<Candidate> = {}): Candidate => ({
  productId,
  categoryId: 'cat-1',
  shopId: 'shop-1',
  soldRecent: 0,
  sources: [{ signal: 'VIEWED', via: 'SIMILAR', signalName: 'iPhone 15', strength: 1 }],
  ...over,
});

describe('rankCandidates (REC-05)', () => {
  it('cộng điểm khi một món được tìm ra từ nhiều tín hiệu', () => {
    const ranked = rankCandidates(
      [
        cand('A'),
        cand('B'),
        cand('B', {
          sources: [
            { signal: 'CART', via: 'BOUGHT_TOGETHER', signalName: 'AirPods', strength: 0.5 },
          ],
        }),
      ],
      { limit: 10, perCategory: 10, exclude: new Set() },
    );
    expect(ranked.map((r) => r.productId)).toEqual(['B', 'A']);
    // B: 3 × 1 (xem) + 4 × 0,5 (giỏ) = 5; lý do lấy nguồn đóng góp nhiều nhất (xem, 3 điểm)
    expect(ranked[0]!.score).toBeCloseTo(5);
    expect(ranked[0]!.reason).toEqual({ type: 'VIEWED_SIMILAR', text: 'Vì bạn đã xem iPhone 15' });
  });

  it('bỏ món bị loại (đã mua, trong giỏ, đang là tín hiệu)', () => {
    const ranked = rankCandidates([cand('A'), cand('B')], {
      limit: 10,
      perCategory: 10,
      exclude: new Set(['A']),
    });
    expect(ranked.map((r) => r.productId)).toEqual(['B']);
  });

  it('lượt đầu giới hạn mỗi danh mục, thiếu thì lượt sau lấy tiếp', () => {
    const items = [
      cand('A1', { categoryId: 'phone' }),
      cand('A2', { categoryId: 'phone' }),
      cand('A3', { categoryId: 'phone' }),
      cand('B1', {
        categoryId: 'case',
        sources: [{ signal: 'VIEWED', via: 'SIMILAR', signalName: 'x', strength: 0.3 }],
      }),
    ];
    const capped = rankCandidates(items, { limit: 3, perCategory: 2, exclude: new Set() });
    expect(capped.map((r) => r.productId)).toEqual(['A1', 'A2', 'B1']);
    const relaxed = rankCandidates(items, { limit: 4, perCategory: 2, exclude: new Set() });
    expect(relaxed.map((r) => r.productId)).toEqual(['A1', 'A2', 'B1', 'A3']);
  });

  it('bằng điểm tín hiệu thì món bán chạy hơn đứng trước', () => {
    const ranked = rankCandidates([cand('A', { soldRecent: 1 }), cand('B', { soldRecent: 10 })], {
      limit: 10,
      perCategory: 10,
      exclude: new Set(),
    });
    expect(ranked.map((r) => r.productId)).toEqual(['B', 'A']);
  });

  it('không có ứng viên thì trả rỗng', () => {
    expect(rankCandidates([], { limit: 5, perCategory: 2, exclude: new Set() })).toEqual([]);
  });
});

describe('fillWithTrending', () => {
  it('bù bằng hàng bán chạy, bỏ món đã có và món bị loại', () => {
    const out = fillWithTrending(
      [{ productId: 'A', score: 3, reason: { type: 'VIEWED_SIMILAR', text: 'x' } }],
      ['A', 'B', 'C', 'D'],
      3,
      new Set(['B']),
    );
    expect(out.map((r) => r.productId)).toEqual(['A', 'C', 'D']);
    expect(out[1]!.reason).toEqual({ type: 'TRENDING', text: 'Đang bán chạy' });
  });
});

describe('lý do và độ mạnh', () => {
  it('viết lý do theo cách tìm ra', () => {
    const base = { signal: 'CART' as const, signalName: 'Điện thoại iPhone 15', strength: 1 };
    expect(reasonOf({ ...base, via: 'ACCESSORY' }).text).toBe('Phụ kiện cho iPhone 15');
    expect(reasonOf({ ...base, via: 'BOUGHT_TOGETHER' }).text).toBe('Thường mua cùng iPhone 15');
    expect(reasonOf({ ...base, via: 'SHOP', signalName: 'Galaxy Hub' }).type).toBe('FOLLOWED_SHOP');
    expect(reasonOf({ ...base, signal: 'LIKED', via: 'SIMILAR' }).type).toBe('LIKED_SIMILAR');
  });

  it('cắt tên dài', () => {
    expect(shortName('Laptop Asus Zenbook S 14 UX5406SA - PV140WS (Ultra 7 258V)')).toHaveLength(
      32,
    );
  });

  it('độ mạnh "tương tự" giảm theo độ lệch giá, thấp nhất 0,2', () => {
    expect(similarStrength(0, 100)).toBe(1);
    expect(similarStrength(50, 100)).toBeCloseTo(0.6);
    expect(similarStrength(100, 100)).toBeCloseTo(0.2);
    expect(similarStrength(500, 100)).toBe(0.2);
  });
});

describe('đo chất lượng (REC-06)', () => {
  it('giấu món mua sau cùng, đơn cuối không nằm trong dữ liệu học', () => {
    const purchases = [
      buy('u1', 'o1', 'P', day(0)),
      buy('u1', 'o2', 'C', day(3)),
      buy('u2', 'o3', 'P', day(0)),
      buy('u2', 'o3', 'C', day(0)),
      buy('u3', 'o4', 'P', day(0)),
    ];
    const { train, cases } = leaveLastOut(purchases);
    expect(cases).toEqual([{ buyerId: 'u1', history: ['P'], heldOut: 'C', daysSincePrevious: 3 }]);
    expect(train.some((p) => p.orderId === 'o2')).toBe(false);
    // u2 chỉ có một đơn, u3 chỉ có một món: giữ nguyên trong dữ liệu học
    expect(train.filter((p) => p.buyerId !== 'u1')).toHaveLength(3);
  });

  it('món cuối đã từng mua trước đó thì không đo người này', () => {
    const { cases } = leaveLastOut([buy('u1', 'o1', 'P', day(0)), buy('u1', 'o2', 'P', day(5))]);
    expect(cases).toEqual([]);
  });

  it('tính tỉ lệ trúng trong K gợi ý đầu', () => {
    const r = hitRate(
      [
        { heldOut: 'A', recommended: ['X', 'A'] },
        { heldOut: 'B', recommended: ['X', 'Y', 'B'] },
      ],
      2,
    );
    expect(r).toEqual({ users: 2, hits: 1, rate: 0.5 });
  });
});
