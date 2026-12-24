import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  HttpException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { ENV, type Env } from '../config/env';

const WINDOW_MS = 60_000;
const MAX_WRONG = 10;
const digest = (value: string) => createHash('sha256').update(value).digest();

/**
 * The web proxy adds the API key for every visitor and login may be off, so pages that
 * change keys ask for a password of their own. Without ADMIN_PASSWORD they stay locked.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  protected readonly wrongPassword: string = 'Mật khẩu quản trị không đúng';
  private wrong: number[] = [];

  constructor(@Inject(ENV) private readonly env: Env) {}

  canActivate(context: ExecutionContext): boolean {
    return this.check(
      context.switchToHttp().getRequest<{
        headers: Record<string, string | string[] | undefined>;
      }>().headers['x-admin-password'],
    );
  }

  /** Throws unless the header carries the right password. */
  check(given: string | string[] | undefined): true {
    if (!this.env.ADMIN_PASSWORD)
      throw new ForbiddenException({
        code: 'ADMIN_NOT_CONFIGURED',
        message:
          'Trang quản trị đang khóa. Đặt biến ADMIN_PASSWORD (từ 12 ký tự) cho API rồi mở lại.',
      });
    const now = Date.now();
    this.wrong = this.wrong.filter((at) => now - at < WINDOW_MS);
    if (this.wrong.length >= MAX_WRONG)
      throw new HttpException(
        {
          code: 'TOO_MANY_ATTEMPTS',
          message: 'Nhập sai quá nhiều lần, chờ một phút rồi thử lại.',
        },
        429,
      );
    let password = '';
    try {
      // Headers carry only ASCII, so the page sends the password percent-encoded.
      password = typeof given === 'string' ? decodeURIComponent(given) : '';
    } catch {
      /* not encoded: counted as wrong */
    }
    if (timingSafeEqual(digest(password), digest(this.env.ADMIN_PASSWORD)))
      return true;
    this.wrong.push(now);
    throw new ForbiddenException({
      code: 'ADMIN_PASSWORD_WRONG',
      message: this.wrongPassword,
    });
  }
}
