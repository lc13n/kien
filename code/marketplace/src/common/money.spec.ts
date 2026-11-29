import { allocateProRata, applyRate, compareRates, parseRate } from './money';

describe('money', () => {
  it('parseRate đọc tỉ lệ thập phân chính xác', () => {
    expect(parseRate('0.05')).toEqual({ num: 5n, den: 100n });
    expect(parseRate('0.0200')).toEqual({ num: 200n, den: 10000n });
    expect(parseRate('1')).toEqual({ num: 1n, den: 1n });
  });

  it('applyRate làm tròn ROUND_HALF_UP đúng một lần', () => {
    expect(applyRate(1000n, '0.05')).toBe(50n);
    expect(applyRate(10n, '0.05')).toBe(1n); // 0.5 → 1
    expect(applyRate(9n, '0.05')).toBe(0n); // 0.45 → 0
    expect(applyRate(30n, '0.05')).toBe(2n); // 1.5 → 2
    expect(applyRate(129_000n, '0.0800')).toBe(10_320n);
    expect(applyRate(123_456_789n, '0.0333')).toBe(4_111_111n); // 4111111.0737
  });

  it('compareRates', () => {
    expect(compareRates('0.3', '0.30')).toBe(0);
    expect(compareRates('0.31', '0.3')).toBe(1);
    expect(compareRates('0.1', '0.25')).toBe(-1);
  });

  describe('allocateProRata', () => {
    it('tổng phân bổ luôn bằng đúng mức giảm, phần dư dồn vào phần tử cuối', () => {
      expect(allocateProRata(100n, [100n, 100n, 100n])).toEqual([33n, 33n, 34n]);
      expect(allocateProRata(50_000n, [199_000n, 459_000n])).toEqual([15_121n, 34_879n]);
    });

    it('không phần tử nào nhận quá trọng số của nó', () => {
      const w = [1_000_000n, 3n];
      const out = allocateProRata(1_000_002n, w);
      expect(out.reduce((a, b) => a + b, 0n)).toBe(1_000_002n);
      out.forEach((v, i) => expect(v <= w[i]).toBe(true));
    });

    it('ngẫu nhiên: tổng khớp và không âm', () => {
      let seed = 42;
      const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
      for (let k = 0; k < 500; k++) {
        const w = Array.from({ length: 1 + Math.floor(rnd() * 6) }, () => BigInt(1 + Math.floor(rnd() * 2_000_000)));
        const W = w.reduce((a, b) => a + b, 0n);
        const total = BigInt(Math.floor(rnd() * Number(W)));
        const out = allocateProRata(total, w);
        expect(out.reduce((a, b) => a + b, 0n)).toBe(total);
        out.forEach((v, i) => {
          expect(v >= 0n).toBe(true);
          expect(v <= w[i]).toBe(true);
        });
      }
    });

    it('từ chối mức phân bổ vượt tổng trọng số', () => {
      expect(() => allocateProRata(11n, [5n, 5n])).toThrow();
    });
  });
});
