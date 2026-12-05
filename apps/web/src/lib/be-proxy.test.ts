import { describe, expect, it } from "vitest";
import { forwardToBe, timeoutFor } from "./be-proxy";

const env = { BE_URL: "http://be", BE_API_KEY: "k", AUTH_ENABLED: "true", AUTH_SECRET: "s".repeat(32) };
const req = { method: "GET", path: ["jobs", "1"], search: "?a=1", userEmail: "a@x.vn" };

function spyFetch(response: Response) {
  const seen = { url: "", headers: new Headers() };
  const impl = (async (url: string, init: RequestInit) => {
    seen.url = url;
    seen.headers = new Headers(init.headers);
    return response;
  }) as unknown as typeof fetch;
  return Object.assign(impl, { seen });
}

describe("forwardToBe", () => {
  it("forwards path, query and auth headers, never browser cookies", async () => {
    const f = spyFetch(new Response("{}", { status: 200 }));
    await forwardToBe(req, env, f);
    expect(f.seen.url).toBe("http://be/jobs/1?a=1");
    expect(f.seen.headers.get("x-api-key")).toBe("k");
    expect(f.seen.headers.get("x-user-email")).toBe("a@x.vn");
    expect(f.seen.headers.get("authorization")).toMatch(/^Bearer /);
    expect(f.seen.headers.get("cookie")).toBeNull();
    expect(f.seen.headers.get("cf-access-client-id")).toBeNull();
  });

  it("adds CF Access headers only when both are set", async () => {
    const one = spyFetch(new Response("{}"));
    await forwardToBe(req, { ...env, CF_ACCESS_CLIENT_ID: "id" }, one);
    expect(one.seen.headers.get("cf-access-client-id")).toBeNull();

    const both = spyFetch(new Response("{}"));
    await forwardToBe(req, { ...env, CF_ACCESS_CLIENT_ID: "id", CF_ACCESS_CLIENT_SECRET: "sec" }, both);
    expect(both.seen.headers.get("cf-access-client-id")).toBe("id");
    expect(both.seen.headers.get("cf-access-client-secret")).toBe("sec");
  });

  it("keeps legacy headers without adding JWT when auth is disabled", async () => {
    const f = spyFetch(new Response("{}"));
    await forwardToBe(req, { ...env, AUTH_ENABLED: "false" }, f);
    expect(f.seen.headers.get("authorization")).toBeNull();
    expect(f.seen.headers.get("x-user-email")).toBe("a@x.vn");
  });

  it("passes through BE status and body", async () => {
    const r = await forwardToBe(req, env, spyFetch(new Response('{"code":"X"}', { status: 404 })));
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ code: "X" });
  });

  it("returns 502 BE_UNREACHABLE when fetch rejects", async () => {
    const r = await forwardToBe(req, env, async () => {
      throw new TypeError("fetch failed");
    });
    expect(r.status).toBe(502);
    expect(await r.json()).toMatchObject({ code: "BE_UNREACHABLE" });
  });

  it("returns 502 for a stale tunnel answering with a Cloudflare error page", async () => {
    const r = await forwardToBe(req, env, spyFetch(new Response("<html>", { status: 530 })));
    expect(r.status).toBe(502);
    expect(await r.json()).toMatchObject({ code: "BE_UNREACHABLE" });
  });

  it("passes an event stream on without waiting for it to end", async () => {
    let close = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode("event: status\n\n"));
        close = () => c.close();
      },
    });
    const upstream = new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8" } });
    const r = await forwardToBe({ ...req, path: ["writing", "x"] }, env, spyFetch(upstream));
    expect(r.headers.get("cache-control")).toBe("no-cache");
    const first = await r.body!.getReader().read();
    expect(new TextDecoder().decode(first.value)).toBe("event: status\n\n");
    close();
  });

  it("gives writing requests five minutes and everything else fifteen seconds", () => {
    expect(timeoutFor(["writing", "articles"])).toBe(300_000);
    expect(timeoutFor(["research"])).toBe(15_000);
  });

  it("refuses dot segments and encodes the others", async () => {
    const f = spyFetch(new Response("{}"));
    const r = await forwardToBe({ ...req, path: ["jobs", ".."] }, env, f);
    expect(r.status).toBe(400);
    expect(f.seen.url).toBe("");
    await forwardToBe({ ...req, path: ["jobs", "x?y#z"], search: "" }, env, f);
    expect(f.seen.url).toBe("http://be/jobs/x%3Fy%23z");
  });
});
