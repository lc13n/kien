import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class OrderItemInput {
  @ApiProperty() @IsInt() @Min(1) product_id: number;
  @ApiProperty() @IsInt() @Min(1) @Max(999) quantity: number;
}

export class CreateOrderDto {
  @ApiProperty({ description: 'Khóa chống đặt trùng do giao diện sinh cho mỗi lần bấm đặt hàng' })
  @IsString()
  @Length(8, 64)
  @Matches(/^[A-Za-z0-9_-]+$/)
  idempotency_key: string;

  @ApiProperty() @IsInt() @Min(1) address_id: number;

  @ApiProperty({ enum: ['prepaid', 'cod'] }) @IsIn(['prepaid', 'cod']) payment_method: 'prepaid' | 'cod';

  @ApiProperty({ type: [OrderItemInput] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => OrderItemInput)
  items: OrderItemInput[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  voucher_codes?: string[];
}

export class CancelDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(1, 500) reason?: string;
}
