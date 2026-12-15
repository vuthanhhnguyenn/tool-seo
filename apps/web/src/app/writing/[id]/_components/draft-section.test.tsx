import { isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { Marks } from "./draft-section";

const hooks = vi.hoisted(() => ({ values: [] as unknown[], index: 0 }));
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return { ...react, useState(initial: unknown) {
    const index = hooks.index++;
    if (!(index in hooks.values)) hooks.values[index] = initial;
    return [hooks.values[index], (value: unknown) => { hooks.values[index] = value; }];
  } };
});

function clickPlaceholder(node: ReactNode): boolean {
  if (Array.isArray(node)) return node.some(clickPlaceholder);
  if (!isValidElement<{ children?: ReactNode; onClick?: () => void }>(node)) return false;
  if (node.type === "button" && node.props.children === "[CẦN BỔ SUNG: giá]") {
    node.props.onClick?.();
    return true;
  }
  return clickPlaceholder(node.props.children);
}

test("clicking a missing fact opens an inline textarea instead of prompting", () => {
  const prompt = vi.fn();
  vi.stubGlobal("prompt", prompt);
  try {
    const render = () => {
      hooks.index = 0;
      return Marks({ marks: [{ quote: "[CẦN BỔ SUNG: giá]", kind: "missing" }], busy: false,
        fill: async () => true });
    };
    const closed = render();
    expect(renderToStaticMarkup(closed)).not.toContain("<textarea");
    expect(clickPlaceholder(closed)).toBe(true);
    const opened = renderToStaticMarkup(render());
    expect(opened).toContain("<textarea");
    expect(opened).toContain("500");
    expect(opened).toContain(">Điền</button>");
    expect(prompt).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
