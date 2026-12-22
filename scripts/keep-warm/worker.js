/**
 * Cloudflare Worker "hupuna-seo-keep-warm": giữ web, API và Writer của tool-seo luôn "thức"
 * để vào test không phải chờ máy chủ khởi động lại.
 *
 * Dịch vụ được ping
 * - Web Next.js (Vercel) → API Nest: gọi /api/be/health của web. Request đi qua hàm Vercel
 *   rồi tới API Nest, nên làm ấm cả hai và kiểm tra luôn MongoDB/Redis.
 * - API Nest (Render): tool-seo-api.onrender.com/health.
 * - Writer Python/FastAPI (Render): tool-seo-writer.onrender.com/writing/health.
 *   Gói free của Render ngủ sau 15 phút không có request; lần gọi đầu sau khi ngủ mất
 *   ~45–60 giây (đo ngày 21/12/2026: Writer mất 44,7 giây).
 *
 * Lịch chạy (Cron Trigger, giờ UTC; giờ Việt Nam = UTC+7), khai báo trong wrangler.toml:
 *   "*\/5 1-11 * * mon-sat" → 5 phút/lần, 8:00–18:59 giờ VN, thứ 2 đến thứ 7.
 * Chỉ ping giờ hành chính vì gói free Render có 750 giờ chạy/tháng cho cả tài khoản:
 * giữ API và Writer thức 24/7 tốn ~1.490 giờ, hết hạn mức khoảng giữa tháng và Render
 * tạm dừng service tới đầu tháng sau. Lịch này tốn ~610 giờ.
 * Lên gói Starter thì đổi cron thành "*\/5 * * * *" để thức 24/7.
 *
 * Secret tuỳ chọn API_KEY (cùng giá trị API_KEY của API Nest và Writer):
 * - Có: API và Writer trả 200 kèm trạng thái.
 * - Không: hai dịch vụ này trả 401, nhưng request vẫn tới ứng dụng nên vẫn được đánh thức.
 *
 * Chi phí Cloudflare: ~200 lượt gọi/ngày, nằm trong gói miễn phí (100.000 lượt/ngày).
 */

// Danh sách đường dẫn cần ping.
// key: tên header mang API_KEY (chỉ gửi khi đã đặt secret API_KEY).
const TARGETS = [
  // Web trên Vercel → proxy tới API Nest (không cần khoá khi AUTH_ENABLED=false).
  { name: "web-vercel", url: "https://tool-seo-web.vercel.app/api/be/health" },
  // API Nest trên Render: mọi route kể cả /health cần header x-api-key.
  { name: "api-nest", url: "https://tool-seo-api.onrender.com/health", key: "x-api-key" },
  // Writer Python (FastAPI) trên Render: /writing/health cần header x-internal-key.
  { name: "writer-python", url: "https://tool-seo-writer.onrender.com/writing/health", key: "x-internal-key" },
];

// Gọi một đường dẫn, trả về trạng thái và thời gian phản hồi.
// Khi Render đang đánh thức service (hoặc đang deploy), nó trả ngay 502 kèm header
// x-render-routing: no-deploy thay vì giữ request. Lần ping đó vẫn đánh thức service,
// nên ta gọi lại mỗi 5 giây tới khi ứng dụng trả lời (dưới 500) hoặc hết 90 giây.
const DEADLINE_MS = 90_000;
const RETRY_MS = 5_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ping(target, env) {
  const started = Date.now();
  const headers = { "user-agent": "hupuna-seo-keep-warm/1.1", "cache-control": "no-cache" };
  if (target.key && env.API_KEY) headers[target.key] = env.API_KEY;
  let attempts = 0;
  let last = { status: 0, routing: null, error: null };
  while (Date.now() - started < DEADLINE_MS) {
    attempts += 1;
    // Tham số warm= khác nhau mỗi lần để đi thẳng tới máy chủ, không dừng ở cache CDN.
    const url = `${target.url}${target.url.includes("?") ? "&" : "?"}warm=${Date.now()}`;
    try {
      const res = await fetch(url, {
        headers,
        cf: { cacheTtl: 0 },
        signal: AbortSignal.timeout(Math.max(1_000, DEADLINE_MS - (Date.now() - started))),
      });
      last = { status: res.status, routing: res.headers.get("x-render-routing"), error: null };
      // Dưới 500 (kể cả 401) nghĩa là ứng dụng đã thức và trả lời.
      if (res.status < 500) break;
    } catch (err) {
      last = { status: 0, routing: null, error: String(err && err.message ? err.message : err) };
    }
    await sleep(RETRY_MS);
  }
  return {
    name: target.name,
    status: last.status,
    awake: last.status > 0 && last.status < 500,
    ms: Date.now() - started,
    attempts,
    ...(last.routing ? { renderRouting: last.routing } : {}),
    ...(last.error ? { error: last.error } : {}),
  };
}

// Ping song song mọi đường dẫn và ghi log (xem ở tab Logs của worker).
async function pingAll(env) {
  const results = await Promise.all(TARGETS.map((t) => ping(t, env)));
  console.log(JSON.stringify({ at: new Date().toISOString(), results }));
  return results;
}

export default {
  // Chạy theo lịch (Cron Trigger).
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(pingAll(env));
  },
  // Mở địa chỉ *.workers.dev của worker để ping thử một lượt và xem kết quả.
  async fetch(_request, env) {
    return Response.json({ results: await pingAll(env) });
  },
};
