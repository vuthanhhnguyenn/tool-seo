type StagePayload = { jobId: string; attempt: number; leaseToken: string } & Record<string, unknown>;

type StageResponse = { status: number; body: Record<string, unknown> };

async function stageResponse(response: Response): Promise<StageResponse> {
  const raw: unknown = await response.json().catch(() => null);
  const body = typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? raw as Record<string, unknown> : {};
  return { status: response.status, body };
}

function isRecorded(result: StageResponse): boolean {
  return result.status >= 200 && result.status < 300
    && (result.body.status === 'staged' || result.body.status === 'rejected');
}

/** An ambiguous POST is followed only by reading the original attempt. */
export async function requestLiveStage(
  writerUrl: string, apiKey: string, payload: StagePayload, timeout: number,
): Promise<StageResponse> {
  const path = `${writerUrl.replace(/\/$/, '')}/internal/writing/jobs`;
  const headers = { 'x-internal-key': apiKey };
  const posted = await fetch(path, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeout),
  }).then(stageResponse).catch(() => ({ status: 503, body: { code: 'JOB_USAGE_UNKNOWN' } }));
  if (isRecorded(posted) || (posted.status === 422 && posted.body.code === 'JOB_NOT_DISPATCHED')) return posted;

  const original = await fetch(`${path}/${encodeURIComponent(payload.jobId)}/attempts/${payload.attempt}`, {
    method: 'GET',
    headers: { ...headers, 'x-writing-lease': payload.leaseToken },
    signal: AbortSignal.timeout(3_000),
  }).then(stageResponse).catch(() => posted);
  return isRecorded(original) ? original : posted;
}
