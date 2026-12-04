import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { ENV, Env } from '../config/env';

type RequestWithUser = {
  headers: Record<string, string | string[] | undefined>;
  userEmail?: string | null;
};

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<RequestWithUser>();
    const provided = req.headers['x-api-key'];

    if (
      typeof provided !== 'string' ||
      !this.matches(provided, this.env.API_KEY)
    ) {
      throw new UnauthorizedException('Invalid API key');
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
