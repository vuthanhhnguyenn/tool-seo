// The owner's own Claude as the AI of the writing pages: which model is chosen, and the password that opens it.
import { ClaudeModelSchema, type ClaudeModel } from "@seo/shared";

const MODEL = "seo.writing.claude";
const PASSWORD = "my-assistant-password";
const CHANGED = "my-claude-changed";

/** Both last until the tab closes. Storage can be disabled: then the owner chooses again after a reload. */
function read(key: string): string {
  try {
    return sessionStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}
function write(key: string, value: string) {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch {
    /* chosen again next time */
  }
}

// Headers carry only ASCII.
export const ownerHeaders = (password: string) => ({ "x-admin-password": encodeURIComponent(password) });

export const savedPassword = { get: () => read(PASSWORD), set: (value: string) => write(PASSWORD, value) };

export const myClaude = {
  get: (): ClaudeModel | null => ClaudeModelSchema.safeParse(read(MODEL)).data ?? null,
  set(model: ClaudeModel | null) {
    write(MODEL, model ?? "");
    window.dispatchEvent(new Event(CHANGED));
  },
  subscribe(listener: () => void) {
    window.addEventListener(CHANGED, listener);
    return () => window.removeEventListener(CHANGED, listener);
  },
};

/** The owner's Claude is chosen and open in this tab, so the writing pages use it and not a shared model. */
export const ownerIsWriting = () => typeof window !== "undefined" && Boolean(myClaude.get() && savedPassword.get());

/** Sent with every call of the writing pages while the owner's Claude is chosen; the BE checks the password. */
export function myClaudeHeaders(path: string): Record<string, string> {
  if (typeof window === "undefined" || !path.startsWith("writing/")) return {};
  const model = myClaude.get();
  const password = savedPassword.get();
  return model && password ? { "x-claude-model": model, ...ownerHeaders(password) } : {};
}
