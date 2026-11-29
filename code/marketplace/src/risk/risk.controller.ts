import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { JwtAuthGuard, RolesGuard, ServiceTokenGuard } from '../auth/guards';
import { CurrentUser, Roles } from '../auth/roles.decorator';
import { RiskService, type RiskDecision } from './risk.service';

export class RiskDecisionDto {
  @ApiProperty({ enum: ['CLEARED', 'WATCH', 'HOLD'] }) @IsIn(['CLEARED', 'WATCH', 'HOLD']) decision: RiskDecision;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(100) risk_score?: number;
}

export class ReasonDto {
  @ApiProperty() @IsString() @Length(3, 500) reason: string;
}

/** Điểm cuối nội bộ: chỉ Security gọi, bằng SECURITY_SVC_TOKEN (thiết kế 7.7). Ingress không định tuyến /internal. */
@ApiTags('internal')
@UseGuards(ServiceTokenGuard('securitySvcToken'))
@Controller('internal/sub-orders')
export class InternalRiskController {
  constructor(private readonly risk: RiskService) {}

  @Post(':id/risk-decision')
  @HttpCode(200)
  decide(@Param('id', ParseIntPipe) id: number, @Body() dto: RiskDecisionDto) {
    return this.risk.applyDecision(id, dto.decision);
  }
}

@ApiTags('risk')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('risk_officer')
@Controller('api/risk/sub-orders')
export class RiskController {
  constructor(private readonly risk: RiskService) {}

  @Get('held')
  held() {
    return this.risk.listHeld();
  }

  @Post(':id/release')
  @HttpCode(200)
  release(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ReasonDto) {
    return this.risk.release(user, id, dto.reason);
  }

  @Post(':id/reject')
  @HttpCode(200)
  reject(@CurrentUser() user: AuthUser, @Param('id', ParseIntPipe) id: number, @Body() dto: ReasonDto) {
    return this.risk.reject(user, id, dto.reason);
  }
}
