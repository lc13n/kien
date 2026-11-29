/**
 * Dữ liệu DEMO cho hệ gợi ý (P7, chủ đồ án chốt 16/11/2026), gọi từ seed-demo.ts:
 * 1. Gắn danh mục phụ kiện đi kèm (REC-04) cho bộ danh mục mẫu, chỉ ở danh mục chưa gắn (giữ phần admin đã sửa).
 * 2. Tạo lịch sử mua GIẢ của 60 "Khách demo" (đơn COD đã hoàn tất trong 10–170 ngày qua) theo quy luật thật của
 *    người mua đồ điện tử: mua iPhone hay mua kèm ốp và sạc Apple, mua laptop hay mua kèm chuột... để "Thường được
 *    mua cùng" có thứ mà học. Đơn này chỉ nằm ở marketplace (không phát sự kiện, payment-service không biết), nên
 *    không có tiền seller; tên người mua ghi rõ "Khách demo". Chạy lại không tạo trùng.
 * 3. Chạy job tính lại gợi ý một lần.
 */
import type { SettingDefinition } from '@san/nest-common';
import { DEMO_SHOPS } from '@san/shared';
import type { PrismaService } from '../prisma.service';
import { rebuildRecommendations } from '../recommendations/recommendations.service';
import { MARKET_SETTINGS, MarketSetting } from '../settings';

const DAY = 24 * 60 * 60 * 1000;
const BUYERS = 60;

/** Mã người mua demo cố định để chạy lại biết đã tạo rồi */
export const demoBuyerId = (i: number) =>
  `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;

/** Danh mục (theo slug) → danh mục phụ kiện (theo slug) */
const ACCESSORIES: Record<string, string[]> = {
  'dien-thoai': ['op-lung', 'sac-va-cap', 'tai-nghe', 'sac-du-phong'],
  'may-tinh-bang': ['sac-va-cap', 'tai-nghe'],
  macbook: ['chuot-ban-phim', 'sac-va-cap'],
  laptop: ['chuot-ban-phim', 'man-hinh', 'sac-du-phong'],
  pc: ['chuot-ban-phim', 'man-hinh'],
  'man-hinh': ['chuot-ban-phim'],
  'may-choi-game': ['phu-kien-gaming', 'man-hinh'],
  'dong-ho-thong-minh': ['sac-va-cap', 'tai-nghe'],
  'am-thanh': ['sac-du-phong'],
};

/**
 * Quy luật mua: món chính lấy trong danh mục `anchor` (món bán chạy hay được chọn hơn), mỗi món kèm có xác suất
 * riêng (tìm theo một đoạn tên sản phẩm demo). `weight`: danh mục này hay được mua cỡ nào.
 */
const RULES: Array<{ anchor: string; weight: number; companions: Array<[string, number]> }> = [
  {
    anchor: 'iPhone',
    weight: 30,
    companions: [
      ['Ốp lưng Magnetic iPhone', 0.6],
      ['Sạc nhanh Apple', 0.55],
      ['AirPods Pro 3', 0.3],
      ['AirPods 4', 0.2],
      ['Apple Watch SE 3', 0.15],
    ],
  },
  {
    anchor: 'Samsung',
    weight: 22,
    companions: [
      ['Sạc nhanh Type-C PD 25W Samsung', 0.6],
      ['Galaxy Buds3 Pro', 0.3],
      ['Galaxy Buds3 FE', 0.25],
      ['Galaxy Watch8', 0.2],
      ['Anker', 0.25],
    ],
  },
  {
    anchor: 'Xiaomi',
    weight: 10,
    companions: [
      ['Anker', 0.45],
      ['Sạc nhanh Type-C PD 25W Samsung', 0.3],
      ['JBL Go 4', 0.2],
    ],
  },
  {
    anchor: 'OPPO',
    weight: 6,
    companions: [
      ['Anker', 0.45],
      ['JBL Go 4', 0.25],
    ],
  },
  {
    anchor: 'MacBook',
    weight: 10,
    companions: [
      ['Magic Mouse', 0.55],
      ['Sạc nhanh Apple', 0.3],
      ['AirPods Pro 3', 0.25],
    ],
  },
  {
    anchor: 'Laptop Windows',
    weight: 9,
    companions: [
      ['MX Master 3S', 0.55],
      ['Anker', 0.2],
      ['LG UltraGear', 0.1],
    ],
  },
  {
    anchor: 'iPad',
    weight: 9,
    companions: [
      ['Sạc nhanh Apple', 0.5],
      ['AirPods 4', 0.3],
    ],
  },
  {
    anchor: 'Máy chơi game',
    weight: 8,
    companions: [
      ['DualSense', 0.6],
      ['Odyssey OLED', 0.15],
    ],
  },
  {
    anchor: 'PC',
    weight: 5,
    companions: [
      ['Magic Mouse', 0.6],
      ['AirPods 4', 0.2],
    ],
  },
  {
    anchor: 'Màn hình',
    weight: 5,
    companions: [
      ['MX Master 3S', 0.45],
      ['DualSense', 0.15],
    ],
  },
  { anchor: 'Loa', weight: 4, companions: [['Anker', 0.2]] },
  {
    anchor: 'Apple Watch',
    weight: 4,
    companions: [
      ['Sạc nhanh Apple', 0.3],
      ['AirPods 4', 0.25],
    ],
  },
  { anchor: 'Đồng hồ Android', weight: 3, companions: [['Galaxy Buds3 FE', 0.3]] },
  {
    anchor: 'Máy tính bảng Android',
    weight: 4,
    companions: [
      ['Sạc nhanh Type-C PD 25W Samsung', 0.45],
      ['Galaxy Buds3 FE', 0.25],
    ],
  },
];

/** Số ngẫu nhiên có hạt giống cố định (mulberry32): chạy lại ra đúng bộ dữ liệu cũ */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickWeighted<T>(rand: () => number, items: T[], weight: (x: T) => number): T {
  const total = items.reduce((s, x) => s + weight(x), 0);
  let r = rand() * total;
  for (const x of items) {
    r -= weight(x);
    if (r <= 0) return x;
  }
  return items[items.length - 1]!;
}

/** Giá trị mặc định của một cấu hình (job trong seed chưa đọc bảng settings) */
const defaultOf = (key: string) =>
  MARKET_SETTINGS.find((d: SettingDefinition) => d.key === key)!.defaultValue;

export async function seedDemoRecommendations(prisma: PrismaService): Promise<void> {
  // 1. Danh mục phụ kiện
  const categories = await prisma.category.findMany();
  const bySlug = new Map(categories.map((c) => [c.slug, c]));
  let linked = 0;
  for (const [slug, accessorySlugs] of Object.entries(ACCESSORIES)) {
    const c = bySlug.get(slug);
    if (!c || c.accessoryCategoryIds.length) continue;
    const ids = accessorySlugs.map((s) => bySlug.get(s)?.id).filter((id): id is string => !!id);
    if (!ids.length) continue;
    await prisma.category.update({ where: { id: c.id }, data: { accessoryCategoryIds: ids } });
    linked++;
  }
  console.log(`Gợi ý: gắn danh mục phụ kiện cho ${linked} danh mục.`);

  // 2. Lịch sử mua giả
  const demoBuyers = Array.from({ length: BUYERS }, (_, i) => demoBuyerId(i));
  if (await prisma.order.findFirst({ where: { buyerId: { in: demoBuyers } } })) {
    console.log('Gợi ý: đã có lịch sử mua demo, bỏ qua.');
  } else {
    const made = await createDemoOrders(prisma, demoBuyers);
    console.log(
      `Gợi ý: tạo ${made.orders} đơn demo đã hoàn tất (${made.items} món) của ${BUYERS} khách demo.`,
    );
  }

  // 3. Tính lại gợi ý
  const result = await rebuildRecommendations(prisma, {
    soldDays: defaultOf(MarketSetting.recSoldDays),
    historyDays: defaultOf(MarketSetting.recHistoryDays),
    gapDays: defaultOf(MarketSetting.recGapDays),
    minBuyers: defaultOf(MarketSetting.recMinBuyers),
  });
  console.log(
    `Gợi ý: ${result.purchases} lần mua, ${result.relations} cặp "mua cùng", ${result.soldRecentUpdated} sản phẩm có số bán gần đây.`,
  );
}

async function createDemoOrders(
  prisma: PrismaService,
  buyers: string[],
): Promise<{ orders: number; items: number }> {
  const shopIds = Object.values(DEMO_SHOPS).map((s) => s.id);
  const products = await prisma.product.findMany({
    where: { shopId: { in: shopIds }, status: 'ACTIVE' },
    include: {
      category: true,
      shop: { select: { id: true, name: true } },
      variants: { where: { active: true }, orderBy: { sort: 'asc' }, take: 1 },
      images: { orderBy: { sort: 'asc' }, take: 1 },
    },
  });
  const sellable = products.filter((p) => p.variants.length > 0);
  if (!sellable.length) {
    console.log('Gợi ý: chưa có sản phẩm demo, bỏ qua lịch sử mua.');
    return { orders: 0, items: 0 };
  }
  const byName = (fragment: string) => sellable.find((p) => p.name.includes(fragment));
  const ward = await prisma.ward.findFirst({
    include: { district: true },
    orderBy: { code: 'asc' },
  });
  if (!ward)
    throw new Error(
      'Chưa có danh sách tỉnh/huyện/xã, chạy marketplace-service một lần rồi chạy lại.',
    );

  type Product = (typeof sellable)[number];
  /** Một đơn tổng sẽ tạo: các món và ngày đặt */
  const plans: Array<{ buyer: number; at: Date; items: Product[] }> = [];
  const rand = random(20261116);
  const now = Date.now();

  for (const [b] of buyers.entries()) {
    const sessions = 1 + Math.floor(rand() * 4);
    // Lần mua sắm gần nhất cách hôm nay 10–50 ngày (hoàn tất sau 5–9 ngày, nên luôn xong trước hôm nay); các lần
    // trước cách nhau 25–55 ngày như người mua thật, để hai lần mua sắm khác nhau không bị ghép thành "mua cùng"
    let daysAgo = 10 + rand() * 40;
    for (let s = 0; s < sessions && daysAgo <= 170; s++, daysAgo += 25 + rand() * 30) {
      const rule = pickWeighted(rand, RULES, (r) => r.weight);
      const pool = sellable.filter((p) => p.category.name === rule.anchor);
      if (!pool.length) continue;
      const anchor = pickWeighted(rand, pool, (p) => Math.sqrt(p.soldCount) + 1);
      const at = new Date(now - daysAgo * DAY);
      const first = [anchor];
      for (const [fragment, p] of rule.companions) {
        const companion = byName(fragment);
        if (!companion || rand() >= p) continue;
        if (rand() < 0.65) {
          first.push(companion);
        } else {
          // Mua sau 1–10 ngày, đơn riêng
          plans.push({
            buyer: b,
            at: new Date(at.getTime() + (1 + rand() * 9) * DAY),
            items: [companion],
          });
        }
      }
      plans.push({ buyer: b, at, items: first });
      // Nhiễu: thỉnh thoảng mua một món bất kỳ lúc khác, không liên quan
      if (rand() < 0.15) {
        const other = sellable[Math.floor(rand() * sellable.length)]!;
        plans.push({
          buyer: b,
          at: new Date(at.getTime() - (20 + rand() * 40) * DAY),
          items: [other],
        });
      }
    }
  }

  let orders = 0;
  let items = 0;
  plans.sort((x, y) => x.at.getTime() - y.at.getTime());
  for (const [index, plan] of plans.entries()) {
    if (plan.at.getTime() > now - 10 * DAY) plan.at = new Date(now - 10 * DAY);
    const yymmdd = plan.at.toISOString().slice(2, 10).replace(/-/g, '');
    const code = `${yymmdd}DM${index.toString(36).toUpperCase().padStart(4, '0')}`;
    const unique = [...new Map(plan.items.map((p) => [p.id, p])).values()];
    const shops = [...new Set(unique.map((p) => p.shopId))];
    const shipping = 30_000;
    const subtotalOf = (list: Product[]) => list.reduce((s, p) => s + p.variants[0]!.price, 0);
    const subtotal = subtotalOf(unique);
    const total = subtotal + shipping * shops.length;
    const n = plan.buyer + 1;
    const deliveredAt = new Date(plan.at.getTime() + (2 + (index % 3)) * DAY);
    const completedAt = new Date(deliveredAt.getTime() + (3 + (index % 4)) * DAY);
    await prisma.order.create({
      data: {
        code,
        buyerId: buyers[plan.buyer]!,
        buyerName: `Khách demo ${String(n).padStart(2, '0')}`,
        buyerEmail: `khach-demo-${n}@example.com`,
        paymentMethod: 'COD',
        receiverName: `Khách demo ${String(n).padStart(2, '0')}`,
        receiverPhone: `09000${String(n).padStart(5, '0')}`,
        provinceId: ward.district.provinceId,
        districtId: ward.districtId,
        wardCode: ward.code,
        address: 'Địa chỉ demo (dữ liệu giả cho hệ gợi ý)',
        subtotal,
        shippingFee: shipping * shops.length,
        total,
        paymentStatus: 'COD',
        checkStatus: 'PASSED',
        createdAt: plan.at,
        shopOrders: {
          create: shops.map((shopId, i) => {
            const mine = unique.filter((p) => p.shopId === shopId);
            const sub = subtotalOf(mine);
            return {
              code: `${code}-${i + 1}`,
              shopId,
              shopName: mine[0]!.shop.name ?? '',
              status: 'COMPLETED' as const,
              subtotal: sub,
              shippingFee: shipping,
              shippingFeeSource: 'FIXED' as const,
              total: sub + shipping,
              codAmount: sub + shipping,
              confirmedAt: plan.at,
              pickedAt: plan.at,
              deliveredAt,
              completedAt,
              createdAt: plan.at,
              items: {
                create: mine.map((p) => ({
                  productId: p.id,
                  variantId: p.variants[0]!.id,
                  productName: p.name,
                  variantName: [p.variants[0]!.option1Value, p.variants[0]!.option2Value]
                    .filter(Boolean)
                    .join(', '),
                  image: p.images[0]?.url ?? null,
                  price: p.variants[0]!.price,
                  originalPrice: p.variants[0]!.originalPrice,
                  quantity: 1,
                  weight: p.weight,
                })),
              },
            };
          }),
        },
      },
    });
    orders++;
    items += unique.length;
  }
  return { orders, items };
}
