import { Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AppError } from '../common/errors';
import { PrismaService } from '../common/prisma.service';

// Đọc sản phẩm công khai cho khách vãng lai (đặc tả 2.1). Tìm kiếm nâng cao M-02 chưa làm trong phạm vi này.
@ApiTags('products')
@Controller('api/products')
export class ProductsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@Query('q') q?: string, @Query('category_id') categoryId?: string, @Query('page') page = '1') {
    const p = Math.max(1, Number(page) || 1);
    const rows = await this.prisma.product.findMany({
      where: {
        isActive: true,
        seller: { status: 'ACTIVE' },
        ...(q ? { name: { contains: q, mode: 'insensitive' as const } } : {}),
        ...(categoryId && /^\d+$/.test(categoryId) ? { categoryId: Number(categoryId) } : {}),
      },
      orderBy: { id: 'desc' },
      skip: (p - 1) * 20,
      take: 20,
      select: { id: true, name: true, price: true, stock: true, sellerId: true, categoryId: true },
    });
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      price: r.price.toString(),
      stock: r.stock,
      seller_id: r.sellerId,
      category_id: r.categoryId,
    }));
  }

  @Get(':id')
  async get(@Param('id', ParseIntPipe) id: number) {
    const r = await this.prisma.product.findFirst({
      where: { id, isActive: true },
      include: { seller: { select: { id: true, shopName: true, ratingAvg: true } }, images: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!r) throw new AppError('NOT_FOUND', { product_id: id });
    return {
      id: r.id,
      name: r.name,
      description: r.description,
      price: r.price.toString(),
      stock: r.stock,
      category_id: r.categoryId,
      seller: { id: r.seller.id, shop_name: r.seller.shopName, rating_avg: r.seller.ratingAvg.toString() },
      images: r.images.map((i) => i.url),
    };
  }
}
