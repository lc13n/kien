import { useRef, useState } from 'react';
import { ProductCard, ProductCardSkeleton } from '@/components/catalog/product-card';
import { ProductRow, SectionTitle } from '@/components/home/home-sections';
import { useNearViewport } from '@/hooks/use-near-viewport';
import { useHomeRecommendations } from '@/hooks/use-recommendations';
import { clearRecentlyViewed } from '@/lib/recently-viewed';

/** Lần đầu hiện chừng này gợi ý, bấm "Xem thêm" thì hiện tới mức tối đa */
const FIRST = 20;
const MAX = 40;

/**
 * Cuối trang chủ (P7, REC-05; chủ đồ án chốt đặt dưới các khối đã chốt): "Sản phẩm vừa xem" (cuộn ngang, chỉ
 * hiện khi đã xem) và "Gợi ý hôm nay" (lưới, mỗi thẻ có dòng lý do). Lỗi thì ẩn hẳn, không làm hỏng trang chủ.
 * Chỉ gọi API khi người xem cuộn tới gần khối (nằm cuối trang, nhiều người không kéo tới).
 */
export function HomeRecommendations() {
  const [limit, setLimit] = useState(FIRST);
  const anchor = useRef<HTMLDivElement>(null);
  const near = useNearViewport(anchor);
  const q = useHomeRecommendations(limit, near);
  if (q.isError) return null;
  const recent = q.data?.recentlyViewed ?? [];
  const items = q.data?.items ?? [];
  const loading = q.isPending;

  return (
    <div ref={anchor}>
      {recent.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pt-8 md:pt-10">
          <div className="flex items-end justify-between gap-4">
            <div className="min-w-0 flex-1">
              <SectionTitle title="Sản phẩm vừa xem" />
            </div>
            <button
              type="button"
              onClick={clearRecentlyViewed}
              className="mb-4 shrink-0 text-xs font-medium text-ink/55 transition hover:text-navy md:mb-5"
            >
              Xóa lịch sử
            </button>
          </div>
          <ProductRow items={recent.slice(0, 10)} loading={false} variant="compact" />
        </section>
      )}

      {(loading || items.length > 0) && (
        <section className="mx-auto max-w-7xl px-4 pt-8 md:pt-10">
          <SectionTitle
            kicker="Dành riêng cho bạn"
            title="Gợi ý hôm nay"
            subtitle="Theo sản phẩm bạn đã xem, đã thích và giỏ hàng của bạn"
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5">
            {loading && items.length === 0
              ? Array.from({ length: 10 }, (_, i) => <ProductCardSkeleton key={i} />)
              : items.map((x) => (
                  <ProductCard
                    key={x.product.id}
                    product={x.product}
                    reason={x.reason.text}
                    className="h-full"
                  />
                ))}
          </div>
          {limit < MAX && items.length >= limit && (
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={() => setLimit(MAX)}
                disabled={q.isFetching}
                className="h-11 rounded-lg border border-navy bg-card px-8 text-sm font-semibold text-navy transition hover:bg-navy hover:text-white disabled:opacity-60"
              >
                {q.isFetching ? 'Đang tải…' : 'Xem thêm'}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
