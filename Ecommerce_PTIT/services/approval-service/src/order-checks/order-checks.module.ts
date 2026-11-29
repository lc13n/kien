import { Injectable, Module, type OnModuleInit } from '@nestjs/common';
import { EventBus, JobService } from '@san/nest-common';
import {
  ORDER_PLACED,
  RETURN_RESOLVED,
  SHOP_ORDER_CANCELLED,
  SHOP_ORDER_COMPLETED,
  SHOP_ORDER_DELIVERY_FAILED,
} from '@san/shared';
import type { Prisma } from '../../generated/prisma';
import { OrderChecksController } from './order-checks.controller';
import { OrderChecksService } from './order-checks.service';

/**
 * Nhận đơn mới / đơn bị hủy từ marketplace; P7 (RSK-03): nhận đơn con hoàn tất, giao thất bại, trả hàng có hoàn
 * tiền để đếm lịch sử người mua. Job mỗi phút xử lý đơn quá hạn duyệt.
 */
@Injectable()
export class OrderCheckEvents implements OnModuleInit {
  constructor(
    private readonly events: EventBus,
    private readonly jobs: JobService,
    private readonly checks: OrderChecksService,
  ) {}

  onModuleInit(): void {
    this.events.subscribe(ORDER_PLACED, (p, tx: Prisma.TransactionClient) =>
      this.checks.onPlaced(p, tx),
    );
    this.events.subscribe(SHOP_ORDER_CANCELLED, (p, tx: Prisma.TransactionClient) =>
      this.checks.onCancelled(p, tx),
    );
    this.events.subscribe(SHOP_ORDER_COMPLETED, (p, tx: Prisma.TransactionClient) =>
      this.checks.onShopOrderCompleted(p, tx),
    );
    this.events.subscribe(SHOP_ORDER_DELIVERY_FAILED, (p, tx: Prisma.TransactionClient) =>
      this.checks.onShopOrderDeliveryFailed(p, tx),
    );
    this.events.subscribe(RETURN_RESOLVED, (p, tx: Prisma.TransactionClient) =>
      this.checks.onReturnResolved(p, tx),
    );
    this.jobs.define('order-checks-timeout', { cron: '* * * * *' }, async () => {
      await this.checks.timeout();
    });
  }
}

/** Kiểm tra đơn theo luật (RSK-01) và chấm điểm rủi ro chống gian lận (P7: RSK-02..05) */
@Module({
  controllers: [OrderChecksController],
  providers: [OrderChecksService, OrderCheckEvents],
})
export class OrderChecksModule {}
