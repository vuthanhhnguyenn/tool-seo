import { callBe } from "@/lib/be-client";

type Schema<T> = { parse(data: unknown): T };
export type OwnerCall = <T>(schema: Schema<T>, path: string, method?: string, body?: unknown) => Promise<T>;

// Headers carry only ASCII.
export const ownerHeaders = (password: string) => ({ "x-admin-password": encodeURIComponent(password) });

export const ownerCall =
  (password: string): OwnerCall =>
  (schema, path, method = "GET", body) =>
    callBe(schema, `claude-cli/${path}`, {
      method,
      headers: { ...ownerHeaders(password), ...(body !== undefined && { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

const KEY = "my-assistant-password";

/** Kept until the tab closes, so a reload does not lock the page. Storage can be disabled. */
export const savedPassword = {
  get(): string {
    try {
      return sessionStorage.getItem(KEY) ?? "";
    } catch {
      return "";
    }
  },
  set(value: string) {
    try {
      if (value) sessionStorage.setItem(KEY, value);
      else sessionStorage.removeItem(KEY);
    } catch {
      /* typed again after a reload */
    }
  },
};
