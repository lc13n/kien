import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { CommonModule } from './common/common.module';
import { HealthController } from './health.controller';
import { OrdersController } from './orders/orders.controller';
import { OrdersService } from './orders/orders.service';
import { OutboxForwarder } from './outbox/outbox.forwarder';
import { PaymentsService } from './payments/payments.service';
import { ShippingService } from './payments/shipping.service';
import { WebhooksController } from './payments/webhooks.controller';
import { ProductsController } from './products/products.controller';
import { InternalRiskController, RiskController } from './risk/risk.controller';
import { RiskService } from './risk/risk.service';
import { RiskWithdrawalsController, SellerController } from './seller/seller.controller';
import { SellerService } from './seller/seller.service';
import { WithdrawalsService } from './wallet/withdrawals.service';

@Module({
  imports: [CommonModule, AuthModule],
  controllers: [
    HealthController,
    ProductsController,
    OrdersController,
    WebhooksController,
    InternalRiskController,
    RiskController,
    SellerController,
    RiskWithdrawalsController,
  ],
  providers: [OrdersService, PaymentsService, ShippingService, RiskService, SellerService, WithdrawalsService, OutboxForwarder],
})
export class AppModule {}
