import { useEffect, useState, type RefObject } from 'react';

/**
 * true khi phần tử đã cuộn tới gần màn hình (cách `rootMargin`), và giữ true từ đó. Dùng để chỉ gọi API của khối
 * cuối trang khi người xem thật sự kéo xuống. Trình duyệt không có IntersectionObserver thì true ngay.
 */
export function useNearViewport(ref: RefObject<Element | null>, rootMargin = '600px'): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (near || !el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, rootMargin, near]);
  return near;
}
