import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard } from '../auth/guards';
import { CurrentUser, Roles } from '../auth/roles.decorator';
import { CancelDto, CreateOrderDto } from './orders.dto';
import { OrdersService } from './orders.service';

@ApiTags('orders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('buyer')
@Controller('api')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Post('orders')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateOrderDto) {
    return this.orders.createOrder(user, dto);
  }

  @Get('orders/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.orders.getOrder(user, id);
  }

  @Post('orders/:id/payment-link')
  @HttpCode(200)
  paymentLink(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.orders.paymentLink(user, id);
  }

  @Post('orders/:id/cancel')
  @HttpCode(200)
  cancelOrder(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.orders.cancelUnpaidOrder(user, id);
  }

  @Post('sub-orders/:id/cancel')
  @HttpCode(200)
  cancelSubOrder(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: CancelDto) {
    return this.orders.cancelSubOrderByBuyer(user, id, dto.reason);
  }
}
