import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  CurrentUser,
  ParseIdPipe,
  Public,
  RequirePermissions,
  type AuthUser,
} from '@san/nest-common';
import { CartRecommendationsQuery, HomeRecommendationsQuery } from './dto/recommendations.dto';
import {
  RecommendationsService,
  type HomeRecommendations,
  type ProductRecommendations,
  type RebuildResult,
  type RecommendedProduct,
} from './recommendations.service';

/** Gợi ý sản phẩm (P7: REC-02 đến REC-05). Chỉ gợi ý hàng đang bán được. */
@ApiTags('Gợi ý sản phẩm')
@Controller()
export class RecommendationsController {
  constructor(private readonly recs: RecommendationsService) {}

  /** Trang sản phẩm: sản phẩm tương tự, thường được mua cùng, phụ kiện đi kèm (mỗi hàng tối đa 12) */
  @Public()
  @Get('products/:productId/recommendations')
  @ApiResponse({ status: 404, description: 'NOT_FOUND: không có hoặc không còn bán' })
  forProduct(@Param('productId', ParseIdPipe) productId: string): Promise<ProductRecommendations> {
    return this.recs.forProduct(productId);
  }

  /**
   * Trang chủ: sản phẩm vừa xem (theo `seen`) và gợi ý hôm nay kèm lý do. Không cần đăng nhập; có đăng nhập
   * thì dùng thêm giỏ hàng, sản phẩm đã thả tim, đã mua, shop đang theo dõi.
   */
  @Public()
  @Get('recommendations/home')
  forHome(
    @Query() q: HomeRecommendationsQuery,
    @CurrentUser() user?: AuthUser,
  ): Promise<HomeRecommendations> {
    return this.recs.forHome(user?.id, q.seen ?? [], q.limit ?? 24);
  }

  /** Giỏ hàng: món hay mua kèm và phụ kiện cho các món trong giỏ */
  @ApiBearerAuth()
  @Get('recommendations/cart')
  forCart(
    @CurrentUser() user: AuthUser,
    @Query() q: CartRecommendationsQuery,
  ): Promise<RecommendedProduct[]> {
    return this.recs.forCart(user.id, q.limit ?? 12);
  }
}

/** Admin tính lại gợi ý ngay (thường job tự chạy lúc 3 giờ sáng). Cùng bộ quyền với quản lý danh mục */
@ApiTags('Admin › Gợi ý sản phẩm')
@ApiBearerAuth()
@RequirePermissions('MODERATION')
@Controller('admin/recommendations')
export class AdminRecommendationsController {
  constructor(private readonly recs: RecommendationsService) {}

  /** Tính lại số bán gần đây và bảng "thường được mua cùng"; ghi nhật ký */
  @Post('rebuild')
  @HttpCode(200)
  rebuild(@CurrentUser() admin: AuthUser): Promise<RebuildResult> {
    return this.recs.rebuildByAdmin(admin);
  }
}
