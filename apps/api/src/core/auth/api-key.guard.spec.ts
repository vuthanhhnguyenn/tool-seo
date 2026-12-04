import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ApiKeyGuard } from './api-key.guard';
import { loadEnv, type Env } from '../config/env';

const key = 'k'.repeat(32);

const env: Env = loadEnv({ API_KEY: key });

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
  it('rejects missing key', () => {
    expect(() => guard.canActivate(ctx({}))).toThrow(UnauthorizedException);
  });

  it('rejects wrong key of same length', () => {
    expect(() =>
      guard.canActivate(ctx({ 'x-api-key': 'x'.repeat(32) })),
    ).toThrow(UnauthorizedException);
  });

  it('rejects wrong key of different length without throwing RangeError', () => {
    expect(() => guard.canActivate(ctx({ 'x-api-key': 'x' }))).toThrow(
      UnauthorizedException,
    );
  });

  it('accepts correct key and attaches user email', () => {
    const req: FakeRequest = {
      headers: { 'x-api-key': key, 'x-user-email': 'a@hupuna.vn' },
    };

    expect(guard.canActivate(ctxFromReq(req))).toBe(true);
    expect(req.userEmail).toBe('a@hupuna.vn');
  });

  it('accepts correct key without user email and attaches null', () => {
    const req: FakeRequest = { headers: { 'x-api-key': key } };

    expect(guard.canActivate(ctxFromReq(req))).toBe(true);
    expect(req.userEmail).toBeNull();
  });
});
