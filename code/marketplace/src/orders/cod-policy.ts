import { compareRates } from '../common/money';

// Điều kiện dùng COD (đặc tả 4.5.d). Điều kiện cấm luôn xét trước, rồi mới tới nhóm lịch sử tốt và nhóm còn lại.

export interface CodPolicyConfig {
  codMinAccountAgeDays: number;
  codBlockRefusalRate: string;
  goodBuyerMinCompletedOrders: number;
  goodBuyerMaxRefusalRate: string;
  codMaxOrderAmount: bigint;
}

export interface CodBuyerSnapshot {
  accountCreatedAt: Date;
  completedOrders: number;
  refusalRate: string;
  codAllowed: boolean;
}

export type CodDecision = { allowed: true } | { allowed: false; code: 'COD_NOT_ALLOWED' | 'COD_AMOUNT_EXCEEDED'; reason: string };

export function decideCod(b: CodBuyerSnapshot, orderTotal: bigint, cfg: CodPolicyConfig, now = new Date()): CodDecision {
  const ageMs = now.getTime() - b.accountCreatedAt.getTime();
  if (ageMs < cfg.codMinAccountAgeDays * 24 * 3600 * 1000) {
    return { allowed: false, code: 'COD_NOT_ALLOWED', reason: 'account_too_new' };
  }
  if (compareRates(b.refusalRate, cfg.codBlockRefusalRate) > 0) {
    return { allowed: false, code: 'COD_NOT_ALLOWED', reason: 'refusal_rate' };
  }
  if (!b.codAllowed) return { allowed: false, code: 'COD_NOT_ALLOWED', reason: 'disabled' };

  const goodBuyer =
    b.completedOrders >= cfg.goodBuyerMinCompletedOrders && compareRates(b.refusalRate, cfg.goodBuyerMaxRefusalRate) <= 0;
  if (goodBuyer) return { allowed: true };

  // Nhóm còn lại: dưới COD_MAX_ORDER_AMOUNT mỗi đơn.
  if (orderTotal >= cfg.codMaxOrderAmount) return { allowed: false, code: 'COD_AMOUNT_EXCEEDED', reason: 'amount' };
  return { allowed: true };
}
