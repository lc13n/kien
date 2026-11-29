import { Inject, Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { AppError } from '../common/errors';
import { RedisService } from '../common/redis.service';
import type { AccessTokenPayload, AuthUser } from './auth.types';

export const revokedAfterKey = (sub: string) => `auth:revoked_after:${sub}`;

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    @Inject(APP_CONFIG) cfg: AppConfig,
    private readonly redis: RedisService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      secretOrKey: cfg.jwt.publicKey,
      // Chỉ định rõ thuật toán chấp nhận, chặn tấn công đổi thuật toán (CONSTRAINTS 3.3).
      algorithms: ['RS256'],
      issuer: cfg.jwt.issuer,
      audience: cfg.jwt.audience,
      ignoreExpiration: false,
    });
  }

  async validate(payload: AccessTokenPayload): Promise<AuthUser> {
    if (typeof payload.sub !== 'string' || !/^\d+$/.test(payload.sub)) throw new AppError('UNAUTHORIZED');
    // Thu hồi: mã có iat trước mốc lưu trong Redis bị từ chối (thiết kế 7.3).
    const marker = await this.redis.client.get(revokedAfterKey(payload.sub));
    if (marker && payload.iat < Number(marker)) throw new AppError('TOKEN_REVOKED');
    return { userId: Number(payload.sub), sub: payload.sub, roles: payload.roles ?? [] };
  }
}
