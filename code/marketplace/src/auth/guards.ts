import { CanActivate, ExecutionContext, Inject, Injectable, mixin, Type } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { APP_CONFIG, type AppConfig } from '../config/config';
import { AppError } from '../common/errors';
import { safeEqual } from '../common/secure-compare';
import type { AuthUser, RoleCode } from './auth.types';
import { ROLES_KEY } from './roles.decorator';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<T>(err: unknown, user: T): T {
    if (err) throw err;
    if (!user) throw new AppError('UNAUTHORIZED');
    return user;
  }
}

/** RBAC là lớp đầu; quyền theo đối tượng kiểm tra tiếp trong service (thiết kế 3.2). */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<RoleCode[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!required || required.length === 0) return true;
    const user = ctx.switchToHttp().getRequest().user as AuthUser | undefined;
    if (!user || !user.roles.some((r) => required.includes(r))) throw new AppError('FORBIDDEN');
    return true;
  }
}

type ServiceTokenName = 'securitySvcToken';

/** Mã dịch vụ riêng cho từng chiều gọi, so sánh thời gian hằng (thiết kế 7.7). */
export function ServiceTokenGuard(name: ServiceTokenName): Type<CanActivate> {
  @Injectable()
  class Guard implements CanActivate {
    constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

    canActivate(ctx: ExecutionContext): boolean {
      const header = String(ctx.switchToHttp().getRequest().headers['authorization'] ?? '');
      const token = header.startsWith('Bearer ') ? header.slice(7) : '';
      if (!token || !safeEqual(token, this.cfg.services[name])) throw new AppError('UNAUTHORIZED');
      return true;
    }
  }
  return mixin(Guard);
}
