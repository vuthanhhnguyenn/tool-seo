import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { verifyJwt } from '@seo/shared';
import { ENV, Env } from '../config/env';

type RequestWithUser = {
  headers: Record<string, string | string[] | undefined>;
  userEmail?: string | null;
};

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithUser>();
    const provided = req.headers['x-api-key'];

    if (
      typeof provided !== 'string' ||
      !this.matches(provided, this.env.API_KEY)
    ) {
      throw new UnauthorizedException('Invalid API key');
    }

    if (this.env.AUTH_ENABLED) {
      const authorization = req.headers.authorization;
      const token =
        typeof authorization === 'string' && authorization.startsWith('Bearer ')
          ? authorization.slice(7)
          : undefined;
      const claims = await verifyJwt(token, this.env.AUTH_SECRET);
      if (!claims) throw new UnauthorizedException('Invalid JWT');
      req.userEmail = claims.sub;
      return true;
    }

    const email = req.headers['x-user-email'];
    req.userEmail = typeof email === 'string' ? email : null;
    return true;
  }

  private matches(provided: string, expected: string): boolean {
    const providedBuffer = Buffer.from(provided, 'utf8');
    const expectedBuffer = Buffer.from(expected, 'utf8');
    if (providedBuffer.length !== expectedBuffer.length) return false;
    return timingSafeEqual(providedBuffer, expectedBuffer);
  }
}
