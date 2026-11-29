import {
  IconAlertTriangle,
  IconChevronRight,
  IconLoader2,
  IconShieldCheck,
  IconUser,
  IconUsers,
} from '@tabler/icons-react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { EmptyState, LoadError } from '@/components/console/empty-state';
import { Pager } from '@/components/console/pager';
import { PageHeader } from '@/components/layout/page-header';
import { MoneyRow, ReasonDialog, useCountdown } from '@/components/orders/order-parts';
import { StatusBadge } from '@/components/status-badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Skeleton } from '@/components/ui/skeleton';
import { API, api } from '@/lib/api';
import { formatDateTime, formatMoney } from '@/lib/format';
import type {
  OrderCheck,
  OrderCheckRuleHit,
  OrderCheckStatus,
  ScoredRule,
} from '@/lib/order-types';
import type { Page } from '@/lib/types';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 20;
const TABS: Array<{ value: OrderCheckStatus; label: string }> = [
  { value: 'PENDING', label: 'Chờ duyệt' },
  { value: 'PASSED', label: 'Đã qua' },
  { value: 'REJECTED', label: 'Từ chối' },
  { value: 'TIMEOUT', label: 'Quá hạn' },
  { value: 'CANCELLED', label: 'Đơn đã hủy' },
];

const STATUS: Record<
  OrderCheckStatus,
  { label: string; tone: 'pending' | 'success' | 'danger' | 'neutral' }
> = {
  PENDING: { label: 'Chờ duyệt', tone: 'pending' },
  PASSED: { label: 'Đã qua', tone: 'success' },
  REJECTED: { label: 'Từ chối', tone: 'danger' },
  TIMEOUT: { label: 'Quá hạn, đã hủy', tone: 'danger' },
  CANCELLED: { label: 'Đơn đã hủy', tone: 'neutral' },
};

const REJECT_REASONS = [
  'Thông tin người nhận bất thường',
  'Nghi ngờ gian lận thanh toán',
  'Số lượng mua bất thường',
  'Nghi nhiều tài khoản của cùng một người (dùng lại voucher)',
  'Nghi người bán tự mua hàng của shop mình',
  'Từng nhiều lần không nhận hàng COD',
];

const checksKey = ['admin', 'order-checks'] as const;

/** Tên ngắn của luật điểm (P7), hiện trên nhãn */
const SCORED_LABEL: Record<ScoredRule, string> = {
  SELF_DEALING: 'Người bán tự mua',
  COD_FAIL_HISTORY: 'Từng bom hàng COD',
  VOUCHER_REUSE: 'Dùng lại voucher sàn',
  LINKED_ACCOUNTS: 'Nhiều tài khoản liên kết',
  VELOCITY: 'Đặt dồn dập',
  NEW_BUYER: 'Người mua mới, đơn lớn',
  HIGH_RETURN: 'Trả hàng nhiều',
  BULK_QTY: 'Mua số lượng lớn',
};

const VIA_LABEL = { PHONE: 'số điện thoại', ADDRESS: 'địa chỉ', DEVICE: 'thiết bị' } as const;

const isScored = (r: OrderCheckRuleHit): r is Extract<OrderCheckRuleHit, { points: number }> =>
  'points' in r;

const ruleText = (r: OrderCheckRuleHit) =>
  isScored(r)
    ? `${SCORED_LABEL[r.rule]} (+${r.points})`
    : r.rule === 'TOTAL'
      ? `Đơn từ ${formatMoney(r.threshold)}`
      : `Đơn COD từ ${formatMoney(r.threshold)}`;

/** Nhãn điểm rủi ro (P7): xám khi 0 điểm, vàng khi có điểm, đỏ khi rủi ro cao */
function RiskBadge({ check: c }: { check: OrderCheck }) {
  if (c.riskScore === 0) return null;
  const high = c.riskLevel === 'HIGH';
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
        high ? 'bg-red-600 text-white' : 'bg-amber-100 text-amber-800',
      )}
    >
      {high && <IconAlertTriangle className="size-3 [stroke-width:2.25]" />}
      {high ? 'Rủi ro cao' : 'Rủi ro'} · {c.riskScore} điểm
    </span>
  );
}

/** Quản trị › Duyệt đơn (RSK-01 đơn lớn, P7 chấm điểm rủi ro chống gian lận; bộ quyền FINANCE) */
export function OrderChecksPage() {
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? 'PENDING') as OrderCheckStatus;
  const page = Math.max(1, Number(params.get('page')) || 1);
  const highOnly = params.get('risk') === 'high';
  const list = useQuery({
    queryKey: [...checksKey, status, page, highOnly],
    queryFn: () =>
      api<Page<OrderCheck>>(`${API.approval}/admin/order-checks`, {
        query: { status, page, pageSize: PAGE_SIZE, ...(highOnly ? { highRisk: 'true' } : {}) },
      }),
    placeholderData: keepPreviousData,
    refetchInterval: status === 'PENDING' ? 30_000 : false,
  });
  const go = (next: { status?: OrderCheckStatus; page?: number; high?: boolean }) => {
    const s = next.status ?? status;
    const h = next.high ?? highOnly;
    setParams(
      {
        ...(s !== 'PENDING' ? { status: s } : {}),
        ...(h ? { risk: 'high' } : {}),
        ...(next.page && next.page > 1 ? { page: String(next.page) } : {}),
      },
      { replace: true },
    );
  };

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        crumbs={[{ label: 'Tài chính' }, { label: 'Duyệt đơn' }]}
        title="Duyệt đơn lớn và đơn rủi ro"
        description="Đơn chạm luật kiểm tra (đơn lớn, COD lớn) hoặc có điểm rủi ro gian lận từ ngưỡng chờ duyệt song song với thanh toán. Đơn rủi ro cao lên đầu. Không bao giờ tự duyệt hay tự từ chối: quá hạn thì đơn tự hủy và hoàn tiền."
      />
      <div className="rounded-2xl bg-card shadow-[0_1px_2px_rgba(15,26,61,0.04)]">
        <div className="flex flex-wrap items-end justify-between gap-2 border-b px-4 md:px-5">
          <nav className="-mb-px flex gap-1 overflow-x-auto pt-2">
            {TABS.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => go({ status: t.value, page: 1 })}
                className={cn(
                  'shrink-0 border-b-2 px-3 py-3 text-sm whitespace-nowrap transition',
                  status === t.value
                    ? 'border-navy font-semibold text-navy'
                    : 'border-transparent text-ink/60 hover:text-navy',
                )}
              >
                {t.label}
              </button>
            ))}
          </nav>
          <label className="mb-2.5 flex cursor-pointer items-center gap-2 text-sm text-ink/75">
            <Checkbox
              checked={highOnly}
              onCheckedChange={(v) => go({ high: v === true, page: 1 })}
            />
            Chỉ đơn rủi ro cao
          </label>
        </div>
        {list.isPending ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-14 rounded-xl" />
            ))}
          </div>
        ) : list.isError ? (
          <LoadError message={list.error.message} onRetry={() => list.refetch()} />
        ) : list.data.items.length === 0 ? (
          <EmptyState
            icon={IconShieldCheck}
            title={status === 'PENDING' ? 'Không có đơn chờ duyệt' : 'Chưa có đơn nào'}
          />
        ) : (
          <>
            <div className="divide-y">
              {list.data.items.map((c) => (
                <CheckRow key={c.id} check={c} />
              ))}
            </div>
            <Pager
              className="border-t px-5 py-3"
              page={page}
              pageSize={PAGE_SIZE}
              total={list.data.total}
              onChange={(p) => go({ page: p })}
            />
          </>
        )}
      </div>
    </div>
  );
}

function CheckRow({ check: c }: { check: OrderCheck }) {
  const left = useCountdown(c.status === 'PENDING' ? c.deadline : null);
  const s = STATUS[c.status];
  return (
    <Link
      to={`/quan-tri/duyet-don/${c.id}`}
      className="grid gap-2 px-4 py-4 transition hover:bg-ivory/50 md:grid-cols-[minmax(0,1fr)_10rem_11rem_1.5rem] md:items-center md:gap-4 md:px-5"
    >
      <div className="min-w-0 text-sm">
        <div className="font-bold tracking-tight text-charcoal">Đơn {c.orderCode}</div>
        <div className="truncate text-muted-foreground">
          {c.buyer.name} · {c.buyer.email}
        </div>
        <div className="mt-0.5 flex flex-wrap gap-1">
          <RiskBadge check={c} />
          {c.rulesHit.map((r) => (
            <span key={r.rule} className="rounded bg-red-50 px-1.5 py-0.5 text-[11px] text-red-700">
              {ruleText(r)}
            </span>
          ))}
        </div>
      </div>
      <div className="text-sm font-bold text-navy md:text-right">{formatMoney(c.amount)}</div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <StatusBadge tone={s.tone}>{s.label}</StatusBadge>
        {left && <span className="font-medium text-red-600 tabular-nums">còn {left}</span>}
      </div>
      <IconChevronRight className="hidden size-4 text-ink/30 md:block" />
    </Link>
  );
}

/**
 * Chi tiết một đơn cần duyệt: đơn, luật đã chạm kèm điểm và lý do (P7), lịch sử mua của buyer, tài khoản liên kết,
 * nút duyệt/từ chối
 */
export function OrderCheckDetailPage() {
  const { checkId = '' } = useParams();
  const qc = useQueryClient();
  const detail = useQuery({
    queryKey: [...checksKey, 'detail', checkId],
    queryFn: () => api<OrderCheck>(`${API.approval}/admin/order-checks/${checkId}`),
  });
  const [rejecting, setRejecting] = useState(false);
  const decide = useMutation({
    mutationFn: (body: { decision: 'APPROVE' | 'REJECT'; reason?: string }) =>
      api<OrderCheck>(`${API.approval}/admin/order-checks/${checkId}/decision`, {
        method: 'POST',
        body,
      }),
    onSuccess: (c) => {
      qc.setQueryData([...checksKey, 'detail', checkId], c);
      void qc.invalidateQueries({ queryKey: checksKey });
      toast.success(c.status === 'PASSED' ? 'Đã duyệt đơn.' : 'Đã từ chối đơn.');
    },
    onError: (e) => {
      toast.error(e.message);
      void detail.refetch();
    },
  });
  const left = useCountdown(detail.data?.status === 'PENDING' ? detail.data.deadline : null);

  if (detail.isPending) return <Skeleton className="mx-auto h-96 max-w-5xl rounded-2xl" />;
  if (detail.isError) {
    return <LoadError message={detail.error.message} onRetry={() => detail.refetch()} />;
  }
  const c = detail.data;
  const s = STATUS[c.status];

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        crumbs={[{ label: 'Duyệt đơn', to: '/quan-tri/duyet-don' }, { label: c.orderCode }]}
        title={`Đơn ${c.orderCode}`}
        description={`Nhận lúc ${formatDateTime(c.createdAt)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <RiskBadge check={c} />
            <StatusBadge tone={s.tone}>{s.label}</StatusBadge>
          </div>
        }
      />
      {c.status === 'PENDING' ? (
        <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 sm:flex-row sm:items-center md:px-5">
          <div className="min-w-0 flex-1 text-sm text-amber-900">
            <div className="font-semibold">
              Đơn chạm luật: {c.rulesHit.map(ruleText).join(', ')}
            </div>
            <div>
              Còn <b className="tabular-nums">{left ?? '00:00'}</b> để quyết định, quá hạn đơn tự
              hủy.
            </div>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => setRejecting(true)}
              disabled={decide.isPending}
            >
              Từ chối
            </Button>
            <Button
              onClick={() => decide.mutate({ decision: 'APPROVE' })}
              disabled={decide.isPending}
            >
              {decide.isPending && <IconLoader2 className="size-4 animate-spin" />}
              Duyệt đơn
            </Button>
          </div>
        </div>
      ) : (
        <div className="mb-4 rounded-2xl border bg-ivory px-4 py-3 text-sm text-ink/75 md:px-5">
          {c.decidedByName ? `${c.decidedByName} · ` : ''}
          {formatDateTime(c.decidedAt)}
          {c.reason && <> · Lý do: {c.reason}</>}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-4">
          {c.rulesHit.length > 0 && <RulesTable check={c} />}
          {c.order?.shopOrders.map((so) => (
            <section
              key={so.shopOrderId}
              className="rounded-2xl bg-card shadow-[0_1px_2px_rgba(15,26,61,0.04)] px-4 py-4 md:px-5"
            >
              <div className="mb-2 flex justify-between gap-2 font-semibold text-charcoal">
                <span>{so.shopName}</span>
                <span className="text-xs font-normal text-muted-foreground">{so.code}</span>
              </div>
              <ul className="divide-y divide-ink/[0.06] text-sm">
                {so.items.map((it, i) => (
                  <li key={i} className="flex justify-between gap-3 py-2">
                    <span className="min-w-0">
                      {it.name}
                      {it.variant && <span className="text-muted-foreground"> · {it.variant}</span>}
                      <span className="text-muted-foreground"> × {it.quantity}</span>
                    </span>
                    <span className="shrink-0 font-medium">
                      {formatMoney(it.price * it.quantity)}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="mt-2 border-t pt-2">
                <MoneyRow label="Buyer trả cho shop này" value={so.total} />
              </div>
            </section>
          ))}
        </div>
        <div className="space-y-4">
          <section className="rounded-2xl bg-card shadow-[0_1px_2px_rgba(15,26,61,0.04)] px-4 py-4 text-sm md:px-5">
            <div className="mb-2 flex items-center gap-2 font-semibold text-charcoal">
              <IconUser className="size-4" /> Người mua
            </div>
            <div className="font-medium">{c.buyer.name}</div>
            <div className="text-muted-foreground">{c.buyer.email}</div>
            <div className="mt-1 text-muted-foreground">
              Nhận hàng tại: {c.order?.shippingProvince}
            </div>
            {c.buyerStats && (
              <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-ivory/70 p-3 text-center">
                <Stat label="Đơn trước" value={String(c.buyerStats.orders)} />
                <Stat label="Tổng tiền" value={formatMoney(c.buyerStats.total)} />
                <Stat
                  label="Bị từ chối"
                  value={String(c.buyerStats.rejected)}
                  warn={c.buyerStats.rejected > 0}
                />
                <Stat label="Đã hoàn tất" value={String(c.buyerStats.completed)} />
                <Stat
                  label="Giao thất bại"
                  value={String(c.buyerStats.deliveryFailed)}
                  warn={c.buyerStats.deliveryFailed > 0}
                />
                <Stat
                  label="Trả hàng"
                  value={String(c.buyerStats.returned)}
                  warn={c.buyerStats.returned > 0}
                />
              </div>
            )}
          </section>
          {c.linkedAccounts && c.linkedAccounts.length > 0 && (
            <section className="rounded-2xl bg-card px-4 py-4 text-sm shadow-[0_1px_2px_rgba(15,26,61,0.04)] md:px-5">
              <div className="mb-1 flex items-center gap-2 font-semibold text-charcoal">
                <IconUsers className="size-4" /> Tài khoản liên kết
              </div>
              <p className="mb-2 text-xs text-muted-foreground">
                Dùng chung số điện thoại nhận, địa chỉ hoặc thiết bị với đơn này. Gia đình, công ty
                cũng có thể dùng chung: hãy xem cả lịch sử trước khi quyết.
              </p>
              <ul className="divide-y divide-ink/[0.06]">
                {c.linkedAccounts.map((a) => (
                  <li key={a.buyerId} className="py-2">
                    <div className="flex justify-between gap-2">
                      <span className="truncate font-medium">{a.name}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{a.orders} đơn</span>
                    </div>
                    <div className="truncate text-xs text-muted-foreground">{a.email}</div>
                    <div className="mt-0.5 text-xs text-amber-800">
                      Trùng {a.via.map((v) => VIA_LABEL[v]).join(', ')}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="rounded-2xl bg-card shadow-[0_1px_2px_rgba(15,26,61,0.04)] px-4 py-4 md:px-5">
            <MoneyRow label="Tổng đơn" value={c.amount} strong />
            <div className="text-xs text-muted-foreground">Thanh toán: {c.paymentMethod}</div>
          </section>
        </div>
      </div>

      <ReasonDialog
        open={rejecting}
        onOpenChange={setRejecting}
        title="Từ chối đơn này?"
        description="Mọi đơn con bị hủy; nếu người mua đã trả, sàn hoàn đủ tiền."
        reasons={REJECT_REASONS}
        confirmLabel="Từ chối đơn"
        onSubmit={(reason) => decide.mutateAsync({ decision: 'REJECT', reason })}
      />
    </div>
  );
}

/** Bảng luật đã chạm (P7): luật cứng kèm ngưỡng, luật điểm kèm số điểm và lý do; cuối bảng là tổng điểm */
function RulesTable({ check: c }: { check: OrderCheck }) {
  return (
    <section className="rounded-2xl bg-card px-4 py-4 shadow-[0_1px_2px_rgba(15,26,61,0.04)] md:px-5">
      <div className="mb-2 flex items-center gap-2 font-semibold text-charcoal">
        <IconShieldCheck className="size-4" /> Luật đã chạm
      </div>
      <ul className="divide-y divide-ink/[0.06] text-sm">
        {c.rulesHit.map((r) => (
          <li key={r.rule} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <div className="font-medium text-charcoal">
                {isScored(r)
                  ? SCORED_LABEL[r.rule]
                  : r.rule === 'TOTAL'
                    ? 'Đơn giá trị lớn'
                    : 'Đơn COD giá trị lớn'}
              </div>
              <div className="text-xs text-muted-foreground">
                {isScored(r) ? r.detail : `Từ ${formatMoney(r.threshold)} luôn cần duyệt`}
              </div>
            </div>
            <span
              className={cn(
                'shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums',
                isScored(r) ? 'bg-amber-100 text-amber-800' : 'bg-red-50 text-red-700',
              )}
            >
              {isScored(r) ? `+${r.points} điểm` : 'Luật cứng'}
            </span>
          </li>
        ))}
      </ul>
      {c.riskScore > 0 && (
        <div className="mt-2 flex justify-between border-t pt-2 text-sm font-semibold">
          <span>Tổng điểm rủi ro</span>
          <span
            className={cn('tabular-nums', c.riskLevel === 'HIGH' ? 'text-red-600' : 'text-navy')}
          >
            {c.riskScore}
          </span>
        </div>
      )}
    </section>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div>
      <div className={cn('text-sm font-bold', warn ? 'text-red-600' : 'text-navy')}>{value}</div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
    </div>
  );
}
