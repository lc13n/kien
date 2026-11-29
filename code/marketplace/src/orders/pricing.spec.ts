import { AppError } from '../common/errors';
import { priceOrder, settlementAmounts, type PricingItem, type PricingVoucher } from './pricing';

const A = 1; // gian hàng A
const B = 2; // gian hàng B

const items: PricingItem[] = [
  { productId: 11, sellerId: A, categoryId: 1, price: 199_000n, quantity: 2, commissionRate: '0.06' },
  { productId: 12, sellerId: A, categoryId: 4, price: 129_000n, quantity: 1, commissionRate: '0.08' },
  { productId: 21, sellerId: B, categoryId: 2, price: 690_000n, quantity: 1, commissionRate: '0.03' },
];

const base = { shippingFeePerSubOrder: 30_000n, feeRate: '0.02' };

function v(p: Partial<PricingVoucher>): PricingVoucher {
  return {
    id: 1, code: 'X', ownerType: 'platform', sellerId: null, discountType: 'fixed', discountValue: 0n,
    maxDiscount: null, minOrderValue: 0n, scopeType: 'platform', scopeId: null, ...p,
  };
}

describe('priceOrder', () => {
  it('tách đơn theo gian hàng, không voucher', () => {
    const r = priceOrder({ ...base, items, vouchers: [] });
    expect(r.subOrders.map((s) => s.sellerId)).toEqual([A, B]);
    const [a, b] = r.subOrders;
    expect(a.subtotal).toBe(527_000n);
    expect(b.subtotal).toBe(690_000n);
    // hoa hồng từng dòng: 398000×6% = 23880; 129000×8% = 10320
    expect(a.items.map((i) => i.commissionAmount)).toEqual([23_880n, 10_320n]);
    expect(r.total).toBe(527_000n + 690_000n + 60_000n);
  });

  it('mã gian hàng giảm giá trị người bán; mã sàn không giảm cơ sở của người bán', () => {
    const shopV = v({ id: 7, code: 'SHOPA20K', ownerType: 'seller', sellerId: A, discountValue: 20_000n, scopeType: 'shop', scopeId: A });
    const platV = v({ id: 9, code: 'SAN50K', discountValue: 50_000n, minOrderValue: 300_000n });
    const r = priceOrder({ ...base, items, vouchers: [shopV, platV] });
    const [a, b] = r.subOrders;

    expect(a.sellerDiscountAmount).toBe(20_000n);
    expect(a.sellerGoodsValue).toBe(507_000n);
    // mã sàn 50.000 phân bổ theo giá trị sau mã gian hàng: 507000 và 690000
    expect(a.platformSubsidyAmount + b.platformSubsidyAmount).toBe(50_000n);
    expect(a.platformSubsidyAmount).toBe(21_177n); // floor(50000×507000/1197000)
    expect(b.platformSubsidyAmount).toBe(28_823n); // phần dư dồn vào phần tử cuối
    // cơ sở người bán B không bị giảm bởi mã sàn
    expect(b.sellerGoodsValue).toBe(690_000n);
    expect(b.buyerPaidGoods).toBe(690_000n - 28_823n);

    // hoa hồng tính trên giá trị sau mã gian hàng, không trừ mã sàn
    const sellerAllocs = a.items.map((i) => i.sellerDiscountAlloc);
    expect(sellerAllocs.reduce((x, y) => x + y, 0n)).toBe(20_000n);
    expect(b.items[0].commissionAmount).toBe(20_700n);

    expect(r.total).toBe(527_000n + 690_000n - 20_000n - 50_000n + 60_000n);
    expect(r.voucherDiscounts.get(7)).toBe(20_000n);
    expect(r.voucherDiscounts.get(9)).toBe(50_000n);
  });

  it('mã phần trăm có trần', () => {
    const p = v({ id: 3, code: 'P10', discountType: 'percent', discountValue: 10n, maxDiscount: 100_000n });
    const r = priceOrder({ ...base, items, vouchers: [p] });
    expect(r.voucherDiscounts.get(3)).toBe(100_000n); // 10% của 1.217.000 = 121.700 → trần 100.000
  });

  it('mã theo danh mục chỉ áp cho dòng thuộc danh mục', () => {
    const c = v({ id: 4, code: 'CAT2', discountValue: 30_000n, scopeType: 'category', scopeId: 2 });
    const r = priceOrder({ ...base, items, vouchers: [c] });
    expect(r.subOrders[0].platformSubsidyAmount).toBe(0n);
    expect(r.subOrders[1].platformSubsidyAmount).toBe(30_000n);
  });

  it('từ chối mã không đạt đơn tối thiểu hoặc gian hàng không có trong giỏ', () => {
    const tooHigh = v({ id: 5, code: 'MIN', discountValue: 1n, minOrderValue: 5_000_000n });
    expect(() => priceOrder({ ...base, items, vouchers: [tooHigh] })).toThrow(AppError);
    const otherShop = v({ id: 6, code: 'S99', ownerType: 'seller', sellerId: 99, scopeType: 'shop', scopeId: 99, discountValue: 1n });
    expect(() => priceOrder({ ...base, items, vouchers: [otherShop] })).toThrow(AppError);
  });

  it('không cho hai mã sàn trong một đơn', () => {
    expect(() => priceOrder({ ...base, items, vouchers: [v({ id: 1 }), v({ id: 2 })] })).toThrow(AppError);
  });
});

describe('settlementAmounts', () => {
  it('người bán nhận bằng phép trừ, phí làm tròn một lần', () => {
    // seller_goods_value 507.000, hoa hồng 22.680 + 10.320 = 33.000; phí 2% = 10.140
    expect(settlementAmounts(507_000n, 33_000n, '0.02')).toEqual({ fee: 10_140n, payout: 463_860n });
  });
});
