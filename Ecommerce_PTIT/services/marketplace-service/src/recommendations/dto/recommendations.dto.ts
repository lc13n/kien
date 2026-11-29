import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

/** "a,b,c" hoặc ?seen=a&seen=b → mảng mã, bỏ ô rỗng */
const toIdList = ({ value }: { value: unknown }) => {
  const parts = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return parts.map((v) => String(v).trim()).filter(Boolean);
};

/** Gợi ý hôm nay ở trang chủ (REC-05) */
export class HomeRecommendationsQuery {
  /** Mã sản phẩm vừa xem, cách nhau bởi dấu phẩy, mới nhất trước, tối đa 20 (web lưu trong trình duyệt) */
  @IsOptional()
  @Transform(toIdList)
  @IsArray()
  @ArrayMaxSize(20, { message: 'Tối đa 20 sản phẩm vừa xem.' })
  @IsUUID('all', { each: true, message: 'Mã sản phẩm vừa xem không hợp lệ.' })
  seen?: string[];

  /** Số gợi ý, 1–48, mặc định 24 */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên.' })
  @Min(1, { message: 'limit nhỏ nhất là 1.' })
  @Max(48, { message: 'limit lớn nhất là 48.' })
  limit?: number;
}

/** Mua kèm ở giỏ hàng (REC-03, REC-04) */
export class CartRecommendationsQuery {
  /** Số gợi ý, 1–24, mặc định 12 */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'limit phải là số nguyên.' })
  @Min(1, { message: 'limit nhỏ nhất là 1.' })
  @Max(24, { message: 'limit lớn nhất là 24.' })
  limit?: number;
}
