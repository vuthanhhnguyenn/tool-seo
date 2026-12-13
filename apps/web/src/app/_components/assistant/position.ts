export type Point = { x: number; y: number };
export type Viewport = { width: number; height: number };

export const BUTTON_SIZE = 56;
const INSET = 12;

export function clampPosition(point: Point, { width, height }: Viewport): Point {
  const clamp = (value: number, size: number) => {
    const max = Math.max(0, size - BUTTON_SIZE);
    const inset = Math.min(INSET, max / 2);
    return Math.min(Math.max(value, inset), max - inset);
  };
  return { x: clamp(point.x, width), y: clamp(point.y, height) };
}

export function snapPosition(point: Point, viewport: Viewport): Point {
  const left = point.x + BUTTON_SIZE / 2 < viewport.width / 2;
  return clampPosition({ ...point, x: left ? 0 : viewport.width }, viewport);
}
