import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import { PaymentsService } from './payments.service';
import { ShippingService, type ShippingEvent } from './shipping.service';

// Bên gọi là cổng thanh toán / đơn vị vận chuyển, không dùng JWT người dùng; xác thực bằng HMAC.

export class PaymentWebhookDto {
  @ApiProperty() @Matches(/^\d+$/) order_id: string;
  @ApiProperty() @IsString() @Length(1, 128) gateway_txn_id: string;
  @ApiProperty({ description: 'Số tiền dạng chuỗi' }) @Matches(/^\d+$/) amount: string;
  @ApiProperty({ enum: ['SUCCESS', 'FAILED'] }) @IsIn(['SUCCESS', 'FAILED']) status: string;
  @ApiProperty() @IsString() @Length(64, 64) signature: string;
}

export class ShippingWebhookDto {
  @ApiProperty() @IsString() @Length(1, 64) tracking_code: string;
  @ApiProperty({ enum: ['PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'FAILED', 'RETURNED'] })
  @IsIn(['PICKED_UP', 'IN_TRANSIT', 'DELIVERED', 'FAILED', 'RETURNED'])
  event: ShippingEvent;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d+$/) cod_collected_amount?: string;
  @ApiProperty() @IsString() @Length(64, 64) signature: string;
}

@ApiTags('webhooks')
@Controller('api')
export class WebhooksController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly shipping: ShippingService,
  ) {}

  @Post('payments/webhook')
  @HttpCode(200)
  async payment(@Body() dto: PaymentWebhookDto) {
    return { result: await this.payments.handleWebhook(dto) };
  }

  @Post('shipping/webhook')
  @HttpCode(200)
  shippingWebhook(@Body() dto: ShippingWebhookDto) {
    return this.shipping.handleWebhook(dto);
  }
}
