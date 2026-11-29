import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { PrismaService } from '../common/prisma.service';

// Bộ chuyển tiếp hộp thư đi (thiết kế 3.7, bước 2). Được phép chạy trong tiến trình ứng dụng vì an toàn
// trên nhiều bản sao: SKIP LOCKED không cho hai bản sao nhận cùng dòng, claimed_until giữ chỗ sau khi
// giao dịch đóng. Nhận việc và xác nhận giao dịch trước, gọi HTTP sau (CONSTRAINTS 1.4).

const BATCH_SIZE = 20;
const CLAIM_SECONDS = 90; // > 20 sự kiện × 3 giây chờ mỗi lời gọi
const HTTP_TIMEOUT_MS = 3000;

interface ClaimedEvent {
  id: bigint;
  type: string;
  payload: unknown;
}

@Injectable()
export class OutboxForwarder implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxForwarder.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit(): void {
    if (!this.cfg.outboxForwarderEnabled) return;
    this.timer = setInterval(() => void this.tick(), 1000);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.runOnce();
    } catch (e) {
      this.logger.error(`outbox tick lỗi: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  /** Một lô: nhận việc (tự xác nhận vì là một câu lệnh ngoài $transaction) rồi gửi từng sự kiện. */
  async runOnce(): Promise<{ claimed: number; sent: number }> {
    const events = await this.prisma.$queryRaw<ClaimedEvent[]>`
      UPDATE outbox_events
      SET claimed_until = now() + make_interval(secs => ${CLAIM_SECONDS})
      WHERE id IN (
        SELECT id FROM outbox_events
        WHERE sent_at IS NULL
          AND (claimed_until IS NULL OR claimed_until < now())
        ORDER BY id LIMIT ${BATCH_SIZE}
        FOR UPDATE SKIP LOCKED)
      RETURNING id, type, payload`;

    let sent = 0;
    for (const ev of events.sort((a, b) => (a.id < b.id ? -1 : 1))) {
      if (await this.deliver(ev)) {
        await this.prisma.$executeRaw`UPDATE outbox_events SET sent_at = now() WHERE id = ${ev.id} AND sent_at IS NULL`;
        sent++;
      }
      // Lỗi thì để nguyên; hết claimed_until dòng này tự được lô sau lấy lại.
    }
    return { claimed: events.length, sent };
  }

  private async deliver(ev: ClaimedEvent): Promise<boolean> {
    try {
      const res = await fetch(`${this.cfg.services.securityUrl}/internal/events`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.cfg.services.marketplaceSvcToken}`,
          'x-request-id': `outbox-${ev.id}`,
        },
        body: JSON.stringify({ event_id: ev.id.toString(), type: ev.type, payload: ev.payload }),
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
      if (!res.ok) this.logger.warn(`gửi sự kiện ${ev.id} lỗi HTTP ${res.status}`);
      return res.ok;
    } catch (e) {
      this.logger.warn(`gửi sự kiện ${ev.id} lỗi: ${(e as Error).message}`);
      return false;
    }
  }
}
