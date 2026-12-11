// Paste into the browser console (or run through the page-script tool) on a page to find layout faults.
// Returns { overflow, wrapped, nestedScroll, clipped }, each a list of short descriptions. Empty lists mean clean.
(() => {
  const name = (el) => `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 3).join(".") : ""} "${(el.textContent || "").trim().slice(0, 30)}"`;
  const out = { overflow: [], wrapped: [], nestedScroll: [], clipped: [] };
  const all = [...document.querySelectorAll("body *")].filter((el) => el.offsetParent !== null || getComputedStyle(el).position === "fixed");
  for (const el of all) {
    // Content of a closed <details> is not on screen.
    const shut = el.closest("details:not([open])");
    if (shut && !el.closest("summary") && el !== shut) continue;
    const s = getComputedStyle(el);
    const scrolls = /(auto|scroll)/.test(s.overflowX);
    if (el.scrollWidth > el.clientWidth + 1 && !scrolls && s.textOverflow !== "ellipsis" && s.overflowX !== "clip" && s.overflowX !== "hidden")
      out.overflow.push(name(el));
    if (s.display.includes("flex") && s.flexDirection.startsWith("row") && s.flexWrap === "nowrap") {
      const tops = new Set([...el.children].filter((c) => c.offsetParent !== null && c.matches("button,a,summary,select,input")).map((c) => c.offsetTop));
      if (tops.size > 1) out.wrapped.push(name(el));
    }
    if (s.display.includes("flex") && s.flexDirection.startsWith("row") && s.flexWrap === "wrap") {
      const kids = [...el.children].filter((c) => c.offsetParent !== null && c.matches("button,a,summary"));
      if (kids.length > 1 && new Set(kids.map((c) => c.offsetTop)).size > 1) out.wrapped.push(name(el));
    }
    if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1 && el !== document.body && el !== document.documentElement)
      out.nestedScroll.push(name(el));
    if (s.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1 && !el.title && !el.closest("[title]")) out.clipped.push(name(el));
  }
  return JSON.stringify(out);
})();
