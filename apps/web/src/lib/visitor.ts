// Who this browser is to the others using the tool. Everybody shares one login, so the name is the device unless the user types one.

const ID = "hupuna-visitor";
const NAME = "hupuna-visitor-name";
export const MAX_NAME = 40;

export function deviceName(userAgent: string): string {
  const device = /iPhone/.test(userAgent) ? "iPhone"
    : /iPad/.test(userAgent) ? "iPad"
      : /Android/.test(userAgent) ? "Điện thoại Android"
        : /Mac OS/.test(userAgent) ? "Máy Mac"
          : /Windows/.test(userAgent) ? "Máy Windows" : "Máy tính";
  const browser = /Edg/.test(userAgent) ? "Edge"
    : /OPR|Opera/.test(userAgent) ? "Opera"
      : /Chrome|CriOS/.test(userAgent) ? "Chrome"
        : /Firefox|FxiOS/.test(userAgent) ? "Firefox"
          : /Safari/.test(userAgent) ? "Safari" : "";
  return [device, browser].filter(Boolean).join(" · ");
}

const read = (store: () => Storage, key: string) => {
  try { return store().getItem(key); } catch { return null; }
};
const write = (store: () => Storage, key: string, value: string) => {
  try { store().setItem(key, value); } catch { /* Private browsing: ask again next time. */ }
};

let memoryId = "";
/** One per tab, so two tabs of the same person also see each other. */
export function visitorId(): string {
  memoryId ||= read(() => sessionStorage, ID) ?? "";
  if (!memoryId) {
    memoryId = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");
    write(() => sessionStorage, ID, memoryId);
  }
  return memoryId;
}

export const visitorName = () => read(() => localStorage, NAME)?.trim() || deviceName(navigator.userAgent);
export const saveVisitorName = (name: string) => write(() => localStorage, NAME, name.trim().slice(0, MAX_NAME));
