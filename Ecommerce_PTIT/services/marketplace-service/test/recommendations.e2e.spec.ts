import { randomUUID } from 'node:crypto';
import {
  createProduct,
  createShop,
  loadCategories,
  simpleBody,
  type TestUser,
} from './catalog-fixtures';
import {
  API,
  createTestApp,
  describeDb,
  loadSampleLocations,
  makeUser,
  PICKUP,
  resetDb,
  type TestApp,
} from './helpers';
import { RecommendationsService } from '../src/recommendations/recommendations.service';

const DAY = 24 * 60 * 60 * 1000;

describeDb('Gợi ý sản phẩm (P7: REC-01 đến REC-05)', () => {
  let t: TestApp;
  let cat: (slug: string) => string;
  let seller: TestUser;
  let otherSeller: TestUser;
  let admin: TestUser;
  /** Sản phẩm theo tên ngắn: mã sản phẩm và mã biến thể đầu */
  const p: Record<string, { id: string; variantId: string }> = {};
  let orderNo = 0;

  const auth = (u: TestUser) => ({ Authorization: `Bearer ${u.token}` });
  const make = async (
    owner: TestUser,
    key: string,
    slug: string,
    name: string,
    price: number,
    stock = 50,
  ) => {
    const body = await createProduct(
      t,
      owner,
      simpleBody(owner.id, cat(slug), { name, variants: [{ price, stock }] }),
    );
    p[key] = { id: body.id, variantId: body.variants[0]!.id };
  };

  /** Tạo thẳng một đơn tổng một shop đã hoàn tất (`daysAgo` ngày trước) gồm các món `keys` */
  const completedOrder = async (
    buyerId: string,
    keys: string[],
    daysAgo: number,
    status: 'COMPLETED' | 'CANCELLED' = 'COMPLETED',
  ) => {
    const at = new Date(Date.now() - daysAgo * DAY);
    const products = await t.prisma.product.findMany({
      where: { id: { in: keys.map((k) => p[k]!.id) } },
    });
    const code = `261116T${String(++orderNo).padStart(5, '0')}`;
    const subtotal = products.reduce((s, x) => s + x.minPrice, 0);
    await t.prisma.order.create({
      data: {
        code,
        buyerId,
        buyerName: 'Người mua thử',
        buyerEmail: 'mua@example.com',
        paymentMethod: 'COD',
        receiverName: 'Người mua thử',
        receiverPhone: '0912345678',
        provinceId: PICKUP.provinceId,
        districtId: PICKUP.districtId,
        wardCode: PICKUP.wardCode,
        address: 'Hà Nội',
        subtotal,
        shippingFee: 0,
        total: subtotal,
        paymentStatus: 'COD',
        checkStatus: 'PASSED',
        createdAt: at,
        shopOrders: {
          create: {
            code: `${code}-1`,
            shopId: products[0]!.shopId,
            shopName: 'Shop',
            status,
            subtotal,
            shippingFee: 0,
            shippingFeeSource: 'FIXED',
            total: subtotal,
            completedAt: status === 'COMPLETED' ? new Date(at.getTime() + DAY) : null,
            createdAt: at,
            items: {
              create: keys.map((k) => {
                const x = products.find((y) => y.id === p[k]!.id)!;
                return {
                  productId: x.id,
                  variantId: p[k]!.variantId,
                  productName: x.name,
                  variantName: '',
                  price: x.minPrice,
                  quantity: 1,
                  weight: x.weight,
                };
              }),
            },
          },
        },
      },
    });
  };

  const rebuild = () =>
    t.http().post(`${API}/admin/recommendations/rebuild`).set(auth(admin)).expect(200);
  const productRecs = async (key: string) =>
    (await t.http().get(`${API}/products/${p[key]!.id}/recommendations`).expect(200)).body as {
      similar: Array<{ id: string }>;
      boughtTogether: Array<{ id: string }>;
      accessories: Array<{ id: string }>;
    };
  const idsOf = (list: Array<{ id: string }>) => list.map((x) => x.id);

  beforeAll(async () => {
    t = await createTestApp();
    await loadSampleLocations(t);
    await resetDb(t.prisma);
    cat = await loadCategories(t);
    seller = makeUser('Nguyễn Văn An');
    otherSeller = makeUser('Trần Thị Bình');
    admin = makeUser('Quản Trị Viên', ['MODERATION']);
    await createShop(t, seller, 'ACTIVE', 'Shop Táo Xanh');
    await createShop(t, otherSeller, 'ACTIVE', 'Shop Điện Máy');

    await make(seller, 'ip15', 'iphone', 'Điện thoại iPhone 15', 20_000_000);
    await make(seller, 'ip16', 'iphone', 'Điện thoại iPhone 16', 22_000_000);
    await make(seller, 'ip17pm', 'iphone', 'Điện thoại iPhone 17 Pro Max', 40_000_000);
    await make(seller, 'ipOld', 'iphone', 'Điện thoại iPhone 13', 12_000_000, 0);
    await make(seller, 'case', 'op-lung', 'Ốp lưng iPhone MagSafe', 900_000);
    await make(seller, 'charger', 'sac-va-cap', 'Sạc nhanh Apple 20W', 500_000);
    await make(otherSeller, 'cable', 'sac-va-cap', 'Cáp sạc Type-C 1m', 100_000);
    await make(otherSeller, 'buds', 'tai-nghe', 'Tai nghe Galaxy Buds', 3_000_000);
    await make(otherSeller, 'speaker', 'loa', 'Loa JBL Go', 1_000_000);

    // Phụ kiện: Điện thoại (cấp 1) → Ốp lưng, Sạc và cáp
    await t
      .http()
      .patch(`${API}/admin/categories/${cat('dien-thoai')}`)
      .set(auth(admin))
      .send({ accessoryCategoryIds: [cat('op-lung'), cat('sac-va-cap')] })
      .expect(200);

    // Lịch sử mua: 3 người mua iPhone 15 kèm ốp (cùng đơn hoặc vài ngày sau), 1 người mua cáp lẻ
    const [b1, b2, b3, b4] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await completedOrder(b1, ['ip15', 'case'], 20);
    await completedOrder(b2, ['ip15'], 20);
    await completedOrder(b2, ['case'], 15);
    await completedOrder(b3, ['ip15', 'case', 'charger'], 5);
    await completedOrder(b4, ['cable'], 5);
    // Ngoài khoảng 180 ngày và đơn đã hủy: không được tính
    await completedOrder(b4, ['ip15', 'speaker'], 300);
    await completedOrder(randomUUID(), ['ip15', 'speaker'], 3, 'CANCELLED');
    await completedOrder(b1, ['ip15', 'speaker'], 400);
    await rebuild();
  });

  // Kết quả công khai được giữ 1 phút (ca riêng bên dưới kiểm); các ca khác cần dữ liệu mới ngay
  beforeEach(() => t.app.get(RecommendationsService).clearCaches());

  afterAll(async () => {
    await t.app.close();
  });

  describe('REC-01 bán chạy gần đây', () => {
    it('đếm số bán 30 ngày của đơn hoàn tất, bỏ đơn hủy', async () => {
      const rows = await t.prisma.product.findMany({
        where: { id: { in: [p.ip15!.id, p.case!.id, p.speaker!.id] } },
      });
      const sold = Object.fromEntries(rows.map((r) => [r.id, r.soldRecent]));
      expect(sold[p.ip15!.id]).toBe(3);
      expect(sold[p.case!.id]).toBe(3);
      expect(sold[p.speaker!.id]).toBe(0);
    });

    it('sắp xếp "Bán chạy" dùng số bán gần đây', async () => {
      const res = await t
        .http()
        .get(`${API}/products`)
        .query({ sort: 'best_selling', pageSize: 3 })
        .expect(200);
      expect(idsOf(res.body.items).slice(0, 2).sort()).toEqual([p.ip15!.id, p.case!.id].sort());
    });
  });

  describe('REC-02 sản phẩm tương tự', () => {
    it('cùng danh mục, giá gần trước; nới ra cả danh mục khi thiếu, bỏ hàng hết', async () => {
      const recs = await productRecs('ip15');
      // iPhone 16 trong biên độ 30% đứng đầu; iPhone 17 Pro Max ngoài biên độ được thêm khi nới; iPhone 13 hết hàng
      expect(idsOf(recs.similar)).toEqual([p.ip16!.id, p.ip17pm!.id]);
    });

    it('sản phẩm không còn bán → 404', async () => {
      await t.http().get(`${API}/products/${randomUUID()}/recommendations`).expect(404);
    });
  });

  describe('REC-03 thường được mua cùng', () => {
    it('ốp lưng (3 người mua cùng) có, sạc (1 người) dưới ngưỡng thì không', async () => {
      const recs = await productRecs('ip15');
      expect(idsOf(recs.boughtTogether)).toEqual([p.case!.id]);
      const pair = await t.prisma.productRelation.findFirst({
        where: { productId: p.ip15!.id, relatedId: p.case!.id },
      });
      expect(pair).toMatchObject({ buyers: 3, score: 1000 });
    });

    it('đơn ngoài khoảng lịch sử và đơn hủy không tạo cặp', async () => {
      expect(
        await t.prisma.productRelation.count({
          where: { productId: p.ip15!.id, relatedId: p.speaker!.id },
        }),
      ).toBe(0);
    });

    it('tính lại không tạo trùng; ghi nhật ký admin', async () => {
      const before = await t.prisma.productRelation.count();
      const res = await rebuild();
      expect(res.body).toMatchObject({ relations: before });
      expect(await t.prisma.productRelation.count()).toBe(before);
      expect(
        await t.prisma.auditLog.count({ where: { action: 'REBUILD_RECOMMENDATIONS' } }),
      ).toBeGreaterThan(0);
    });

    it('chỉ admin bộ quyền MODERATION được tính lại', async () => {
      await t.http().post(`${API}/admin/recommendations/rebuild`).set(auth(seller)).expect(403);
    });
  });

  describe('REC-04 phụ kiện đi kèm', () => {
    it('lấy từ danh mục cấp 1; cùng shop trước; bỏ món đã có ở hàng "mua cùng"', async () => {
      const recs = await productRecs('ip15');
      expect(idsOf(recs.accessories)).toEqual([p.charger!.id, p.cable!.id]);
    });

    it('danh mục chưa gắn phụ kiện thì hàng rỗng', async () => {
      expect((await productRecs('speaker')).accessories).toEqual([]);
    });

    it('phụ kiện phải là danh mục cấp 2 khác chính nó', async () => {
      const patch = (ids: string[]) =>
        t
          .http()
          .patch(`${API}/admin/categories/${cat('iphone')}`)
          .set(auth(admin))
          .send({ accessoryCategoryIds: ids });
      expect((await patch([cat('iphone')])).body.code).toBe('INVALID_ACCESSORY');
      expect((await patch([cat('phu-kien')])).body.code).toBe('INVALID_ACCESSORY');
      const ok = await patch([cat('tai-nghe')]).expect(200);
      expect(ok.body.accessoryCategoryIds).toEqual([cat('tai-nghe')]);
      // Danh mục cấp 2 đã gắn thì dùng của nó, không dùng của cấp 1
      expect(idsOf((await productRecs('ip15')).accessories)).toEqual([p.buds!.id]);
      await patch([]).expect(200);
    });
  });

  describe('REC-05 gợi ý hôm nay', () => {
    const home = (query: object = {}, user?: TestUser) => {
      const req = t.http().get(`${API}/recommendations/home`).query(query);
      return (user ? req.set(auth(user)) : req).expect(200);
    };

    it('khách chưa có tín hiệu: toàn hàng bán chạy', async () => {
      const res = await home({ limit: 3 });
      expect(res.body.recentlyViewed).toEqual([]);
      expect(res.body.items).toHaveLength(3);
      expect(
        res.body.items.every((x: { reason: { type: string } }) => x.reason.type === 'TRENDING'),
      ).toBe(true);
    });

    it('khách vừa xem iPhone 15: có hàng vừa xem, gợi ý kèm lý do, không gợi ý lại món vừa xem', async () => {
      const res = await home({ seen: `${p.ip15!.id},${p.speaker!.id}`, limit: 6 });
      expect(idsOf(res.body.recentlyViewed)).toEqual([p.ip15!.id, p.speaker!.id]);
      const items = res.body.items as Array<{
        product: { id: string };
        reason: { type: string; text: string };
      }>;
      const ids = items.map((x) => x.product.id);
      expect(ids).not.toContain(p.ip15!.id);
      expect(ids).not.toContain(p.speaker!.id);
      // Ốp lưng: 3 người mua cùng (độ mạnh 1) xếp trên iPhone 16: tương tự, lệch giá 10% (độ mạnh ≈ 0,73)
      expect(items[0]).toMatchObject({
        product: { id: p.case!.id },
        reason: { type: 'BOUGHT_TOGETHER', text: 'Thường mua cùng iPhone 15' },
      });
      expect(items[1]).toMatchObject({
        product: { id: p.ip16!.id },
        reason: { type: 'VIEWED_SIMILAR', text: 'Vì bạn đã xem iPhone 15' },
      });
    });

    it('người dùng có giỏ: gợi ý món mua kèm và phụ kiện, bỏ món đã trong giỏ', async () => {
      const buyer = makeUser('Lê Thị Cúc');
      await t.prisma.cartItem.create({
        data: { userId: buyer.id, variantId: p.ip15!.variantId, quantity: 1 },
      });
      const res = await t.http().get(`${API}/recommendations/cart`).set(auth(buyer)).expect(200);
      const items = res.body as Array<{ product: { id: string }; reason: { type: string } }>;
      expect(items[0]).toMatchObject({
        product: { id: p.case!.id },
        reason: { type: 'BOUGHT_TOGETHER' },
      });
      expect(items.find((x) => x.product.id === p.charger!.id)?.reason.type).toBe('ACCESSORY');
      expect(items.map((x) => x.product.id)).not.toContain(p.ip15!.id);
    });

    it('theo dõi shop: có gợi ý từ shop đó', async () => {
      const buyer = makeUser('Phạm Văn Dũng');
      const shop = await t.prisma.shop.findFirst({ where: { ownerId: otherSeller.id } });
      await t.prisma.shopFollow.create({ data: { userId: buyer.id, shopId: shop!.id } });
      const res = await home({ limit: 24 }, buyer);
      const fromShop = (res.body.items as Array<{ reason: { type: string; text: string } }>).filter(
        (x) => x.reason.type === 'FOLLOWED_SHOP',
      );
      expect(fromShop.length).toBeGreaterThan(0);
      expect(fromShop[0]!.reason.text).toBe('Từ shop bạn theo dõi: Shop Điện Máy');
    });

    it('kết quả công khai được giữ 1 phút; tính lại gợi ý thì bỏ kết quả cũ', async () => {
      const first = await home({ limit: 3 });
      const before = await productRecs('ip15');
      // Món bán chạy nhất ngừng bán: trong 1 phút khách vẫn thấy kết quả cũ (không chạy lại SQL)
      const top = first.body.items[0].product.id as string;
      await t.prisma.product.update({ where: { id: top }, data: { status: 'HIDDEN' } });
      try {
        expect((await home({ limit: 3 })).body).toEqual(first.body);
        expect(await productRecs('ip15')).toEqual(before);
        await rebuild();
        const after = await home({ limit: 3 });
        expect(
          idsOf(after.body.items.map((x: { product: { id: string } }) => x.product)),
        ).not.toContain(top);
      } finally {
        await t.prisma.product.update({ where: { id: top }, data: { status: 'ACTIVE' } });
        await rebuild();
      }
    });

    it('mã vừa xem sai hoặc quá 20 mã → VALIDATION_ERROR', async () => {
      await t.http().get(`${API}/recommendations/home`).query({ seen: 'abc' }).expect(400);
      const many = Array.from({ length: 21 }, () => randomUUID()).join(',');
      await t.http().get(`${API}/recommendations/home`).query({ seen: many }).expect(400);
    });

    it('giỏ hàng cần đăng nhập', async () => {
      await t.http().get(`${API}/recommendations/cart`).expect(401);
    });
  });
});
