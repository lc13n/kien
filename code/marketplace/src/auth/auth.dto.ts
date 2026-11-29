import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, Length, Matches } from 'class-validator';

// DTO khai báo trường kiểu gạch dưới, khớp dữ liệu truyền đi (thiết kế 7.2).

export class RegisterDto {
  @ApiPropertyOptional() @IsOptional() @IsEmail() email?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\+?\d{9,15}$/) phone?: string;
  @ApiProperty() @IsString() @Length(8, 128) password: string;
  @ApiProperty() @IsString() @Length(1, 120) full_name: string;
}

export class LoginDto {
  @ApiProperty({ description: 'Email hoặc số điện thoại' }) @IsString() @Length(3, 255) login: string;
  @ApiProperty() @IsString() @Length(1, 128) password: string;
}

export class TokenResponse {
  @ApiProperty() access_token: string;
  @ApiProperty() token_type: 'Bearer';
  @ApiProperty() expires_in: number;
}
