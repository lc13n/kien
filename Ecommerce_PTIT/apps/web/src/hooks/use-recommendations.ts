import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { API, api } from '@/lib/api';
import { useSession } from '@/lib/auth';
import type {
  HomeRecommendations,
  ProductRecommendations,
  RecommendedProduct,
} from '@/lib/catalog-types';
import { getRecentlyViewed, subscribeRecentlyViewed } from '@/lib/recently-viewed';

/** Mã sản phẩm vừa xem (lưu trong trình duyệt), tự cập nhật khi xem thêm */
export function useRecentlyViewedIds(): string[] {
  const raw = useSyncExternalStore(
    subscribeRecentlyViewed,
    () => getRecentlyViewed().join(','),
    () => '',
  );
  return raw ? raw.split(',') : [];
}

/** Trang sản phẩm: tương tự, thường mua cùng, phụ kiện đi kèm (REC-02..04) */
export function useProductRecommendations(productId: string) {
  return useQuery({
    queryKey: ['recommendations', 'product', productId],
    queryFn: () =>
      api<ProductRecommendations>(`${API.market}/products/${productId}/recommendations`),
    staleTime: 5 * 60_000,
  });
}

/**
 * Trang chủ: sản phẩm vừa xem và gợi ý hôm nay (REC-05). Đợi biết đã đăng nhập hay chưa rồi mới gọi.
 * `enabled` false: chưa gọi (khối còn ở xa dưới màn hình).
 */
export function useHomeRecommendations(limit = 20, enabled = true) {
  const session = useSession();
  const seen = useRecentlyViewedIds();
  const viewer = session.status === 'user' ? session.user.id : 'guest';
  return useQuery({
    queryKey: ['recommendations', 'home', viewer, seen.join(','), limit],
    queryFn: () =>
      api<HomeRecommendations>(`${API.market}/recommendations/home`, {
        query: { limit, ...(seen.length ? { seen: seen.join(',') } : {}) },
      }),
    enabled: enabled && session.status !== 'loading',
    // Bấm Xem thêm hoặc xem thêm sản phẩm: giữ danh sách cũ trong lúc tải danh sách mới
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
}

/**
 * Giỏ hàng: món hay mua kèm và phụ kiện cho các món trong giỏ. `cartKey` (mã các sản phẩm trong giỏ) đổi khi giỏ
 * đổi để tính lại; null khi giỏ chưa tải xong.
 */
export function useCartRecommendations(cartKey: string | null, limit = 10) {
  const session = useSession();
  return useQuery({
    queryKey: ['recommendations', 'cart', cartKey, limit],
    queryFn: () =>
      api<RecommendedProduct[]>(`${API.market}/recommendations/cart`, { query: { limit } }),
    enabled: session.status === 'user' && cartKey !== null,
    staleTime: 60_000,
  });
}
