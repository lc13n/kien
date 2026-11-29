/**
 * REC-06: đo chất lượng gợi ý bằng cách "giấu món mua sau cùng" (leave-last-out).
 * Với mỗi người mua có từ 2 đơn hoàn tất: giấu món của đơn cuối, cho bộ gợi ý đoán từ các món mua trước, đếm số
 * lần món bị giấu nằm trong 10 gợi ý đầu (Hit-rate@10). So với cách đơn giản nhất: luôn gợi ý 10 món bán chạy nhất.
 * Bộ gợi ý ở đây chạy trong bộ nhớ đúng cách service làm với tín hiệu "đã mua": thường mua cùng + phụ kiện đi kèm,
 * chấm bằng rankCandidates, bù bằng hàng bán chạy. Dữ liệu học không chứa đơn cuối của người được đo.
 *
 * Chạy: pnpm --filter @san/marketplace-service eval:recommendations (cần database đã có dữ liệu, ví dụ sau seed:demo).
 * Lưu ý khi trình bày: trên dữ liệu demo, con số chỉ chứng minh thuật toán tìm lại được quy luật đã cài vào dữ liệu.
 */
import '../env';
import { PrismaService } from '../prisma.service';
import {
  computeBoughtTogether,
  fillWithTrending,
  hitRate,
  leaveLastOut,
  rankCandidates,
  type Candidate,
  type Purchase,
} from '../recommendations/recommendation-math';
import { MARKET_SETTINGS, MarketSetting } from '../settings';

const K = 10;
const defaultOf = (key: string) => MARKET_SETTINGS.find((d) => d.key === key)!.defaultValue;

async function main() {
  const prisma = new PrismaService();
  try {
    const purchases = await prisma.$queryRaw<Purchase[]>`
      SELECT o.buyer_id AS "buyerId", o.id AS "orderId", oi.product_id AS "productId", o.created_at AS "at"
      FROM order_items oi
      JOIN shop_orders so ON so.id = oi.shop_order_id
      JOIN orders o ON o.id = so.order_id
      WHERE so.status = 'COMPLETED' AND oi.quantity > oi.returned_quantity`;
    const products = await prisma.product.findMany({
      select: {
        id: true,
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
    const meta = new Map(products.map((p) => [p.id, p]));
    const accessoriesOf = (id: string) => {
      const c = meta.get(id)?.category;
      if (!c) return [];
      return c.accessoryCategoryIds.length
        ? c.accessoryCategoryIds
        : (c.parent?.accessoryCategoryIds ?? []);
    };

    const { train, cases } = leaveLastOut(purchases);
    if (!cases.length) {
      console.log(
        'Chưa đủ dữ liệu: cần người mua có từ 2 đơn hoàn tất (chạy pnpm seed:demo trước).',
      );
      return;
    }

    // Học từ dữ liệu học: bảng "mua cùng" và số bán của từng món
    const relations = computeBoughtTogether(train, {
      gapDays: defaultOf(MarketSetting.recGapDays),
      minBuyers: defaultOf(MarketSetting.recMinBuyers),
      topK: 20,
    });
    const together = new Map<string, typeof relations>();
    for (const r of relations) together.set(r.productId, [...(together.get(r.productId) ?? []), r]);
    const sold = new Map<string, number>();
    for (const p of train) sold.set(p.productId, (sold.get(p.productId) ?? 0) + 1);
    const trending = [...sold.keys()].sort(
      (a, b) => sold.get(b)! - sold.get(a)! || a.localeCompare(b),
    );
    // Phụ kiện bán chạy theo từng danh mục
    const byCategory = new Map<string, string[]>();
    for (const id of trending) {
      const c = meta.get(id)?.categoryId;
      if (c) byCategory.set(c, [...(byCategory.get(c) ?? []), id]);
    }

    const candidate = (id: string, source: Candidate['sources'][number]): Candidate | null => {
      const m = meta.get(id);
      if (!m) return null;
      return {
        productId: id,
        categoryId: m.categoryId,
        shopId: m.shopId,
        soldRecent: sold.get(id) ?? 0,
        sources: [source],
      };
    };

    type Row = { heldOut: string; recommended: string[]; followUp: boolean };
    const gapDays = defaultOf(MarketSetting.recGapDays);
    const ours: Row[] = [];
    const baseline: Row[] = [];
    for (const c of cases) {
      const exclude = new Set(c.history);
      const candidates: Candidate[] = [];
      for (const h of c.history.slice(-20)) {
        for (const r of (together.get(h) ?? []).slice(0, 6)) {
          const x = candidate(r.relatedId, {
            signal: 'PURCHASED',
            via: 'BOUGHT_TOGETHER',
            signalName: '',
            strength: r.score / 1000,
          });
          if (x) candidates.push(x);
        }
        const shopId = meta.get(h)?.shopId;
        const acc = accessoriesOf(h)
          .flatMap((cat) => byCategory.get(cat) ?? [])
          .sort(
            (a, b) =>
              Number(meta.get(b)?.shopId === shopId) - Number(meta.get(a)?.shopId === shopId),
          )
          .slice(0, 6);
        for (const id of acc) {
          const x = candidate(id, {
            signal: 'PURCHASED',
            via: 'ACCESSORY',
            signalName: '',
            strength: meta.get(id)?.shopId === shopId ? 0.6 : 0.4,
          });
          if (x) candidates.push(x);
        }
      }
      const ranked = fillWithTrending(
        rankCandidates(candidates, { limit: K, perCategory: 4, exclude }),
        trending,
        K,
        exclude,
      );
      const followUp = c.daysSincePrevious <= gapDays;
      ours.push({ heldOut: c.heldOut, recommended: ranked.map((r) => r.productId), followUp });
      baseline.push({
        heldOut: c.heldOut,
        recommended: trending.filter((id) => !exclude.has(id)).slice(0, K),
        followUp,
      });
    }

    const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
    const line = (label: string, rows: Row[]) => {
      const r = hitRate(rows, K);
      return `${label}: ${r.hits}/${r.users} = ${pct(r.rate)}`;
    };
    const report = (title: string, pick: (r: Row) => boolean) => {
      const a = ours.filter(pick);
      console.log(`\n${title} (${a.length} người)`);
      console.log(`  ${line(`Hit-rate@${K} bộ gợi ý (mua cùng + phụ kiện)`, a)}`);
      console.log(`  ${line(`Hit-rate@${K} chỉ hiện hàng bán chạy      `, baseline.filter(pick))}`);
    };
    console.log(
      `Dữ liệu: ${purchases.length} lần mua, ${new Set(purchases.map((p) => p.buyerId)).size} người mua.`,
    );
    report('Tất cả người có từ 2 đơn', () => true);
    report(`Đơn cuối mua tiếp trong ${gapDays} ngày sau đơn trước (đồ đi kèm)`, (r) => r.followUp);
    report(`Đơn cuối là lần mua sắm mới (cách hơn ${gapDays} ngày)`, (r) => !r.followUp);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
