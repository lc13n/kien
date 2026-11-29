import { riskLevel, scoreOrder, type RiskConfig, type RiskContext } from './risk-rules';

const cfg: RiskConfig = {
  points: {
    SELF_DEALING: 60,
    COD_FAIL_HISTORY: 40,
    VOUCHER_REUSE: 40,
    LINKED_ACCOUNTS: 30,
    VELOCITY: 25,
    NEW_BUYER: 20,
    HIGH_RETURN: 20,
    BULK_QTY: 15,
  },
  codFailCount: 2,
  codFailDays: 90,
  linkedAccounts: 2,
  linkedDays: 30,
  velocityOrders: 3,
  velocityMinutes: 60,
  newBuyerAmount: 2_000_000,
  bulkQuantity: 5,
  returnPercent: 30,
  returnMinOrders: 5,
};

/** Người mua bình thường: đã có 3 đơn hoàn tất, không tín hiệu gì */
const clean: RiskContext = {
  paymentMethod: 'VNPAY',
  total: 1_000_000,
  maxLine: { name: 'Ốp lưng', quantity: 1 },
  completedOrders: 3,
  recentDeliveryFailed: 0,
  returnedOrders: 0,
  recentOrders: 1,
  linkedAccounts: { count: 0, via: [] },
  voucherReusedBy: null,
  selfDealing: null,
};
const rules = (ctx: Partial<RiskContext>, c: RiskConfig = cfg) =>
  scoreOrder({ ...clean, ...ctx }, c).hits.map((h) => h.rule);

describe('Chấm điểm rủi ro (RSK-02..04)', () => {
  it('đơn bình thường: 0 điểm, không chạm luật', () => {
    expect(scoreOrder(clean, cfg)).toEqual({ score: 0, hits: [] });
  });

  it('SELF_DEALING: trùng thông tin với shop', () => {
    const r = scoreOrder(
      { ...clean, selfDealing: { shopName: 'Táo Xanh', via: ['PHONE', 'DEVICE'] } },
      cfg,
    );
    expect(r).toEqual({
      score: 60,
      hits: [
        {
          rule: 'SELF_DEALING',
          points: 60,
          detail: 'Người mua trùng số điện thoại, thiết bị với shop "Táo Xanh" trong đơn',
        },
      ],
    });
  });

  it('COD_FAIL_HISTORY: chỉ đơn COD, từ ngưỡng số đơn giao thất bại', () => {
    expect(rules({ paymentMethod: 'COD', recentDeliveryFailed: 1 })).toEqual([]);
    expect(rules({ paymentMethod: 'COD', recentDeliveryFailed: 2 })).toEqual(['COD_FAIL_HISTORY']);
    expect(rules({ paymentMethod: 'VNPAY', recentDeliveryFailed: 5 })).toEqual([]);
  });

  it('VOUCHER_REUSE: có tài khoản khác cùng số điện thoại/thiết bị đã dùng mã', () => {
    expect(rules({ voucherReusedBy: { code: 'SAN50K', count: 0 } })).toEqual([]);
    const r = scoreOrder({ ...clean, voucherReusedBy: { code: 'SAN50K', count: 2 } }, cfg);
    expect(r.hits[0]!.detail).toBe(
      'Voucher sàn SAN50K đã được 2 tài khoản khác cùng số điện thoại/thiết bị dùng',
    );
  });

  it('LINKED_ACCOUNTS: từ ngưỡng số tài khoản khác', () => {
    expect(rules({ linkedAccounts: { count: 1, via: ['PHONE'] } })).toEqual([]);
    const r = scoreOrder({ ...clean, linkedAccounts: { count: 3, via: ['PHONE'] } }, cfg);
    expect(r.hits[0]).toEqual({
      rule: 'LINKED_ACCOUNTS',
      points: 30,
      detail: 'Số điện thoại đã dùng cho 3 tài khoản khác trong 30 ngày',
    });
  });

  it('VELOCITY: từ ngưỡng số đơn (tính cả đơn đang kiểm)', () => {
    expect(rules({ recentOrders: 2 })).toEqual([]);
    expect(rules({ recentOrders: 3 })).toEqual(['VELOCITY']);
  });

  it('NEW_BUYER: chưa có đơn hoàn tất và đơn từ mức tiền', () => {
    expect(rules({ completedOrders: 0, total: 1_999_999 })).toEqual([]);
    expect(rules({ completedOrders: 0, total: 2_000_000 })).toEqual(['NEW_BUYER']);
    expect(rules({ completedOrders: 1, total: 50_000_000 })).toEqual([]);
  });

  it('HIGH_RETURN: đủ số đơn tối thiểu và vượt tỉ lệ (đúng bằng tỉ lệ thì không chạm)', () => {
    expect(rules({ completedOrders: 4, returnedOrders: 4 })).toEqual([]);
    expect(rules({ completedOrders: 10, returnedOrders: 3 })).toEqual([]);
    expect(rules({ completedOrders: 10, returnedOrders: 4 })).toEqual(['HIGH_RETURN']);
  });

  it('BULK_QTY: một dòng hàng từ ngưỡng số lượng', () => {
    expect(rules({ maxLine: { name: 'iPhone 17', quantity: 4 } })).toEqual([]);
    expect(rules({ maxLine: { name: 'iPhone 17', quantity: 5 } })).toEqual(['BULK_QTY']);
  });

  it('cộng điểm nhiều luật, lý do nặng nhất đứng trước', () => {
    const r = scoreOrder(
      {
        ...clean,
        paymentMethod: 'COD',
        total: 2_500_000,
        completedOrders: 0,
        linkedAccounts: { count: 3, via: ['PHONE'] },
        voucherReusedBy: { code: 'SAN50K', count: 1 },
      },
      cfg,
    );
    expect(r.score).toBe(90);
    expect(r.hits.map((h) => h.rule)).toEqual(['VOUCHER_REUSE', 'LINKED_ACCOUNTS', 'NEW_BUYER']);
  });

  it('luật đặt điểm 0 là tắt, không hiện', () => {
    const off = { ...cfg, points: { ...cfg.points, VELOCITY: 0 } };
    expect(rules({ recentOrders: 10 }, off)).toEqual([]);
  });

  it('không có tín hiệu (sự kiện bản cũ) thì các luật cần tín hiệu không chạm', () => {
    expect(rules({ linkedAccounts: null, voucherReusedBy: null, selfDealing: null })).toEqual([]);
  });

  it('mức rủi ro theo hai ngưỡng', () => {
    expect(riskLevel(39, 40, 80)).toBe('LOW');
    expect(riskLevel(40, 40, 80)).toBe('MEDIUM');
    expect(riskLevel(80, 40, 80)).toBe('HIGH');
  });
});
