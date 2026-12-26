import { useSyncExternalStore } from "react";

const KEY = "seo.images.auto-accept";
const CHANGED = "images-auto-accept-changed";

function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", listener);
  };
}
/** Storage can be disabled: then pictures wait for a look, which is the safe side. */
function read(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

/** Whether new AI pictures go into the article without being looked at first. Kept per browser, off until chosen. */
export function useAutoAccept() {
  const on = useSyncExternalStore(subscribe, read, () => false);
  const set = (next: boolean) => {
    try {
      if (next) window.localStorage.setItem(KEY, "on");
      else window.localStorage.removeItem(KEY);
    } catch {
      /* stays off */
    }
    window.dispatchEvent(new Event(CHANGED));
  };
  return { on, set };
}
