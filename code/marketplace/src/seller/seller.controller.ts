import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, Length, Matches } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard } from '../auth/guards';
import { CurrentUser, Roles } from '../auth/roles.decorator';
import { WithdrawalsService } from '../wallet/withdrawals.service';
import { SellerService } from './seller.service';

export class WithdrawalRequestDto {
  @ApiProperty({ description: 'Số tiền dạng chuỗi, số nguyên đồng' }) @Matches(/^[1-9]\d{0,15}$/) amount: string;
}

export class SellerCancelDto {
  @ApiProperty() @IsString() @Length(3, 500) reason: string;
}

export class OptionalReasonDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 500) reason?: string;
}

export class RequiredReasonDto {
  @ApiProperty() @IsString() @Length(3, 500) reason: string;
}

@ApiTags('seller')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('seller')
@Controller('api/seller')
export class SellerController {
  constructor(private readonly seller: SellerService) {}

  @Get('sub-orders')
  list(@CurrentUser() user: AuthUser, @Query('status') status?: string) {
    return this.seller.listSubOrders(user, status);
  }

  @Post('sub-orders/:id/confirm')
  @HttpCode(200)
  confirm(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.seller.confirm(user, id);
  }

  @Post('sub-orders/:id/ship')
  @HttpCode(200)
  ship(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number) {
    return this.seller.ship(user, id);
  }

  @Post('sub-orders/:id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: SellerCancelDto) {
    return this.seller.cancel(user, id, dto.reason);
  }

  @Get('wallet')
  wallet(@CurrentUser() user: AuthUser) {
    return this.seller.wallet(user);
  }

  @Get('wallet/transactions')
  transactions(@CurrentUser() user: AuthUser) {
    return this.seller.walletTransactions(user);
  }

  @Post('withdrawals')
  withdraw(@CurrentUser() user: AuthUser, @Body() dto: WithdrawalRequestDto) {
    return this.seller.requestWithdrawal(user, BigInt(dto.amount));
  }
}

@ApiTags('risk')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('risk_officer')
@Controller('api/risk/withdrawals')
export class RiskWithdrawalsController {
  constructor(private readonly withdrawals: WithdrawalsService) {}

  @Get()
  pending() {
    return this.withdrawals.listPending();
  }

  @Post(':id/approve')
  @HttpCode(200)
  approve(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: OptionalReasonDto) {
    return this.withdrawals.approve(user, id, dto.reason);
  }

  @Post(':id/reject')
  @HttpCode(200)
  reject(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: RequiredReasonDto) {
    return this.withdrawals.reject(user, id, dto.reason);
  }
}
