import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Biến môi trường chỉ đọc một lần lúc khởi động (thiết kế 8.5); đổi ConfigMap phải rollout restart.

function req(name: string): string {
  const v = process.env[name];
  if (v === undefined || v === '') throw new Error(`Thiếu biến môi trường ${name}`);
  return v;
}

function int(name: string): number {
  const n = Number(req(name));
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} phải là số nguyên không âm`);
  return n;
}

function bigint(name: string): bigint {
  const v = req(name);
  if (!/^\d+$/.test(v)) throw new Error(`${name} phải là số nguyên đồng`);
  return BigInt(v);
}

/** Tỉ lệ giữ dạng chuỗi thập phân để tính bằng số nguyên, không qua số thực. */
function rate(name: string): string {
  const v = req(name);
  if (!/^0(\.\d{1,4})?$|^1(\.0{1,4})?$/.test(v)) throw new Error(`${name} phải là tỉ lệ 0..1, tối đa 4 chữ số lẻ`);
  return v;
}

/** Nhận PEM trực tiếp, hoặc đường dẫn qua biến *_FILE khi phát triển. */
function pem(name: string): string {
  const direct = process.env[name];
  if (direct) return direct.replace(/\\n/g, '\n');
  return readFileSync(resolve(req(`${name}_FILE`)), 'utf8');
}

export type AppConfig = ReturnType<typeof loadConfig>;

export function loadConfig() {
  const algorithm = req('JWT_ALGORITHM');
  if (algorithm !== 'RS256') throw new Error('JWT_ALGORITHM phải là RS256 (thiết kế 7.3)');
  return {
    port: Number(process.env.PORT ?? 3000),
    redisUrl: req('REDIS_URL'),
    errorCodesPath: process.env.ERROR_CODES_PATH ?? resolve('../shared/error-codes.json'),
    jwt: {
      privateKey: pem('JWT_PRIVATE_KEY'),
      publicKey: pem('JWT_PUBLIC_KEY'),
      issuer: req('JWT_ISSUER'),
      audience: req('JWT_AUDIENCE'),
      accessTtlSeconds: 30 * 60,
      refreshTtlSeconds: 7 * 24 * 60 * 60,
    },
    services: {
      securityUrl: req('SECURITY_URL'),
      marketplaceSvcToken: req('MARKETPLACE_SVC_TOKEN'),
      securitySvcToken: req('SECURITY_SVC_TOKEN'),
    },
    webhooks: {
      paymentSecret: req('PAYMENT_WEBHOOK_SECRET'),
      shippingSecret: req('SHIPPING_WEBHOOK_SECRET'),
    },
    outboxForwarderEnabled: (process.env.OUTBOX_FORWARDER_ENABLED ?? 'true') === 'true',
    biz: {
      commissionDefault: rate('COMMISSION_DEFAULT'),
      transactionFee: rate('TRANSACTION_FEE'),
      shippingFee: bigint('SHIPPING_FEE'),
      returnWindowDays: int('RETURN_WINDOW_DAYS'),
      orderConfirmHours: int('ORDER_CONFIRM_HOURS'),
      paymentTimeoutMinutes: int('PAYMENT_TIMEOUT_MINUTES'),
      paymentLinkMinutes: int('PAYMENT_LINK_MINUTES'),
      maxPendingOrders: int('MAX_PENDING_ORDERS'),
      codMaxOrderAmount: bigint('COD_MAX_ORDER_AMOUNT'),
      codMinAccountAgeDays: int('COD_MIN_ACCOUNT_AGE_DAYS'),
      codBlockRefusalRate: rate('COD_BLOCK_REFUSAL_RATE'),
      goodBuyerMinCompletedOrders: int('GOOD_BUYER_MIN_COMPLETED_ORDERS'),
      goodBuyerMaxRefusalRate: rate('GOOD_BUYER_MAX_REFUSAL_RATE'),
      newSellerPeriodDays: int('NEW_SELLER_PERIOD_DAYS'),
      newSellerHoldDays: int('NEW_SELLER_HOLD_DAYS'),
      refundApprovalLimit: bigint('REFUND_APPROVAL_LIMIT'),
      codReconciliationMin: int('COD_RECONCILIATION_MIN'),
      riskScoreTimeoutMin: int('RISK_SCORE_TIMEOUT_MIN'),
      riskRescanAfterMin: int('RISK_RESCAN_AFTER_MIN'),
    },
  };
}

export const APP_CONFIG = Symbol('APP_CONFIG');
