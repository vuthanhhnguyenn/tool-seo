import {
  ForbiddenException,
  Inject,
  Injectable,
  type ExecutionContext,
} from '@nestjs/common';
import { AdminGuard } from '../../core/auth/admin.guard';
import { ENV, type Env } from '../../core/config/env';

/**
 * Only the owner of the Claude account gets in: a subscription may not serve other people,
 * and the web app itself has no login. Same check as the AI settings page, own password.
 */
@Injectable()
export class OwnerGuard extends AdminGuard {
  constructor(@Inject(ENV) env: Env) {
    super({ ...env, ADMIN_PASSWORD: env.CLAUDE_CLI_PASSWORD });
    this.configured = env.CLAUDE_CLI_PASSWORD !== '';
  }

  protected override readonly wrongPassword =
    'Mật khẩu trợ lý riêng không đúng';
  private readonly configured: boolean;

  override canActivate(context: ExecutionContext): boolean {
    if (!this.configured)
      throw new ForbiddenException({
        code: 'CLAUDE_CLI_NOT_CONFIGURED',
        message:
          'Trợ lý riêng đang khóa. Đặt biến CLAUDE_CLI_PASSWORD (từ 12 ký tự) cho API rồi mở lại.',
      });
    return super.canActivate(context);
  }
}
