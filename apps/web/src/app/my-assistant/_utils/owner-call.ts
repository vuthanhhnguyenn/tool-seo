import { callBe } from "@/lib/be-client";
import { ownerHeaders, savedPassword } from "@/lib/my-claude";

export { ownerHeaders, savedPassword };

type Schema<T> = { parse(data: unknown): T };
export type OwnerCall = <T>(schema: Schema<T>, path: string, method?: string, body?: unknown) => Promise<T>;

export const ownerCall =
  (password: string): OwnerCall =>
  (schema, path, method = "GET", body) =>
    callBe(schema, `claude-cli/${path}`, {
      method,
      headers: { ...ownerHeaders(password), ...(body !== undefined && { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
