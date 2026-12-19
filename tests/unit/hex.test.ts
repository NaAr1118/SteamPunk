import { describe, expect, it } from 'vitest';
import { hex, hexDistance, hexKey, hexNeighbors, hexToPixel, pixelToHex, rectangleField } from '../../src/logic/hex';

describe('hex grid', () => {
  it('has six distinct neighbors, each one step away', () => {
    const c = hex(2, -1);
    const n = hexNeighbors(c);
    expect(new Set(n.map(hexKey)).size).toBe(6);
    for (const h of n) expect(hexDistance(c, h)).toBe(1);
  });

  it('measures distance in steps', () => {
    expect(hexDistance(hex(0, 0), hex(3, -1))).toBe(3);
    expect(hexDistance(hex(0, 0), hex(-2, 4))).toBe(4);
  });

  it('converts pixel positions back to the same hex', () => {
    for (const h of rectangleField(5, 4)) {
      const p = hexToPixel(h, 40);
      expect(pixelToHex(p.x, p.y, 40)).toEqual(h);
      expect(pixelToHex(p.x + 15, p.y - 15, 40)).toEqual(h);
    }
  });

  it('builds a cols x rows field', () => {
    const f = rectangleField(11, 7);
    expect(f).toHaveLength(77);
    expect(new Set(f.map(hexKey)).size).toBe(77);
  });
});
