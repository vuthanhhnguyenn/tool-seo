import { Inject, Injectable, BadGatewayException } from '@nestjs/common';
import {
  ClusterHandoffSchema,
  signJwt,
  type ClusterHandoff,
} from '@seo/shared';
import { ENV, type Env } from '../../core/config/env';

@Injectable()
export class HandoffClient {
  constructor(@Inject(ENV) private readonly env: Env) {}

  async get(clusterId: number): Promise<ClusterHandoff> {
    const base = `http://127.0.0.1:${this.env.PORT}`;
    // The handoff endpoint is behind the same guard as every route, so with
    // login on this internal call must carry a JWT too.
    const headers: Record<string, string> = { 'x-api-key': this.env.API_KEY };
    if (this.env.AUTH_ENABLED) {
      const now = Math.floor(Date.now() / 1000);
      const jwt = await signJwt(
        { sub: 'internal-handoff', iat: now, exp: now + 60, iss: 'seo-tool' },
        this.env.AUTH_SECRET,
      );
      headers.Authorization = `Bearer ${jwt}`;
    }
    let response: Response;
    try {
      response = await fetch(`${base}/research/clusters/${clusterId}/handoff`, {
        headers,
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new BadGatewayException(
        'Không gọi được endpoint handoff của Keyword Research',
      );
    }

    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const message =
        body && typeof body === 'object' && 'message' in body
          ? String(body.message)
          : `Handoff trả về HTTP ${response.status}`;
      throw new BadGatewayException(message);
    }

    const parsed = ClusterHandoffSchema.safeParse(body);
    if (!parsed.success)
      throw new BadGatewayException(
        'Handoff không hợp lệ theo ClusterHandoffSchema',
      );
    if (parsed.data.clusterId !== clusterId)
      throw new BadGatewayException(
        'Handoff trả về clusterId không khớp yêu cầu',
      );
    return parsed.data;
  }
}
