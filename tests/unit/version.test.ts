import { describe, expect, it } from 'vitest';
import { formatBuildTime, formatVersionLabel } from '../../src/logic/version';

describe('formatBuildTime', () => {
  it('converts UTC to KST', () => {
    expect(formatBuildTime('2026-12-19T05:23:00Z')).toBe('12-19 14:23 KST');
  });
  it('rolls over to the next day', () => {
    expect(formatBuildTime('2026-12-31T20:05:00Z')).toBe('01-01 05:05 KST');
  });
  it('returns empty for an invalid date', () => {
    expect(formatBuildTime('nope')).toBe('');
  });
});

describe('formatVersionLabel', () => {
  it('joins version, short commit and build time', () => {
    expect(
      formatVersionLabel({ version: '0.1.0', commit: '89b34ce0123456789', buildTime: '2026-12-19T05:23:00Z' }),
    ).toBe('v0.1.0 · 89b34ce · 12-19 14:23 KST');
  });
  it('omits missing parts', () => {
    expect(formatVersionLabel({ version: '0.1.0', commit: '', buildTime: '' })).toBe('v0.1.0');
  });
});
