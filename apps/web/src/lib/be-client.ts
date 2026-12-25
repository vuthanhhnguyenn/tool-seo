// Browser side: talks only to this app's /api/be proxy and validates what comes back.
import { ErrorResponseSchema } from "@seo/shared";
import { aiModelHeaders } from "./ai-model";
import { myClaudeHeaders, readyForAi } from "./my-claude";

export class BeHttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "BeHttpError";
  }
}

export async function callBe<T>(schema: { parse(data: unknown): T }, path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  const attempts = method === "GET" ? 3 : 1;
  let lastNetworkError: unknown = null;
  await readyForAi(path, method);
  const claude = myClaudeHeaders(path);

  for (let attempt = 0; attempt < attempts; attempt++) {
    const controller = new AbortController();
    // Claude Code takes longer than a plain API.
    const timeoutMs = method !== "GET" && "x-claude-model" in claude
      ? 290000
      : path.startsWith("writing/")
      ? 150000
      : path === "images/suggestions"
        ? 210000
      : path.includes("ai-edit") ||
          path.includes("semantic-keywords") ||
          path.includes("playground")
        ? 65000
        : 30000;
    const timeout = globalThis.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`/api/be/${path}`, {
        cache: "no-store",
        ...init,
        headers: { ...aiModelHeaders(path), ...claude, ...Object.fromEntries(new Headers(init?.headers)) },
        signal: init?.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal,
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const error = ErrorResponseSchema.safeParse(data);
        const nestErrorMessage =
          typeof data === "object" &&
          data !== null &&
          "message" in data &&
          typeof data.message === "string"
            ? data.message
            : null;
        const detailErrorMessage =
          typeof data === "object" &&
          data !== null &&
          "detail" in data &&
          typeof data.detail === "string"
            ? data.detail
            : null;
        throw new BeHttpError(
          response.status,
          error.success && error.data.message.trim()
            ? error.data.message
            : nestErrorMessage?.trim() || detailErrorMessage?.trim() || `BE trả về lỗi ${response.status}`,
        );
      }
      return schema.parse(data);
    } catch (cause) {
      lastNetworkError = cause;
      const networkFailure =
        cause instanceof TypeError ||
        (cause instanceof DOMException && cause.name === "AbortError");
      if (networkFailure && attempt < attempts - 1) {
        await new Promise((resolve) => globalThis.setTimeout(resolve, 500 * (attempt + 1)));
        continue;
      }
      if (networkFailure) {
        throw new Error(
          "Không kết nối được máy chủ. Máy chủ có thể đang khởi động lại, đợi khoảng 1 phút rồi thử lại.",
        );
      }
      throw cause;
    } finally {
      globalThis.clearTimeout(timeout);
    }
  }

  throw lastNetworkError instanceof Error
    ? lastNetworkError
    : new Error("Không kết nối được backend.");
}

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : "Lỗi không xác định");
