import { describe, expect, it } from 'vitest';
import { drivenGearSpeed } from '../../src/logic/gear';

describe('drivenGearSpeed', () => {
  it('turns the driven gear the other way, scaled by tooth ratio', () => {
    expect(drivenGearSpeed(1, 16, 8)).toBe(-2);
  });
  it('rejects non-positive tooth counts', () => {
    expect(() => drivenGearSpeed(1, 0, 8)).toThrow();
  });
});
