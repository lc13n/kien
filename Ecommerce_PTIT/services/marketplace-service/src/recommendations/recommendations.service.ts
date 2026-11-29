import { Injectable, Logger } from '@nestjs/common';
import { AppError, SettingsService, writeAudit, type AuthUser } from '@san/nest-common';
import { PrismaService } from '../prisma.service';
import { Prisma } from '../../generated/prisma';
import { PRODUCT_CARD_INCLUDE, toProductCard, type ProductCard } from '../catalog/catalog.service';
import { ratingTenthsSql } from '../reviews/rating';
import { MarketSetting } from '../settings';
import { TtlCache } from './ttl-cache';
import {
  computeBoughtTogether,
  fillWithTrending,
  rankCandidates,
  similarStrength,
  type Candidate,
  type Purchase,
  type Reason,
  type SignalType,
} from './recommendation-math';

/** Tham số của job tính lại (đọc từ bảng settings) */
export interface RebuildParams {
  soldDays: number;
  historyDays: number;
  gapDays: number;
  minBuyers: number;
}

export interface RebuildResult {
  /** Số sản phẩm có số bán gần đây thay đổi */
  soldRecentUpdated: number;
  /** Số lần mua được xét */
  purchases: number;
  /** Số cặp "mua cùng" đã ghi (tính cả hai chiều) */
  relations: number;
}

/** Mỗi sản phẩm giữ tối đa chừng này cặp "mua cùng" */
const RELATIONS_PER_PRODUCT = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Hàng đang bán được: sản phẩm ACTIVE của shop ACTIVE và còn biến thể bán được (bảng p, s) */
const SELLABLE = Prisma.sql`p.status = 'ACTIVE' AND s.status = 'ACTIVE' AND EXISTS (
  SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.active AND v.stock - v.reserved > 0)`;

/** Đơn con đã hoàn tất trong khoảng thời gian, chỉ tính món chưa trả hết (bảng oi, so) */
const COMPLETED_ITEM = Prisma.sql`so.status = 'COMPLETED' AND oi.quantity > oi.returned_quantity`;

/**
 * REC-01, REC-03: tính lại số bán gần đây và bảng "mua cùng". Dùng chung cho job đêm, nút admin và
 * script dữ liệu demo. Bảng product_relations được xóa và ghi lại trong một transaction, nên trang web không
 * bao giờ thấy bảng nửa cũ nửa mới.
 */
export async function rebuildRecommendations(
  prisma: PrismaService,
  params: RebuildParams,
  now = new Date(),
): Promise<RebuildResult> {
  const soldSince = new Date(now.getTime() - params.soldDays * DAY_MS);
  const soldRecentUpdated = await prisma.$executeRaw`
    UPDATE products p SET sold_recent = COALESCE(x.qty, 0)
    FROM products p2
    LEFT JOIN (
      SELECT oi.product_id, SUM(oi.quantity - oi.returned_quantity)::int AS qty
      FROM order_items oi JOIN shop_orders so ON so.id = oi.shop_order_id
      WHERE ${COMPLETED_ITEM} AND so.completed_at >= ${soldSince}
      GROUP BY oi.product_id
    ) x ON x.product_id = p2.id
    WHERE p.id = p2.id AND p.sold_recent <> COALESCE(x.qty, 0)`;

  const historySince = new Date(now.getTime() - params.historyDays * DAY_MS);
  const purchases = await prisma.$queryRaw<Purchase[]>`
    SELECT o.buyer_id AS "buyerId", o.id AS "orderId", oi.product_id AS "productId", o.created_at AS "at"
    FROM order_items oi
    JOIN shop_orders so ON so.id = oi.shop_order_id
    JOIN orders o ON o.id = so.order_id
    WHERE ${COMPLETED_ITEM} AND so.completed_at >= ${historySince}`;
  const rows = computeBoughtTogether(purchases, {
    gapDays: params.gapDays,
    minBuyers: params.minBuyers,
    topK: RELATIONS_PER_PRODUCT,
  });

  await prisma.$transaction(async (tx) => {
    await tx.productRelation.deleteMany({ where: { kind: 'BOUGHT_TOGETHER' } });
    for (let i = 0; i < rows.length; i += 1000) {
      await tx.productRelation.createMany({
        data: rows
          .slice(i, i + 1000)
          .map((r) => ({ ...r, kind: 'BOUGHT_TOGETHER' as const, updatedAt: now })),
      });
    }
  });
  return { soldRecentUpdated, purchases: purchases.length, relations: rows.length };
}

/** Ba hàng gợi ý của trang sản phẩm (REC-02, REC-03, REC-04) */
export interface ProductRecommendations {
  similar: ProductCard[];
  boughtTogether: ProductCard[];
  accessories: ProductCard[];
}

/** Một món gợi ý kèm lý do */
export interface RecommendedProduct {
  product: ProductCard;
  reason: Reason;
}

/** Trang chủ (REC-05): sản phẩm vừa xem và gợi ý hôm nay */
export interface HomeRecommendations {
  recentlyViewed: ProductCard[];
  items: RecommendedProduct[];
}

/** Một tín hiệu của người xem */
interface Signal {
  type: SignalType;
  productId: string;
}

/** Thông tin sản phẩm-tín hiệu cần để tìm ứng viên */
interface SignalProduct {
  id: string;
  name: string;
  shopId: string;
  categoryId: string;
  accessoryCategoryIds: string[];
}

interface CandidateRow {
  sourceId: string;
  id: string;
  categoryId: string;
  shopId: string;
  soldRecent: number;
  /** Độ lệch giá (tương tự) hoặc điểm (mua cùng) */
  value: number;
}

/** Số món mỗi hàng ở trang sản phẩm */
const ROW_SIZE = 12;
/** Ít hơn số này thì hàng "tương tự" nới ra cả danh mục (bỏ điều kiện giá) */
const SIMILAR_MIN = 6;
/** Số ứng viên lấy từ mỗi tín hiệu */
const PER_SIGNAL = 6;
/** Mỗi danh mục tối đa chừng này món ở lượt đầu của gợi ý hôm nay */
const PER_CATEGORY = 4;
/** Hàng bán chạy giữ trong bộ nhớ chừng này (Redis chỉ dành cho Socket.IO) */
const TRENDING_TTL_MS = 5 * 60 * 1000;
/**
 * Kết quả công khai (trang sản phẩm; trang chủ của khách chưa đăng nhập) giữ trong bộ nhớ chừng này: hàng vừa
 * ngừng bán có thể còn hiện tối đa 1 phút. Số mục tối đa để bộ nhớ không phình khi khách gửi đủ kiểu `seen`.
 */
const PUBLIC_CACHE_TTL_MS = 60 * 1000;
const PUBLIC_CACHE_MAX = 2000;
const TRENDING_SIZE = 60;
/** Số tín hiệu tối đa mỗi loại */
const SIGNALS_PER_TYPE = 20;
/** "Đã mua" tính trong chừng này ngày */
const PURCHASED_DAYS = 90;

/**
 * Hệ gợi ý sản phẩm (P7: REC-01 đến REC-05). Chỉ gợi ý hàng đang bán được. Mọi kết quả đều tính bằng SQL có
 * index ngay lúc đọc, trừ số bán gần đây và bảng "mua cùng" do job đêm tính sẵn.
 */
@Injectable()
export class RecommendationsService {
  private readonly logger = new Logger(RecommendationsService.name);
  private trending: { ids: string[]; at: number } | null = null;
  private readonly productCache = new TtlCache<ProductRecommendations>(
    PUBLIC_CACHE_TTL_MS,
    PUBLIC_CACHE_MAX,
  );
  private readonly guestHomeCache = new TtlCache<HomeRecommendations>(
    PUBLIC_CACHE_TTL_MS,
    PUBLIC_CACHE_MAX,
  );

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  /** Job đêm và nút admin: tính lại số bán gần đây và bảng "mua cùng" */
  async rebuild(now = new Date()): Promise<RebuildResult> {
    const s = await this.settings.values();
    const result = await rebuildRecommendations(
      this.prisma,
      {
        soldDays: s[MarketSetting.recSoldDays]!,
        historyDays: s[MarketSetting.recHistoryDays]!,
        gapDays: s[MarketSetting.recGapDays]!,
        minBuyers: s[MarketSetting.recMinBuyers]!,
      },
      now,
    );
    this.clearCaches();
    this.logger.log(
      `Tính lại gợi ý: ${result.purchases} lần mua, ${result.relations} cặp mua cùng, ${result.soldRecentUpdated} sản phẩm đổi số bán gần đây.`,
    );
    return result;
  }

  /** Bỏ mọi kết quả đang giữ (sau khi tính lại, hoặc khi test cần dữ liệu mới ngay) */
  clearCaches(): void {
    this.trending = null;
    this.productCache.clear();
    this.guestHomeCache.clear();
  }

  /** Admin bấm "Tính lại gợi ý" (ghi nhật ký) */
  async rebuildByAdmin(admin: AuthUser): Promise<RebuildResult> {
    const result = await this.rebuild();
    await this.prisma.$transaction((tx) =>
      writeAudit(tx, {
        actor: admin,
        action: 'REBUILD_RECOMMENDATIONS',
        targetType: 'RECOMMENDATIONS',
        targetId: 'BOUGHT_TOGETHER',
        after: { ...result },
      }),
    );
    return result;
  }

  /** Trang sản phẩm: tương tự, thường mua cùng, phụ kiện đi kèm */
  forProduct(productId: string): Promise<ProductRecommendations> {
    return this.productCache.get(productId, () => this.computeForProduct(productId));
  }

  private async computeForProduct(productId: string): Promise<ProductRecommendations> {
    const p = await this.prisma.product.findFirst({
      where: { id: productId, status: 'ACTIVE', shop: { status: 'ACTIVE' } },
      include: { category: { include: { parent: true } } },
    });
    if (!p) throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy sản phẩm.');
    const s = await this.settings.values();
    const [similar, together] = await Promise.all([
      this.similarIds(p, s[MarketSetting.recPricePercent]!),
      this.togetherIds(p.id),
    ]);
    const accessoryCats = p.category.accessoryCategoryIds.length
      ? p.category.accessoryCategoryIds
      : (p.category.parent?.accessoryCategoryIds ?? []);
    const accessories = await this.accessoryIds(accessoryCats, p.shopId, [p.id, ...together]);
    const [a, b, c] = await Promise.all([
      this.cards(similar),
      this.cards(together),
      this.cards(accessories),
    ]);
    return { similar: a, boughtTogether: b, accessories: c };
  }

  /**
   * Trang chủ: gợi ý hôm nay. `seen`: mã sản phẩm vừa xem (web lưu trong trình duyệt, mới nhất trước).
   * Khách chưa đăng nhập chỉ có tín hiệu "vừa xem"; không có tín hiệu nào thì toàn hàng bán chạy.
   */
  forHome(
    viewerId: string | undefined,
    seen: string[],
    limit: number,
  ): Promise<HomeRecommendations> {
    const seenIds = [...new Set(seen)].slice(0, SIGNALS_PER_TYPE);
    // Người đã đăng nhập có giỏ, tim, đơn riêng: luôn tính mới. Khách: cùng `seen` thì cùng kết quả
    if (viewerId) return this.computeForHome(viewerId, seenIds, limit);
    return this.guestHomeCache.get(`${limit}|${seenIds.join(',')}`, () =>
      this.computeForHome(undefined, seenIds, limit),
    );
  }

  private async computeForHome(
    viewerId: string | undefined,
    seenIds: string[],
    limit: number,
  ): Promise<HomeRecommendations> {
    const signals: Signal[] = seenIds.map((productId) => ({ type: 'VIEWED', productId }));
    let followedShops: string[] = [];
    if (viewerId) {
      const [cart, liked, purchased, follows] = await Promise.all([
        this.cartProductIds(viewerId),
        this.prisma.productLike.findMany({
          where: { userId: viewerId },
          orderBy: { createdAt: 'desc' },
          take: SIGNALS_PER_TYPE,
          select: { productId: true },
        }),
        this.purchasedProductIds(viewerId),
        this.prisma.shopFollow.findMany({
          where: { userId: viewerId },
          orderBy: { createdAt: 'desc' },
          take: SIGNALS_PER_TYPE,
          select: { shopId: true },
        }),
      ]);
      signals.push(
        ...cart.map((productId) => ({ type: 'CART' as const, productId })),
        ...liked.map((l) => ({ type: 'LIKED' as const, productId: l.productId })),
        ...purchased.map((productId) => ({ type: 'PURCHASED' as const, productId })),
      );
      followedShops = follows.map((f) => f.shopId);
    }
    const exclude = new Set(signals.map((x) => x.productId));
    const [items, recentlyViewed] = await Promise.all([
      this.recommend(signals, followedShops, exclude, limit),
      this.cards(seenIds, true),
    ]);
    return { recentlyViewed, items };
  }

  /** Giỏ hàng: món hay mua kèm và phụ kiện của các món trong giỏ */
  async forCart(viewerId: string, limit: number): Promise<RecommendedProduct[]> {
    const cart = await this.cartProductIds(viewerId);
    const signals = cart.map((productId) => ({ type: 'CART' as const, productId }));
    return this.recommend(signals, [], new Set(cart), limit);
  }

  // ----- tìm ứng viên -----

  /** Gom ứng viên từ các tín hiệu, chấm điểm, bù hàng bán chạy rồi dựng thẻ */
  private async recommend(
    signals: Signal[],
    followedShops: string[],
    exclude: Set<string>,
    limit: number,
  ): Promise<RecommendedProduct[]> {
    const meta = await this.signalProducts(signals.map((x) => x.productId));
    const typesOf = new Map<string, SignalType[]>();
    for (const x of signals) {
      if (!meta.has(x.productId)) continue;
      typesOf.set(x.productId, [...(typesOf.get(x.productId) ?? []), x.type]);
    }
    // Mỗi sản phẩm-tín hiệu tính theo loại mạnh nhất của nó (một món vừa xem vừa trong giỏ tính là "trong giỏ")
    const ORDER: SignalType[] = ['CART', 'VIEWED', 'LIKED', 'PURCHASED'];
    const strongest = new Map<string, SignalType>();
    for (const [id, types] of typesOf) {
      strongest.set(
        id,
        ORDER.find((t) => types.includes(t))!,
      );
    }
    const ofType = (...types: SignalType[]) =>
      [...strongest].filter(([, t]) => types.includes(t)).map(([id]) => id);

    const s = await this.settings.values();
    const pricePercent = s[MarketSetting.recPricePercent]!;
    const [similarRows, togetherRows, accessoryRows, shopRows, shops] = await Promise.all([
      this.similarCandidates(ofType('VIEWED', 'LIKED'), pricePercent),
      this.togetherCandidates([...strongest.keys()]),
      this.accessoryCandidates(ofType('CART', 'PURCHASED').map((id) => meta.get(id)!)),
      this.shopCandidates(followedShops),
      followedShops.length
        ? this.prisma.shop.findMany({
            where: { id: { in: followedShops } },
            select: { id: true, name: true },
          })
        : [],
    ]);
    const shopName = new Map(shops.map((x) => [x.id, x.name ?? '']));

    const candidates: Candidate[] = [];
    const add = (r: CandidateRow, source: Candidate['sources'][number]) =>
      candidates.push({
        productId: r.id,
        categoryId: r.categoryId,
        shopId: r.shopId,
        soldRecent: r.soldRecent,
        sources: [source],
      });
    for (const r of similarRows) {
      add(r, {
        signal: strongest.get(r.sourceId)!,
        via: 'SIMILAR',
        signalName: meta.get(r.sourceId)!.name,
        strength: similarStrength(r.value, pricePercent / 100),
      });
    }
    for (const r of togetherRows) {
      add(r, {
        signal: strongest.get(r.sourceId)!,
        via: 'BOUGHT_TOGETHER',
        signalName: meta.get(r.sourceId)!.name,
        strength: r.value / 1000,
      });
    }
    for (const r of accessoryRows) {
      const source = meta.get(r.sourceId)!;
      add(r, {
        signal: strongest.get(r.sourceId)!,
        via: 'ACCESSORY',
        signalName: source.name,
        // Phụ kiện cùng shop với món chính thường hợp nhau hơn (shop Apple bán phụ kiện Apple)
        strength: r.shopId === source.shopId ? 0.6 : 0.4,
      });
    }
    for (const r of shopRows) {
      add(r, {
        signal: 'FOLLOWED_SHOP',
        via: 'SHOP',
        signalName: shopName.get(r.sourceId) ?? '',
        strength: 0.5,
      });
    }

    const ranked = fillWithTrending(
      rankCandidates(candidates, { limit, perCategory: PER_CATEGORY, exclude }),
      await this.trendingIds(),
      limit,
      exclude,
    );
    const cards = await this.cards(ranked.map((r) => r.productId));
    const byId = new Map(cards.map((c) => [c.id, c]));
    return ranked
      .filter((r) => byId.has(r.productId))
      .map((r) => ({ product: byId.get(r.productId)!, reason: r.reason }));
  }

  /** REC-02: cùng danh mục, giá trong biên độ; gần giá trước (theo bậc 10%), rồi bán chạy, rồi sao */
  private async similarIds(
    p: { id: string; categoryId: string; minPrice: number },
    pricePercent: number,
  ): Promise<string[]> {
    const lo = Math.floor((p.minPrice * (100 - pricePercent)) / 100);
    const hi = Math.ceil((p.minPrice * (100 + pricePercent)) / 100);
    const price = Math.max(1, p.minPrice);
    const near = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT p.id FROM products p JOIN shops s ON s.id = p.shop_id
      WHERE ${SELLABLE} AND p.category_id = ${p.categoryId}::uuid AND p.id <> ${p.id}::uuid
        AND p.min_price BETWEEN ${lo}::int AND ${hi}::int
      ORDER BY round(abs(p.min_price - ${price}::int)::numeric * 10 / ${price}::int), p.sold_recent DESC,
        ${ratingTenthsSql} DESC NULLS LAST, p.sold_count DESC, p.created_at DESC
      LIMIT ${ROW_SIZE}`;
    const ids = near.map((r) => r.id);
    if (ids.length >= SIMILAR_MIN) return ids;
    const rest = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT p.id FROM products p JOIN shops s ON s.id = p.shop_id
      WHERE ${SELLABLE} AND p.category_id = ${p.categoryId}::uuid
        AND p.id <> ALL(${[p.id, ...ids]}::uuid[])
      ORDER BY p.sold_recent DESC, p.sold_count DESC, p.created_at DESC
      LIMIT ${ROW_SIZE - ids.length}`;
    return [...ids, ...rest.map((r) => r.id)];
  }

  /** REC-03: các món hay mua cùng một sản phẩm, điểm cao trước */
  private async togetherIds(productId: string): Promise<string[]> {
    const rows = await this.togetherCandidates([productId], ROW_SIZE);
    return rows.map((r) => r.id);
  }

  /** REC-04: hàng bán chạy trong các danh mục phụ kiện; cùng shop với món chính đứng trước */
  private async accessoryIds(
    categoryIds: string[],
    shopId: string,
    excludeIds: string[],
  ): Promise<string[]> {
    if (!categoryIds.length) return [];
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT p.id FROM products p JOIN shops s ON s.id = p.shop_id
      WHERE ${SELLABLE} AND p.category_id = ANY(${categoryIds}::uuid[])
        AND p.id <> ALL(${excludeIds}::uuid[])
      ORDER BY (p.shop_id = ${shopId}::uuid) DESC, p.sold_recent DESC, p.sold_count DESC, p.created_at DESC
      LIMIT ${ROW_SIZE}`;
    return rows.map((r) => r.id);
  }

  /** Hàng tương tự của nhiều tín hiệu cùng lúc (mỗi tín hiệu tối đa PER_SIGNAL món), value = độ lệch giá tương đối */
  private async similarCandidates(
    sourceIds: string[],
    pricePercent: number,
  ): Promise<CandidateRow[]> {
    if (!sourceIds.length) return [];
    const ratio = pricePercent / 100;
    return this.prisma.$queryRaw<CandidateRow[]>`
      SELECT src.id AS "sourceId", c.id, c.category_id AS "categoryId", c.shop_id AS "shopId",
        c.sold_recent AS "soldRecent", c.gap AS value
      FROM products src
      JOIN LATERAL (
        SELECT p.id, p.category_id, p.shop_id, p.sold_recent,
          abs(p.min_price - src.min_price)::float8 / greatest(src.min_price, 1) AS gap
        FROM products p JOIN shops s ON s.id = p.shop_id
        WHERE ${SELLABLE} AND p.category_id = src.category_id AND p.id <> src.id
          AND abs(p.min_price - src.min_price)::float8 <= ${ratio}::float8 * greatest(src.min_price, 1)
        ORDER BY gap, p.sold_recent DESC
        LIMIT ${PER_SIGNAL}
      ) c ON true
      WHERE src.id = ANY(${sourceIds}::uuid[])`;
  }

  /** Hàng mua cùng của nhiều tín hiệu cùng lúc, value = điểm 1–1000 */
  private async togetherCandidates(
    sourceIds: string[],
    perSource = PER_SIGNAL,
  ): Promise<CandidateRow[]> {
    if (!sourceIds.length) return [];
    return this.prisma.$queryRaw<CandidateRow[]>`
      SELECT src.id AS "sourceId", c.id, c.category_id AS "categoryId", c.shop_id AS "shopId",
        c.sold_recent AS "soldRecent", c.score AS value
      FROM unnest(${sourceIds}::uuid[]) AS src(id)
      JOIN LATERAL (
        SELECT p.id, p.category_id, p.shop_id, p.sold_recent, r.score
        FROM product_relations r
        JOIN products p ON p.id = r.related_id
        JOIN shops s ON s.id = p.shop_id
        WHERE r.product_id = src.id AND r.kind = 'BOUGHT_TOGETHER' AND ${SELLABLE}
        ORDER BY r.score DESC, r.buyers DESC
        LIMIT ${perSource}
      ) c ON true`;
  }

  /** Phụ kiện cho các món trong giỏ / đã mua: hàng bán chạy trong danh mục phụ kiện của từng món */
  private async accessoryCandidates(sources: SignalProduct[]): Promise<CandidateRow[]> {
    const withCats = sources.filter((x) => x.accessoryCategoryIds.length);
    if (!withCats.length) return [];
    const allCats = [...new Set(withCats.flatMap((x) => x.accessoryCategoryIds))];
    const rows = await this.prisma.$queryRaw<Omit<CandidateRow, 'sourceId' | 'value'>[]>`
      SELECT p.id, p.category_id AS "categoryId", p.shop_id AS "shopId", p.sold_recent AS "soldRecent"
      FROM products p JOIN shops s ON s.id = p.shop_id
      WHERE ${SELLABLE} AND p.category_id = ANY(${allCats}::uuid[])
      ORDER BY p.sold_recent DESC, p.sold_count DESC
      LIMIT 60`;
    const out: CandidateRow[] = [];
    for (const src of withCats) {
      const mine = rows.filter((r) => src.accessoryCategoryIds.includes(r.categoryId));
      // Cùng shop trước, rồi bán chạy (rows đã xếp theo bán chạy, sort giữ thứ tự khi bằng nhau)
      mine.sort((a, b) => Number(b.shopId === src.shopId) - Number(a.shopId === src.shopId));
      out.push(...mine.slice(0, PER_SIGNAL).map((r) => ({ ...r, sourceId: src.id, value: 0 })));
    }
    return out;
  }

  /** Hàng bán chạy của các shop đang theo dõi (mỗi shop 4 món) */
  private async shopCandidates(shopIds: string[]): Promise<CandidateRow[]> {
    if (!shopIds.length) return [];
    return this.prisma.$queryRaw<CandidateRow[]>`
      SELECT src.id AS "sourceId", c.id, c.category_id AS "categoryId", c.shop_id AS "shopId",
        c.sold_recent AS "soldRecent", 0 AS value
      FROM unnest(${shopIds}::uuid[]) AS src(id)
      JOIN LATERAL (
        SELECT p.id, p.category_id, p.shop_id, p.sold_recent
        FROM products p JOIN shops s ON s.id = p.shop_id
        WHERE p.shop_id = src.id AND ${SELLABLE}
        ORDER BY p.sold_recent DESC, p.created_at DESC
        LIMIT 4
      ) c ON true`;
  }

  // ----- dữ liệu của người xem -----

  /** Sản phẩm trong giỏ, món thêm gần nhất trước */
  private async cartProductIds(userId: string): Promise<string[]> {
    const items = await this.prisma.cartItem.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      take: SIGNALS_PER_TYPE,
      select: { variant: { select: { productId: true } } },
    });
    return [...new Set(items.map((i) => i.variant.productId))];
  }

  /** Sản phẩm đã đặt trong 90 ngày (trừ đơn con đã hủy), mới nhất trước */
  private async purchasedProductIds(userId: string): Promise<string[]> {
    const since = new Date(Date.now() - PURCHASED_DAYS * DAY_MS);
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT oi.product_id AS id
      FROM order_items oi
      JOIN shop_orders so ON so.id = oi.shop_order_id
      JOIN orders o ON o.id = so.order_id
      WHERE o.buyer_id = ${userId}::uuid AND o.created_at >= ${since} AND so.status <> 'CANCELLED'
      GROUP BY oi.product_id
      ORDER BY max(o.created_at) DESC
      LIMIT ${SIGNALS_PER_TYPE}`;
    return rows.map((r) => r.id);
  }

  /** Tên, shop, danh mục và danh mục phụ kiện (của nó, hoặc của danh mục cha) của các sản phẩm-tín hiệu */
  private async signalProducts(ids: string[]): Promise<Map<string, SignalProduct>> {
    if (!ids.length) return new Map();
    const rows = await this.prisma.product.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: {
        id: true,
        name: true,
        shopId: true,
        categoryId: true,
        category: {
          select: {
            accessoryCategoryIds: true,
            parent: { select: { accessoryCategoryIds: true } },
          },
        },
      },
    });
    return new Map(
      rows.map((r) => [
        r.id,
        {
          id: r.id,
          name: r.name,
          shopId: r.shopId,
          categoryId: r.categoryId,
          accessoryCategoryIds: r.category.accessoryCategoryIds.length
            ? r.category.accessoryCategoryIds
            : (r.category.parent?.accessoryCategoryIds ?? []),
        },
      ]),
    );
  }

  /** REC-01: hàng bán chạy gần đây (giữ trong bộ nhớ 5 phút) */
  private async trendingIds(): Promise<string[]> {
    if (this.trending && Date.now() - this.trending.at < TRENDING_TTL_MS) return this.trending.ids;
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT p.id FROM products p JOIN shops s ON s.id = p.shop_id
      WHERE ${SELLABLE}
      ORDER BY p.sold_recent DESC, p.sold_count DESC, p.created_at DESC
      LIMIT ${TRENDING_SIZE}`;
    this.trending = { ids: rows.map((r) => r.id), at: Date.now() };
    return this.trending.ids;
  }

  /**
   * Dựng thẻ theo đúng thứ tự mã, bỏ món không còn bán. `sellableOnly`: lọc lại hàng đang bán (cho danh sách mã
   * do web gửi lên, ví dụ sản phẩm vừa xem); các danh sách khác đã lọc trong SQL.
   */
  private async cards(ids: string[], sellableOnly = false): Promise<ProductCard[]> {
    if (!ids.length) return [];
    const products = await this.prisma.product.findMany({
      where: {
        id: { in: ids },
        ...(sellableOnly ? { status: 'ACTIVE' as const, shop: { status: 'ACTIVE' as const } } : {}),
      },
      include: PRODUCT_CARD_INCLUDE,
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    return ids.filter((id) => byId.has(id)).map((id) => toProductCard(byId.get(id)!));
  }
}
