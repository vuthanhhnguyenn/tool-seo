// The owner's own Claude as the AI of the tool: the model each flow uses, and the password that opens it.
import { ClaudeModelSchema, DEFAULT_CLAUDE_MODEL, type ClaudeModel } from "@seo/shared";

export type ClaudeFlow = "writing" | "research" | "competitors";

const OFF = "off";
const MODEL = "seo.claude.";
const PASSWORD = "my-assistant-password";
const CHANGED = "my-claude-changed";

/** Storage can be disabled: then the choice is made again after a reload. */
function read(store: "localStorage" | "sessionStorage", key: string): string {
  try {
    return window[store].getItem(key) ?? "";
  } catch {
    return "";
  }
}
function write(store: "localStorage" | "sessionStorage", key: string, value: string) {
  try {
    window[store].setItem(key, value);
  } catch {
    /* chosen again next time */
  }
}

// Headers carry only ASCII.
export const ownerHeaders = (password: string) => ({ "x-admin-password": encodeURIComponent(password) });

/** Forgotten when the tab closes. */
export const savedPassword = {
  get: () => read("sessionStorage", PASSWORD),
  set: (value: string) => {
    write("sessionStorage", PASSWORD, value);
    window.dispatchEvent(new Event(CHANGED));
  },
};

export const myClaude = {
  /** Null: this flow uses a shared model. The password may still be missing. */
  get(flow: ClaudeFlow = "writing"): ClaudeModel | null {
    const saved = read("localStorage", MODEL + flow);
    return saved === OFF ? null : (ClaudeModelSchema.safeParse(saved).data ?? DEFAULT_CLAUDE_MODEL);
  },
  set(model: ClaudeModel | null, flow: ClaudeFlow = "writing") {
    write("localStorage", MODEL + flow, model ?? OFF);
    window.dispatchEvent(new Event(CHANGED));
  },
  subscribe(listener: () => void) {
    window.addEventListener(CHANGED, listener);
    return () => window.removeEventListener(CHANGED, listener);
  },
};

/** AI steps outside the three flows; they follow the choice made for writing. */
const LIKE_WRITING = /^(images\/suggestions|rules\/manage\/playground\/)/;

export const flowOf = (path: string): ClaudeFlow | undefined =>
  LIKE_WRITING.test(path) ? "writing" : (["writing", "research", "competitors"] as const).find((flow) => path.startsWith(`${flow}/`));

/** The owner's Claude is chosen and open in this tab, so the flow uses it and not a shared model. */
export const usesMyClaude = (flow: ClaudeFlow) => typeof window !== "undefined" && Boolean(myClaude.get(flow) && savedPassword.get());

/** Sent with every call of a flow that uses the owner's Claude; the BE checks the password. */
export function myClaudeHeaders(path: string): Record<string, string> {
  const flow = flowOf(path);
  if (!flow || !usesMyClaude(flow)) return {};
  return { "x-claude-model": myClaude.get(flow)!, ...ownerHeaders(savedPassword.get()) };
}

/** The calls that make the AI work. */
const STARTS_AI: Record<ClaudeFlow, RegExp> = {
  writing: /\/(series|generate|regenerate|suggest|ai-edit|chat|fix|review|ideas|images|find|understanding|drop-missing|generate-text|ask|many|suggestions|stress-test|\d+\/write)$/,
  research: /^research\/runs(\/\d+\/(rerun|resume|assign|map|locations))?$/,
  competitors: /^competitors\/runs\/\d+\/(serp|domain-keywords|domains|select|comparison|insights|rerun|reading|candidates\/extract|reference-outline(\/ai-edit)?|semantic-keywords\/generate|reviews)$/,
};
export const startsAi = (path: string) => {
  const flow = flowOf(path);
  return Boolean(flow && STARTS_AI[flow].test(path));
};

/** "shared": use the shared model from now on. */
export type GateAnswer = "opened" | "shared" | "cancelled";
let askPassword: ((flow: ClaudeFlow) => Promise<GateAnswer>) | null = null;
let asking: Promise<GateAnswer> | null = null;

/** The dialog on the page registers itself here. */
export function onPasswordNeeded(ask: (flow: ClaudeFlow) => Promise<GateAnswer>) {
  askPassword = ask;
  return () => {
    if (askPassword === ask) askPassword = null;
  };
}

/** The work each flow gives the AI, as the user knows it. */
export const FLOW_WORK: Record<ClaudeFlow, string> = { writing: "viết bài", research: "nghiên cứu từ khóa", competitors: "đọc bài top" };

/** The owner's Claude is chosen for this flow but its password was not typed in this tab. */
export const isLocked = (flow: ClaudeFlow) => Boolean(myClaude.get(flow)) && !savedPassword.get();

export const lockedMessage = (flow: ClaudeFlow) =>
  `Phần ${FLOW_WORK[flow]} đang chọn Claude của bạn nên cần mật khẩu trang Trợ lý riêng. Bấm lại để nhập, hoặc đổi sang AI chung như Gemini, loại không cần mật khẩu.`;

/** Asks for the password once, even when several calls start together. False: the user closed the dialog. */
export async function openMyClaude(flow: ClaudeFlow): Promise<boolean> {
  if (typeof window === "undefined" || !myClaude.get(flow) || savedPassword.get()) return true;
  if (!askPassword) return true;
  asking ??= askPassword(flow).finally(() => {
    asking = null;
  });
  const answer = await asking;
  if (answer === "shared") myClaude.set(null, flow);
  return answer !== "cancelled";
}

/** Before a call that makes the AI work, so a chosen but locked Claude is never swapped for a shared model unnoticed. Null: go on at once. */
export function readyForAi(path: string, method: string): Promise<void> | null {
  const flow = flowOf(path);
  if (method !== "POST" || !flow || !startsAi(path) || !myClaude.get(flow) || savedPassword.get()) return null;
  return openMyClaude(flow).then((ready) => {
    if (!ready) throw new Error(lockedMessage(flow));
  });
}
