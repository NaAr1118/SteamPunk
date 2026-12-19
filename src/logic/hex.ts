// Hex grid math using axial coordinates (q, r) with pointy-top hexes.
// Reference: https://www.redblobgames.com/grids/hexagons/

export interface Hex {
  readonly q: number;
  readonly r: number;
}

/** The six axial directions, clockwise starting from east. */
export const HEX_DIRECTIONS: readonly Hex[] = [
  { q: 1, r: 0 },
  { q: 1, r: -1 },
  { q: 0, r: -1 },
  { q: -1, r: 0 },
  { q: -1, r: 1 },
  { q: 0, r: 1 },
];

export const hex = (q: number, r: number): Hex => ({ q, r });

/** Stable string key, for use in Maps and Sets. */
export const hexKey = (h: Hex): string => `${h.q},${h.r}`;

export const hexEquals = (a: Hex, b: Hex): boolean => a.q === b.q && a.r === b.r;

export const hexAdd = (a: Hex, b: Hex): Hex => ({ q: a.q + b.q, r: a.r + b.r });

export const hexNeighbors = (h: Hex): Hex[] => HEX_DIRECTIONS.map((d) => hexAdd(h, d));

/** Number of steps between two hexes. */
export function hexDistance(a: Hex, b: Hex): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

/** Center of a pointy-top hex in pixels, relative to the hex at (0, 0). */
export function hexToPixel(h: Hex, size: number): { x: number; y: number } {
  return {
    x: size * Math.sqrt(3) * (h.q + h.r / 2),
    y: size * 1.5 * h.r,
  };
}

/** Hex containing a pixel position (inverse of hexToPixel). */
export function pixelToHex(x: number, y: number, size: number): Hex {
  const q = ((Math.sqrt(3) / 3) * x - y / 3) / size;
  const r = ((2 / 3) * y) / size;
  return hexRound(q, r);
}

function hexRound(fq: number, fr: number): Hex {
  const fs = -fq - fr;
  let q = Math.round(fq);
  let r = Math.round(fr);
  const s = Math.round(fs);
  const dq = Math.abs(q - fq);
  const dr = Math.abs(r - fr);
  const ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  // Avoid -0 so keys stay stable.
  return { q: q + 0, r: r + 0 };
}

/** Corner points of a pointy-top hex centered at the origin. */
export function hexCorners(size: number): { x: number; y: number }[] {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 180) * (60 * i - 30);
    return { x: size * Math.cos(a), y: size * Math.sin(a) };
  });
}

/**
 * Hexes forming a rectangle of `cols` x `rows` on screen (odd rows shifted right),
 * returned in axial coordinates.
 */
export function rectangleField(cols: number, rows: number): Hex[] {
  const tiles: Hex[] = [];
  for (let row = 0; row < rows; row++) {
    const offset = Math.floor(row / 2);
    for (let col = 0; col < cols; col++) tiles.push(hex(col - offset, row));
  }
  return tiles;
}
