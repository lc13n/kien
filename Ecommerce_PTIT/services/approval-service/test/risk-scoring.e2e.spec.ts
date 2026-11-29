import { randomUUID } from 'node:crypto';
import type { AuthUser } from '@san/nest-common';
import type { OrderPlacedPayload, OrderRiskSignals } from '@san/shared';
import { OrderChecksService } from '../src/order-checks/order-checks.service';
import { createTestApp, describeDb, makeUser, resetDb, type TestApp } from './helpers';

const API = '/api/approval/v1';
/** Mã băm giả (64 ký tự hex) theo một nhãn dễ đọc */
const h = (label: string) =>
  label
    .padEnd(64, '0')
    .replace(/[^0-9a-f]/g, 'a')
    .slice(0, 64);

describeDb('Chấm điểm rủi ro chống gian lận (P7: RSK-02..05)', () => {
  let t: TestApp;
  const fin = makeUser('Tài Chính', ['FINANCE']);
  const owner = makeUser('Chủ Shop');
  const shopId = randomUUID();

  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.app.close());
  beforeEach(() => resetDb(t.prisma));

  const svc = () => t.app.get(OrderChecksService);
  const order = (
    by: AuthUser,
    opts: {
      total?: number;
      cod?: boolean;
      quantity?: number;
      risk?: Partial<OrderRiskSignals> | null;
      ownerId?: string;
    } = {},
  ): OrderPlacedPayload => {
    const total = opts.total ?? 500_000;
    return {
      orderId: randomUUID(),
      code: `261116${randomUUID().slice(0, 6).toUpperCase()}`,
      buyer: { userId: by.id, name: by.name, email: by.email },
      paymentMethod: opts.cod ? 'COD' : 'VNPAY',
      total,
      payBefore: opts.cod ? null : new Date(Date.now() + 15 * 60_000).toISOString(),
      shippingProvince: 'Hà Nội',
      placedAt: new Date().toISOString(),
      shopOrders: [
        {
          shopOrderId: randomUUID(),
          code: 'X-1',
          shopId,
          shopName: 'Táo Xanh',
          ownerId: opts.ownerId ?? owner.id,
          subtotal: total,
          shopDiscount: 0,
          platformDiscount: 0,
          shippingFee: 0,
          total,
          items: [{ name: 'iPhone 17', variant: '', price: total, quantity: opts.quantity ?? 1 }],
        },
      ],
      ...(opts.risk === null
        ? {}
        : {
            risk: {
              phoneHash: null,
              addressHash: null,
              deviceHash: null,
              platformVoucherCode: null,
              shops: [{ shopId, phoneHash: h('5h0p'), addressHash: h('5h0pa') }],
              ...opts.risk,
            },
          }),
    };
  };
  const placed = async (p: OrderPlacedPayload) => {
    await t.prisma.$transaction((tx) => svc().onPlaced(p, tx));
    return t.prisma.orderCheck.findUniqueOrThrow({ where: { orderId: p.orderId } });
  };
  const rules = (c: { rulesHit: unknown }) =>
    (c.rulesHit as Array<{ rule: string }>).map((r) => r.rule);
  /** Người mua đã có `n` đơn con hoàn tất (để luật "người mua mới" không chạm) */
  const withHistory = async (by: AuthUser, n = 1) => {
    for (let i = 0; i < n; i++) {
      const p = order(by, { risk: null });
      await placed(p);
      await backdate(p.orderId);
      await t.prisma.$transaction((tx) =>
        svc().onShopOrderCompleted(
          {
            orderId: p.orderId,
            shopOrderId: randomUUID(),
            completedBy: 'BUYER',
            completedAt: new Date().toISOString(),
          },
          tx,
        ),
      );
    }
  };
  /** Lùi ngày một hồ sơ: đơn lịch sử không bị tính là "đặt dồn dập" cùng đơn đang kiểm */
  async function backdate(orderId: string, days = 10) {
    await t.prisma.orderCheck.update({
      where: { orderId },
      data: { createdAt: new Date(Date.now() - days * 24 * 3600_000) },
    });
  }
  const get = (path: string) =>
    t
      .http()
      .get(`${API}${path}`)
      .set('Authorization', `Bearer ${t.token(fin)}`)
      .expect(200);

  it('đơn bình thường của người mua có lịch sử: 0 điểm, qua ngay', async () => {
    const buyer = makeUser('Người Mua');
    await withHistory(buyer);
    const c = await placed(order(buyer, { risk: { phoneHash: h('a1') } }));
    expect(c).toMatchObject({
      status: 'PASSED',
      riskScore: 0,
      highRisk: false,
      phoneHash: h('a1'),
    });
  });

  it('LINKED_ACCOUNTS: số điện thoại nhận dùng cho nhiều tài khoản; cộng NEW_BUYER thành chờ duyệt', async () => {
    const phone = h('b1');
    for (const name of ['Phụ Một', 'Phụ Hai']) {
      await placed(order(makeUser(name), { risk: { phoneHash: phone } }));
    }
    const third = makeUser('Phụ Ba');
    const c = await placed(
      order(third, { cod: true, total: 2_500_000, risk: { phoneHash: phone } }),
    );
    expect(rules(c)).toEqual(['LINKED_ACCOUNTS', 'NEW_BUYER']);
    expect(c).toMatchObject({ status: 'PENDING', riskScore: 50, highRisk: false });
    expect((c.rulesHit as Array<{ detail?: string }>)[0]!.detail).toBe(
      'Số điện thoại đã dùng cho 2 tài khoản khác trong 30 ngày',
    );

    // Chi tiết có danh sách tài khoản liên kết, email đã che
    const detail = await get(`/admin/order-checks/${c.id}`);
    expect(detail.body.riskLevel).toBe('MEDIUM');
    expect(detail.body.linkedAccounts).toHaveLength(2);
    expect(detail.body.linkedAccounts[0]).toMatchObject({ via: ['PHONE'], orders: 1 });
    expect(detail.body.linkedAccounts[0].email).toMatch(/^.{2}\*\*\*@/);
  });

  it('SELF_DEALING: số điện thoại nhận trùng shop, hoặc thiết bị chủ shop từng dùng', async () => {
    const buyer = makeUser('Tài Khoản Phụ');
    await withHistory(buyer);
    const byPhone = await placed(order(buyer, { risk: { phoneHash: h('5h0p') } }));
    expect(rules(byPhone)).toEqual(['SELF_DEALING']);
    expect(byPhone).toMatchObject({ status: 'PENDING', riskScore: 60 });

    // Chủ shop từng đặt hàng (shop khác) từ thiết bị D; tài khoản phụ đặt hàng shop mình cũng từ D
    const ownerOrder = order(owner, { ownerId: randomUUID(), risk: { deviceHash: h('d1') } });
    await placed(ownerOrder);
    await backdate(ownerOrder.orderId);
    await backdate(byPhone.orderId);
    const byDevice = await placed(order(buyer, { risk: { deviceHash: h('d1') } }));
    expect(byDevice.rulesHit).toEqual([
      {
        rule: 'SELF_DEALING',
        points: 60,
        detail: 'Người mua trùng thiết bị với shop "Táo Xanh" trong đơn',
      },
    ]);
  });

  it('RSK-03 + COD_FAIL_HISTORY: đếm giao thất bại qua sự kiện, đơn COD sau đó bị giữ', async () => {
    const buyer = makeUser('Hay Bom Hàng');
    await withHistory(buyer);
    for (let i = 0; i < 2; i++) {
      const p = order(buyer, { cod: true });
      await placed(p);
      await backdate(p.orderId);
      await t.prisma.$transaction((tx) =>
        svc().onShopOrderDeliveryFailed(
          {
            orderId: p.orderId,
            shopOrderId: randomUUID(),
            paymentMethod: 'COD',
            refundAmount: 0,
            failedAt: new Date().toISOString(),
          },
          tx,
        ),
      );
    }
    const c = await placed(order(buyer, { cod: true }));
    expect(rules(c)).toEqual(['COD_FAIL_HISTORY']);
    expect(c.status).toBe('PENDING');
    // Trả trước thì không chạm
    expect(rules(await placed(order(buyer)))).toEqual([]);
  });

  it('VOUCHER_REUSE và rủi ro cao: lên đầu hàng chờ, lọc được', async () => {
    const early = makeUser('Đơn Chờ Trước');
    const mediumCheck = await placed(order(early, { total: 10_000_000 })); // luật cứng, chờ trước
    const device = h('d2');
    await placed(
      order(makeUser('Acc Một'), { risk: { deviceHash: device, platformVoucherCode: 'SAN50K' } }),
    );
    // Acc Hai: mã voucher đã được Acc Một (cùng thiết bị) dùng → VOUCHER_REUSE 40, đủ ngưỡng chờ duyệt
    const accTwo = await placed(
      order(makeUser('Acc Hai'), { risk: { deviceHash: device, platformVoucherCode: 'SAN50K' } }),
    );
    expect(accTwo).toMatchObject({ riskScore: 40, highRisk: false, status: 'PENDING' });
    const c = await placed(
      order(makeUser('Acc Ba'), {
        total: 2_000_000,
        risk: { deviceHash: device, platformVoucherCode: 'SAN50K' },
      }),
    );
    // VOUCHER_REUSE 40 + LINKED_ACCOUNTS 30 + VELOCITY 25 (3 đơn cùng thiết bị trong 60 phút) + NEW_BUYER 20
    expect(rules(c)).toEqual(['VOUCHER_REUSE', 'LINKED_ACCOUNTS', 'VELOCITY', 'NEW_BUYER']);
    expect(c).toMatchObject({ riskScore: 115, highRisk: true, status: 'PENDING' });

    const list = await get('/admin/order-checks');
    // Rủi ro cao lên đầu, sau đó chờ lâu nhất trước
    expect(list.body.items.map((x: { id: string }) => x.id)).toEqual([
      c.id,
      mediumCheck.id,
      accTwo.id,
    ]);
    expect(list.body.items[0]).toMatchObject({ riskScore: 115, riskLevel: 'HIGH' });
    const high = await get('/admin/order-checks?highRisk=true');
    expect(high.body.items.map((x: { id: string }) => x.id)).toEqual([c.id]);
  });

  it('HIGH_RETURN và BULK_QTY từ lịch sử trả hàng và số lượng', async () => {
    const buyer = makeUser('Hay Trả Hàng');
    await withHistory(buyer, 5);
    const done = await t.prisma.orderCheck.findMany({ where: { buyerId: buyer.id }, take: 2 });
    for (const d of done) {
      await t.prisma.$transaction((tx) =>
        svc().onReturnResolved(
          {
            returnId: randomUUID(),
            code: 'X-TH',
            orderId: d.orderId,
            shopOrderId: randomUUID(),
            outcome: 'REFUND',
            refundAmount: 1,
            maxRefundAmount: 1,
            sellerBase: 1,
            platformCovers: false,
            bankAccount: null,
            resolvedAt: new Date().toISOString(),
          },
          tx,
        ),
      );
    }
    const c = await placed(order(buyer, { quantity: 6 }));
    // 2/5 = 40% > 30%
    expect(rules(c)).toEqual(['HIGH_RETURN', 'BULK_QTY']);
    expect(c).toMatchObject({ riskScore: 35, status: 'PASSED' });
  });

  it('sự kiện bản cũ (không có risk): chỉ chạy luật không cần tín hiệu, không lỗi', async () => {
    const c = await placed(order(makeUser('Bản Cũ'), { total: 3_000_000, risk: null }));
    expect(rules(c)).toEqual(['NEW_BUYER']);
    expect(c).toMatchObject({ phoneHash: null, deviceHash: null, status: 'PASSED' });
  });

  it('đổi điểm trong cấu hình áp cho đơn mới; điểm 0 tắt luật', async () => {
    const sys = makeUser('Quản Trị', ['SYSTEM']);
    await t
      .http()
      .put(`${API}/admin/settings/risk_points_new_buyer`)
      .set('Authorization', `Bearer ${t.token(sys)}`)
      .send({ value: 0, reason: 'Tắt luật người mua mới khi chạy khuyến mãi' })
      .expect(200);
    const c = await placed(order(makeUser('Khách Mới'), { total: 5_000_000 }));
    expect(rules(c)).toEqual([]);
    // Ngưỡng duyệt không được cao hơn ngưỡng rủi ro cao
    await t
      .http()
      .put(`${API}/admin/settings/risk_review_score`)
      .set('Authorization', `Bearer ${t.token(sys)}`)
      .send({ value: 90, reason: 'Thử' })
      .expect(400);
  });
});
