import { AppError } from '../common/errors';
import { allocateProRata, applyRate, minBig, mulDivHalfUp, sum } from '../common/money';

// Tính toàn bộ giá trị tài chính của một đơn lúc đặt hàng (thiết kế 7.5, đặc tả 4.9 và 6.2).
// Hàm thuần, không đụng cơ sở dữ liệu. Chỉ Marketplace tính tiền (CONSTRAINTS 2.2).
//
//   seller_item_value  = giá × SL − seller_discount_alloc
//   commission (dòng)  = làm_tròn(seller_item_value × commission_rate_snapshot)
//   seller_goods_value = Σ seller_item_value
//   phí                = làm_tròn(seller_goods_value × fee_rate_snapshot)      ← tính lúc giải ngân
//   người_bán          = seller_goods_value − Σ commission − phí                ← phép trừ
//   buyer_paid_goods   = seller_goods_value − platform_subsidy
//   escrow_funding     = buyer_paid_goods + platform_subsidy = seller_goods_value

export interface PricingItem {
  productId: number;
  sellerId: number;
  categoryId: number;
  price: bigint;
  quantity: number;
  commissionRate: string;
}

export interface PricingVoucher {
  id: number;
  code: string;
  ownerType: 'platform' | 'seller';
  sellerId: number | null;
  discountType: 'percent' | 'fixed';
  discountValue: bigint;
  maxDiscount: bigint | null;
  minOrderValue: bigint;
  scopeType: 'platform' | 'shop' | 'category';
  scopeId: number | null;
}

export interface PricedItem extends PricingItem {
  lineTotal: bigint;
  sellerDiscountAlloc: bigint;
  platformDiscountAlloc: bigint;
  commissionAmount: bigint;
}

export interface PricedSubOrder {
  sellerId: number;
  items: PricedItem[];
  subtotal: bigint;
  sellerDiscountAmount: bigint;
  platformSubsidyAmount: bigint;
  shippingFee: bigint;
  feeRate: string;
  sellerGoodsValue: bigint;
  buyerPaidGoods: bigint;
  sellerVoucherId: number | null;
}

export interface PricingResult {
  subOrders: PricedSubOrder[];
  total: bigint;
  platformVoucherId: number | null;
  /** Tổng giảm của từng voucher, để kiểm tra đơn tối thiểu và ghi voucher_usages. */
  voucherDiscounts: Map<number, bigint>;
}

export interface PricingInput {
  items: PricingItem[];
  vouchers: PricingVoucher[];
  shippingFeePerSubOrder: bigint;
  feeRate: string;
}

/** Mức giảm của một voucher trên giá trị đủ điều kiện, không vượt giá trị đó. */
export function voucherDiscount(v: PricingVoucher, eligibleValue: bigint): bigint {
  if (eligibleValue <= 0n) return 0n;
  let d: bigint;
  if (v.discountType === 'percent') {
    if (v.discountValue < 1n || v.discountValue > 100n) throw new AppError('VOUCHER_INVALID', { code: v.code });
    d = mulDivHalfUp(eligibleValue, v.discountValue, 100n);
    if (v.maxDiscount !== null) d = minBig(d, v.maxDiscount);
  } else {
    d = v.discountValue;
  }
  return minBig(d, eligibleValue);
}

function itemInScope(v: PricingVoucher, it: PricingItem): boolean {
  if (v.ownerType === 'seller' && it.sellerId !== v.sellerId) return false;
  switch (v.scopeType) {
    case 'platform':
      return v.ownerType === 'platform';
    case 'shop':
      return v.scopeId === null ? v.ownerType === 'seller' : it.sellerId === v.scopeId;
    case 'category':
      return it.categoryId === v.scopeId;
  }
}

export function priceOrder(input: PricingInput): PricingResult {
  if (input.items.length === 0) throw new AppError('VALIDATION_ERROR', { fields: ['items'] });

  // Thứ tự cố định: gian hàng tăng dần, sản phẩm tăng dần. "Phần tử cuối" của phép phân bổ theo thứ tự này.
  const bySeller = new Map<number, PricedItem[]>();
  for (const it of [...input.items].sort((a, b) => a.sellerId - b.sellerId || a.productId - b.productId)) {
    if (it.quantity <= 0 || it.price < 0n) throw new AppError('VALIDATION_ERROR', { product_id: it.productId });
    const list = bySeller.get(it.sellerId) ?? [];
    list.push({
      ...it,
      lineTotal: it.price * BigInt(it.quantity),
      sellerDiscountAlloc: 0n,
      platformDiscountAlloc: 0n,
      commissionAmount: 0n,
    });
    bySeller.set(it.sellerId, list);
  }

  const platformVouchers = input.vouchers.filter((v) => v.ownerType === 'platform');
  const sellerVouchers = input.vouchers.filter((v) => v.ownerType === 'seller');
  if (platformVouchers.length > 1) throw new AppError('VOUCHER_NOT_APPLICABLE', { reason: 'Chỉ áp một mã của sàn' });

  const discounts = new Map<number, bigint>();
  const sellerVoucherOf = new Map<number, number>();

  // 1. Mã của gian hàng: phân bổ xuống các dòng đủ điều kiện của chính gian hàng đó.
  for (const v of sellerVouchers) {
    const items = bySeller.get(v.sellerId ?? -1);
    if (!items) throw new AppError('VOUCHER_NOT_APPLICABLE', { code: v.code });
    if (sellerVoucherOf.has(v.sellerId!)) {
      throw new AppError('VOUCHER_NOT_APPLICABLE', { code: v.code, reason: 'Mỗi gian hàng một mã' });
    }
    const eligible = items.filter((it) => itemInScope(v, it));
    const eligibleValue = sum(eligible.map((it) => it.lineTotal));
    if (eligible.length === 0 || eligibleValue < v.minOrderValue) {
      throw new AppError('VOUCHER_NOT_APPLICABLE', { code: v.code });
    }
    const d = voucherDiscount(v, eligibleValue);
    const alloc = allocateProRata(d, eligible.map((it) => it.lineTotal));
    eligible.forEach((it, i) => (it.sellerDiscountAlloc += alloc[i]));
    discounts.set(v.id, d);
    sellerVoucherOf.set(v.sellerId!, v.id);
  }

  // 2. Mã của sàn: tính trên giá trị sau mã gian hàng; phân bổ theo đơn con rồi xuống dòng.
  const pv = platformVouchers[0];
  if (pv) {
    const perSeller: { items: PricedItem[]; value: bigint }[] = [];
    for (const items of bySeller.values()) {
      const eligible = items.filter((it) => itemInScope(pv, it));
      const value = sum(eligible.map((it) => it.lineTotal - it.sellerDiscountAlloc));
      if (eligible.length > 0 && value > 0n) perSeller.push({ items: eligible, value });
    }
    const eligibleValue = sum(perSeller.map((s) => s.value));
    if (perSeller.length === 0 || eligibleValue < pv.minOrderValue) {
      throw new AppError('VOUCHER_NOT_APPLICABLE', { code: pv.code });
    }
    const d = voucherDiscount(pv, eligibleValue);
    const perSub = allocateProRata(d, perSeller.map((s) => s.value));
    perSeller.forEach((s, i) => {
      const alloc = allocateProRata(perSub[i], s.items.map((it) => it.lineTotal - it.sellerDiscountAlloc));
      s.items.forEach((it, j) => (it.platformDiscountAlloc += alloc[j]));
    });
    discounts.set(pv.id, d);
  }

  // 3. Hoa hồng từng dòng và tổng hợp đơn con.
  const subOrders: PricedSubOrder[] = [];
  for (const [sellerId, items] of bySeller) {
    for (const it of items) it.commissionAmount = applyRate(it.lineTotal - it.sellerDiscountAlloc, it.commissionRate);
    const subtotal = sum(items.map((it) => it.lineTotal));
    const sellerDiscountAmount = sum(items.map((it) => it.sellerDiscountAlloc));
    const platformSubsidyAmount = sum(items.map((it) => it.platformDiscountAlloc));
    const sellerGoodsValue = subtotal - sellerDiscountAmount;
    subOrders.push({
      sellerId,
      items,
      subtotal,
      sellerDiscountAmount,
      platformSubsidyAmount,
      shippingFee: input.shippingFeePerSubOrder,
      feeRate: input.feeRate,
      sellerGoodsValue,
      buyerPaidGoods: sellerGoodsValue - platformSubsidyAmount,
      sellerVoucherId: sellerVoucherOf.get(sellerId) ?? null,
    });
  }

  const total = sum(subOrders.map((s) => s.buyerPaidGoods + s.shippingFee));
  return { subOrders, total, platformVoucherId: pv?.id ?? null, voucherDiscounts: discounts };
}

/** Phí giao dịch và số tiền người bán nhận, từ giá trị đã chốt (dùng lúc giải ngân). */
export function settlementAmounts(sellerGoodsValue: bigint, commissionTotal: bigint, feeRate: string) {
  const fee = applyRate(sellerGoodsValue, feeRate);
  const payout = sellerGoodsValue - commissionTotal - fee; // phép trừ, không làm tròn độc lập
  if (payout < 0n) throw new AppError('LEDGER_INVARIANT_BROKEN', { reason: 'payout âm' });
  return { fee, payout };
}
