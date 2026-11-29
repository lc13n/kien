import { TtlCache } from './ttl-cache';

describe('TtlCache (bộ nhớ đệm gợi ý)', () => {
  let now = 0;
  const clock = () => now;
  beforeEach(() => {
    now = 1_000;
  });

  it('trong hạn thì dùng lại, quá hạn thì tính lại', async () => {
    const cache = new TtlCache<number>(60_000, 10, clock);
    const load = jest.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(2);
    expect(await cache.get('a', load)).toBe(1);
    now += 59_999;
    expect(await cache.get('a', load)).toBe(1);
    now += 1;
    expect(await cache.get('a', load)).toBe(2);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('nhiều lượt cùng lúc chỉ tính một lần', async () => {
    const cache = new TtlCache<string>(1_000, 10, clock);
    const load = jest.fn().mockResolvedValue('x');
    const [a, b] = await Promise.all([cache.get('k', load), cache.get('k', load)]);
    expect([a, b]).toEqual(['x', 'x']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('lỗi thì không giữ, lần sau tính lại', async () => {
    const cache = new TtlCache<string>(1_000, 10, clock);
    await expect(cache.get('k', () => Promise.reject(new Error('db')))).rejects.toThrow('db');
    expect(cache.size).toBe(0);
    expect(await cache.get('k', () => Promise.resolve('ok'))).toBe('ok');
  });

  it('đầy thì bỏ mục cũ nhất; clear xóa hết', async () => {
    const cache = new TtlCache<string>(1_000, 2, clock);
    await cache.get('a', () => Promise.resolve('a'));
    await cache.get('b', () => Promise.resolve('b'));
    await cache.get('c', () => Promise.resolve('c'));
    expect(cache.size).toBe(2);
    const load = jest.fn().mockResolvedValue('a2');
    expect(await cache.get('a', load)).toBe('a2');
    cache.clear();
    expect(cache.size).toBe(0);
  });
});
