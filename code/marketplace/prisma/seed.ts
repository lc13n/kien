import { PrismaClient, Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';

// Dữ liệu trình diễn. Mật khẩu dưới đây chỉ là giá trị thử nghiệm cho môi trường phát triển.
// Chạy bằng tài khoản migrator: MIGRATE_DATABASE_URL (hoặc DATABASE_URL) trỏ tới cơ sở dữ liệu cần nạp.

export const SEED_PASSWORD = 'Demo@12345';

const DAY = 24 * 3600 * 1000;

export async function seed(prisma: PrismaClient): Promise<void> {
  const roleCodes = [
    ['buyer', 'Người mua'],
    ['seller', 'Người bán'],
    ['moderator', 'Kiểm duyệt viên'],
    ['support', 'Chuyên viên hỗ trợ'],
    ['risk_officer', 'Chuyên viên kiểm soát rủi ro'],
    ['sysadmin', 'Quản trị hệ thống'],
  ] as const;
  for (const [code, name] of roleCodes) {
    await prisma.role.upsert({ where: { code }, update: {}, create: { code, name } });
  }
  const roles = Object.fromEntries((await prisma.role.findMany()).map((r) => [r.code, r.id]));
  const hash = await bcrypt.hash(SEED_PASSWORD, 10);

  async function user(email: string, fullName: string, roleList: string[], createdDaysAgo = 90) {
    const u = await prisma.user.upsert({
      where: { email },
      update: {},
      create: { email, passwordHash: hash, fullName, createdAt: new Date(Date.now() - createdDaysAgo * DAY) },
    });
    for (const r of roleList) {
      await prisma.userRole.upsert({
        where: { userId_roleId: { userId: u.id, roleId: roles[r] } },
        update: {},
        create: { userId: u.id, roleId: roles[r] },
      });
    }
    return u;
  }

  const buyer = await user('buyer@demo.local', 'Người mua Demo', ['buyer']);
  const newBuyer = await user('newbuyer@demo.local', 'Người mua mới', ['buyer'], 2);
  const shopA = await user('shop-a@demo.local', 'Chủ shop A', ['buyer', 'seller']);
  const shopB = await user('shop-b@demo.local', 'Chủ shop B', ['buyer', 'seller']);
  await user('moderator@demo.local', 'Kiểm duyệt viên', ['moderator']);
  await user('support@demo.local', 'Chuyên viên hỗ trợ', ['support']);
  await user('risk@demo.local', 'Chuyên viên rủi ro', ['risk_officer']);
  await user('admin@demo.local', 'Quản trị hệ thống', ['sysadmin']);

  for (const u of [buyer, newBuyer, shopA, shopB]) {
    await prisma.buyerProfile.upsert({ where: { userId: u.id }, update: {}, create: { userId: u.id } });
  }
  await prisma.address.createMany({
    data: [
      { userId: buyer.id, recipient: 'Người mua Demo', phone: '0900000001', address: '1 Lê Lợi, Q1, TP.HCM', isDefault: true },
      { userId: newBuyer.id, recipient: 'Người mua mới', phone: '0900000002', address: '2 Hai Bà Trưng, Hà Nội', isDefault: true },
    ],
    skipDuplicates: true,
  });

  // Shop A hoạt động lâu (không thuộc giai đoạn gian hàng mới); shop B mới được duyệt.
  const sellerA = await prisma.seller.upsert({
    where: { userId: shopA.id },
    update: {},
    create: { userId: shopA.id, shopName: 'Shop A Thời trang', pickupAddress: 'Kho A, TP.HCM', status: 'ACTIVE', approvedAt: new Date(Date.now() - 120 * DAY) },
  });
  const sellerB = await prisma.seller.upsert({
    where: { userId: shopB.id },
    update: {},
    create: { userId: shopB.id, shopName: 'Shop B Điện tử', pickupAddress: 'Kho B, Hà Nội', status: 'ACTIVE', approvedAt: new Date(Date.now() - 5 * DAY) },
  });

  const cats = [
    ['Thời trang', 'thoi-trang', '0.0600'],
    ['Điện tử', 'dien-tu', '0.0300'],
    ['Gia dụng', 'gia-dung', '0.0500'],
    ['Mỹ phẩm', 'my-pham', '0.0800'],
  ] as const;
  for (const [name, slug, rate] of cats) {
    await prisma.category.upsert({ where: { slug }, update: {}, create: { name, slug, commissionRate: new Prisma.Decimal(rate) } });
  }
  const cat = Object.fromEntries((await prisma.category.findMany()).map((c) => [c.slug, c.id]));

  if ((await prisma.product.count()) === 0) {
    await prisma.product.createMany({
      data: [
        { sellerId: sellerA.id, categoryId: cat['thoi-trang'], name: 'Áo thun cotton', price: 199000n, stock: 100 },
        { sellerId: sellerA.id, categoryId: cat['thoi-trang'], name: 'Quần jean slim', price: 459000n, stock: 50 },
        { sellerId: sellerA.id, categoryId: cat['my-pham'], name: 'Son dưỡng môi', price: 129000n, stock: 200 },
        { sellerId: sellerB.id, categoryId: cat['dien-tu'], name: 'Tai nghe bluetooth', price: 690000n, stock: 30 },
        { sellerId: sellerB.id, categoryId: cat['dien-tu'], name: 'Sạc nhanh 20W', price: 250000n, stock: 80 },
      ],
    });
  }

  const now = Date.now();
  const vouchers: Prisma.VoucherCreateInput[] = [
    {
      code: 'SAN50K', ownerType: 'platform', discountType: 'fixed', discountValue: 50000n, minOrderValue: 300000n,
      totalLimit: 1000, perUserLimit: 2, scopeType: 'platform', startsAt: new Date(now - DAY), endsAt: new Date(now + 30 * DAY),
    },
    {
      code: 'SAN10PT', ownerType: 'platform', discountType: 'percent', discountValue: 10n, maxDiscount: 100000n, minOrderValue: 0n,
      totalLimit: 500, perUserLimit: 1, scopeType: 'platform', startsAt: new Date(now - DAY), endsAt: new Date(now + 30 * DAY),
    },
    {
      code: 'SHOPA20K', ownerType: 'seller', sellerId: sellerA.id, discountType: 'fixed', discountValue: 20000n, minOrderValue: 200000n,
      totalLimit: 100, perUserLimit: 1, scopeType: 'shop', scopeId: sellerA.id, startsAt: new Date(now - DAY), endsAt: new Date(now + 30 * DAY),
    },
  ];
  for (const v of vouchers) await prisma.voucher.upsert({ where: { code: v.code }, update: {}, create: v });
}

if (require.main === module) {
  const url = process.env.MIGRATE_DATABASE_URL ?? process.env.DATABASE_URL;
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  seed(prisma)
    .then(() => console.log(`Đã nạp dữ liệu mẫu. Mật khẩu thử nghiệm: xem SEED_PASSWORD trong prisma/seed.ts`))
    .finally(() => prisma.$disconnect());
}
