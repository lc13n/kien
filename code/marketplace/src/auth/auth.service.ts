import { Inject, Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'node:crypto';
import * as jwt from 'jsonwebtoken';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { AppError } from '../common/errors';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import type { RoleCode } from './auth.types';
import type { LoginDto, RegisterDto } from './auth.dto';
import { revokedAfterKey } from './jwt.strategy';

const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
// Băm giả để thời gian phản hồi không lộ việc tài khoản có tồn tại hay không.
const DUMMY_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8.cN4W5hFpZq4Q9o4b1dQ6y8m2eK1K';

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async register(dto: RegisterDto): Promise<{ user_id: number }> {
    if (!dto.email && !dto.phone) throw new AppError('VALIDATION_ERROR', { fields: ['email hoặc phone'] });
    const passwordHash = await bcrypt.hash(dto.password, 10);
    const buyerRole = await this.prisma.role.findUniqueOrThrow({ where: { code: 'buyer' } });
    try {
      const user = await this.prisma.user.create({
        data: {
          email: dto.email ?? null,
          phone: dto.phone ?? null,
          passwordHash,
          fullName: dto.full_name,
          roles: { create: { roleId: buyerRole.id } },
          buyerProfile: { create: {} },
        },
      });
      return { user_id: user.id };
    } catch (e: unknown) {
      if ((e as { code?: string }).code === 'P2002') throw new AppError('EMAIL_OR_PHONE_TAKEN');
      throw e;
    }
  }

  async login(dto: LoginDto): Promise<IssuedTokens> {
    const user = await this.prisma.user.findFirst({ where: { OR: [{ email: dto.login }, { phone: dto.login }] } });
    const ok = await bcrypt.compare(dto.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok || !user.isActive) throw new AppError('INVALID_CREDENTIALS');
    return this.issue(user.id);
  }

  /** Xoay vòng: xóa mã cũ có điều kiện; 0 dòng nghĩa là mã đã dùng hoặc hết hạn. */
  async refresh(refreshToken: string | undefined): Promise<IssuedTokens> {
    if (!refreshToken) throw new AppError('INVALID_REFRESH_TOKEN');
    const rows = await this.prisma.$queryRaw<{ user_id: number }[]>`
      DELETE FROM refresh_tokens
      WHERE token_hash = ${hashToken(refreshToken)} AND expires_at > now()
      RETURNING user_id`;
    if (rows.length === 0) throw new AppError('INVALID_REFRESH_TOKEN');
    const user = await this.prisma.user.findUnique({ where: { id: rows[0].user_id } });
    if (!user || !user.isActive) throw new AppError('INVALID_REFRESH_TOKEN');
    return this.issue(user.id);
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    await this.prisma.refreshToken.deleteMany({ where: { tokenHash: hashToken(refreshToken) } });
  }

  /** Gọi khi khóa tài khoản hoặc đổi vai trò: mã truy cập phát trước mốc này bị từ chối (thiết kế 7.3). */
  async revokeUser(userId: number): Promise<void> {
    const marker = Math.floor(Date.now() / 1000) + 1;
    await this.redis.client.set(revokedAfterKey(String(userId)), String(marker), 'EX', this.cfg.jwt.accessTtlSeconds);
    await this.prisma.refreshToken.deleteMany({ where: { userId } });
  }

  async issue(userId: number): Promise<IssuedTokens> {
    const roles = await this.prisma.userRole.findMany({ where: { userId }, include: { role: true } });
    const accessToken = jwt.sign({ roles: roles.map((r) => r.role.code as RoleCode) }, this.cfg.jwt.privateKey, {
      algorithm: 'RS256',
      subject: String(userId), // sub là chuỗi (CONSTRAINTS 3.2)
      issuer: this.cfg.jwt.issuer,
      audience: this.cfg.jwt.audience,
      expiresIn: this.cfg.jwt.accessTtlSeconds,
    });
    const refreshToken = randomBytes(32).toString('base64url');
    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: hashToken(refreshToken),
        expiresAt: new Date(Date.now() + this.cfg.jwt.refreshTtlSeconds * 1000),
      },
    });
    return { accessToken, refreshToken, expiresIn: this.cfg.jwt.accessTtlSeconds };
  }
}
