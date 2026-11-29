import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { AppError, lookupErrorCode } from './errors';

// Mọi lỗi trả về cùng cấu trúc { error: { code, message, details } } (thiết kế 7.6).
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const { status, body } = toErrorBody(exception);
    if (status >= 500) this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    res.status(status).json(body);
  }
}

export function toErrorBody(exception: unknown): { status: number; body: unknown } {
  let code = 'INTERNAL_ERROR';
  let details: Record<string, unknown> = {};
  let status: number | undefined;

  if (exception instanceof AppError) {
    code = exception.code;
    details = exception.details;
  } else if (exception instanceof HttpException) {
    status = exception.getStatus();
    const resp = exception.getResponse() as { message?: unknown };
    if (status === 400) {
      code = 'VALIDATION_ERROR';
      details = { fields: resp?.message ?? [] };
    } else if (status === 401) code = 'UNAUTHORIZED';
    else if (status === 403) code = 'FORBIDDEN';
    else if (status === 404) code = 'NOT_FOUND';
  } else if (exception instanceof Prisma.PrismaClientKnownRequestError && exception.code === 'P2002') {
    code = 'CONFLICT';
    details = { target: exception.meta?.target };
  }

  const entry = lookupErrorCode(code);
  return { status: status ?? entry.http, body: { error: { code, message: entry.message, details } } };
}
