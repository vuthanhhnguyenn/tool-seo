import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ApiKeyGuard } from './api-key.guard';
import { loadEnv, type Env } from '../config/env';
import { signJwt } from '@seo/shared';

const key = 'k'.repeat(32);

const env: Env = loadEnv({ API_KEY: key, MONGODB_URI: 'mongodb://test' });

type FakeRequest = {
  headers: Record<string, string | undefined>;
  userEmail?: string | null;
};

function ctxFromReq(req: FakeRequest): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

function ctx(headers: Record<string, string>): ExecutionContext {
  return ctxFromReq({ headers });
}

const guard = new ApiKeyGuard(env);

describe('ApiKeyGuard', () => {
  it('rejects missing key', async () => {
    await expect(guard.canActivate(ctx({}))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects wrong key of same length', async () => {
    await expect(
      guard.canActivate(ctx({ 'x-api-key': 'x'.repeat(32) })),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects wrong key of different length without throwing RangeError', async () => {
    await expect(guard.canActivate(ctx({ 'x-api-key': 'x' }))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('accepts correct key and attaches user email', async () => {
    const req: FakeRequest = {
      headers: { 'x-api-key': key, 'x-user-email': 'a@hupuna.vn' },
    };

    await expect(guard.canActivate(ctxFromReq(req))).resolves.toBe(true);
    expect(req.userEmail).toBe('a@hupuna.vn');
  });

  it('accepts correct key without user email and attaches null', async () => {
    const req: FakeRequest = { headers: { 'x-api-key': key } };

    await expect(guard.canActivate(ctxFromReq(req))).resolves.toBe(true);
    expect(req.userEmail).toBeNull();
  });

  it('uses JWT subject when API auth is enabled', async () => {
    const secret = 's'.repeat(32);
    const authGuard = new ApiKeyGuard(
      loadEnv({
        API_KEY: key,
        AUTH_ENABLED: 'true',
        AUTH_SECRET: secret,
        MONGODB_URI: 'mongodb://test',
      }),
    );
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      { sub: 'jwt@hupuna.vn', iat: now, exp: now + 300, iss: 'seo-tool' },
      secret,
    );
    const req: FakeRequest = {
      headers: {
        'x-api-key': key,
        authorization: `Bearer ${token}`,
        'x-user-email': 'old@hupuna.vn',
      },
    };
    await expect(authGuard.canActivate(ctxFromReq(req))).resolves.toBe(true);
    expect(req.userEmail).toBe('jwt@hupuna.vn');
  });

  it('rejects missing JWT when API auth is enabled', async () => {
    const authGuard = new ApiKeyGuard(
      loadEnv({
        API_KEY: key,
        AUTH_ENABLED: 'true',
        AUTH_SECRET: 's'.repeat(32),
        MONGODB_URI: 'mongodb://test',
      }),
    );
    await expect(
      authGuard.canActivate(ctx({ 'x-api-key': key })),
    ).rejects.toThrow(UnauthorizedException);
  });
});
