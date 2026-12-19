import { describe, expect, it } from 'vitest';
import {
  KINDS,
  type UnitSetup,
  actionArea,
  actionDelay,
  applyMark,
  isMarked,
  markPhasesLeft,
  phaseIndex,
  actionTargets,
  cleaveTiles,
  createBattle,
  effectTiles,
  getUnit,
  moveTargets,
  outcome,
  validateAction,
} from '../../src/logic/battle';
import { hex, hexKey, rectangleField } from '../../src/logic/hex';

const field = rectangleField(8, 5);
const u = (id: string, kind: UnitSetup['kind'], team: UnitSetup['team'], q: number, r: number, extra: Partial<UnitSetup> = {}): UnitSetup => ({
  id,
  kind,
  team,
  pos: hex(q, r),
  ...extra,
});
const keys = (hs: { q: number; r: number }[]) => hs.map(hexKey).sort();

describe('setup', () => {
  it('gives every kind 10 HP and its name', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('b', 'medic', 'enemy', 4, 2)]);
    expect(getUnit(s, 'a')).toMatchObject({ hp: 10, maxHp: 10, name: '사수', mark: null, charge: null });
    expect(getUnit(s, 'b')).toMatchObject({ name: '의무관' });
  });

  it('rejects units off the field or sharing a tile', () => {
    expect(() => createBattle(field, [u('a', 'gunner', 'player', -5, 0)])).toThrow();
    expect(() => createBattle(field, [u('a', 'gunner', 'player', 0, 0), u('b', 'gunner', 'enemy', 0, 0)])).toThrow();
  });
});

describe('move', () => {
  it('offers every adjacent tile, occupied ones included', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('b', 'gunner', 'enemy', 2, 2)]);
    expect(keys(moveTargets(s, 'a'))).toEqual(['0,2', '0,3', '1,1', '1,3', '2,1', '2,2'].sort());
    expect(validateAction(s, { type: 'move', unitId: 'a', to: hex(2, 2) })).toBeNull();
    expect(validateAction(s, { type: 'move', unitId: 'a', to: hex(1, 4) })).toMatch(/adjacent/);
  });
});

describe('사수 attack (range 3)', () => {
  it('targets opponents within 3 tiles', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('b', 'gunner', 'enemy', 4, 2), u('c', 'gunner', 'enemy', 5, 2)]);
    expect(actionTargets(s, 'a', 'attack')).toEqual([hex(4, 2)]);
    expect(validateAction(s, { type: 'attack', unitId: 'a', targetId: 'c' })).toMatch(/range/);
  });
});

describe('의무관 (attack range 2, heal within 1)', () => {
  const s = createBattle(field, [
    u('m', 'medic', 'player', 1, 2),
    u('ally', 'gunner', 'player', 2, 2),
    u('far', 'gunner', 'player', 4, 2),
    u('e2', 'gunner', 'enemy', 1, 4),
    u('e3', 'gunner', 'enemy', 1, 0),
  ]);
  it('attacks opponents within 2', () => {
    expect(keys(actionTargets(s, 'm', 'attack'))).toEqual(['1,0', '1,4']);
  });
  it('heals itself and allies within 1, not opponents', () => {
    expect(keys(actionTargets(s, 'm', 'heal'))).toEqual(['1,2', '2,2']);
    expect(validateAction(s, { type: 'heal', unitId: 'm', targetId: 'far' })).toMatch(/range/);
    expect(validateAction(s, { type: 'heal', unitId: 'm', targetId: 'e2' })).toMatch(/ally/);
  });
});

describe('투사 cleave', () => {
  it('can aim at any adjacent tile and hits a fan of three', () => {
    const s = createBattle(field, [u('b', 'brawler', 'player', 2, 2)]);
    expect(actionTargets(s, 'b', 'cleave')).toHaveLength(6);
    // Aiming east (3,2) also covers north-east (3,1) and south-east (2,3).
    expect(keys(cleaveTiles(s, hex(2, 2), hex(3, 2)))).toEqual(['2,3', '3,1', '3,2']);
    expect(keys(effectTiles(s, 'b', 'cleave', hex(3, 2)))).toEqual(['2,3', '3,1', '3,2']);
  });
  it('rejects non-adjacent directions and kinds without it', () => {
    const s = createBattle(field, [u('b', 'brawler', 'player', 2, 2), u('g', 'gunner', 'player', 0, 0)]);
    expect(validateAction(s, { type: 'cleave', unitId: 'b', toward: hex(4, 2) })).toMatch(/adjacent/);
    expect(validateAction(s, { type: 'cleave', unitId: 'g', toward: hex(1, 0) })).toMatch(/cannot/);
  });
});

describe('표식술사 mark', () => {
  it('targets any tile within 2 and covers a radius-1 area', () => {
    const s = createBattle(field, [u('k', 'marker', 'player', 2, 2)]);
    expect(actionTargets(s, 'k', 'mark')).toHaveLength(19);
    expect(effectTiles(s, 'k', 'mark', hex(4, 2))).toHaveLength(7);
    expect(validateAction(s, { type: 'mark', unitId: 'k', center: hex(5, 2) })).toMatch(/range/);
  });
});

describe('투사 leap', () => {
  it('targets tiles 2 to 3 away, occupied ones included', () => {
    const s = createBattle(rectangleField(11, 7), [u('b', 'brawler', 'player', 3, 3), u('e', 'gunner', 'enemy', 5, 3)]);
    // Rings of 12 and 18 tiles around a unit in the middle of the field.
    expect(actionTargets(s, 'b', 'leap')).toHaveLength(30);
    expect(keys(actionTargets(s, 'b', 'leap'))).toContain(hexKey(hex(5, 3)));
    expect(validateAction(s, { type: 'leap', unitId: 'b', to: hex(4, 3) })).toMatch(/range/);
    expect(validateAction(s, { type: 'leap', unitId: 'e', to: hex(3, 4) })).toMatch(/cannot/);
  });
});

describe('delays', () => {
  it('사수 attack, 표식 and 도약 wait one phase; others happen right away', () => {
    expect(actionDelay('gunner', 'attack')).toBe(1);
    expect(actionDelay('marker', 'mark')).toBe(1);
    expect(actionDelay('brawler', 'leap')).toBe(1);
    expect(actionDelay('medic', 'attack')).toBe(0);
    expect(actionDelay('brawler', 'cleave')).toBe(0);
    expect(KINDS.gunner.attack?.damage).toBe(7);
  });

  it('a waiting unit has no targets and its orders are rejected', () => {
    const charge = { action: { type: 'attack' as const, unitId: 'a', targetId: 'e' }, wait: 1 };
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2, { charge }), u('e', 'gunner', 'enemy', 3, 2)]);
    expect(actionTargets(s, 'a', 'move')).toEqual([]);
    expect(validateAction(s, { type: 'move', unitId: 'a', to: hex(1, 1) })).toMatch(/busy/);
  });
});

describe('marks', () => {
  it('count in phases across turns, from the first phase through the last', () => {
    expect(phaseIndex({ turn: 1, phase: 1 })).toBe(1);
    expect(phaseIndex({ turn: 2, phase: 3 })).toBe(8);
    const marked = createBattle(field, [u('a', 'gunner', 'player', 1, 2, { mark: { from: 2, until: 4 } })]).units[0];
    expect([1, 2, 4, 5].map((t) => isMarked(marked, t))).toEqual([false, true, true, false]);
    expect(markPhasesLeft(marked, 3)).toBe(2);
    expect(applyMark(null, 3)).toEqual({ from: 4, until: 6 });
    expect(applyMark({ from: 2, until: 4 }, 3)).toEqual({ from: 2, until: 6 });
  });
});

describe('ranges shown', () => {
  it('attack area is every tile in range, targets are only opponents', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('b', 'gunner', 'enemy', 2, 2)]);
    expect(actionTargets(s, 'a', 'attack')).toEqual([hex(2, 2)]);
    expect(actionArea(s, 'a', 'attack').length).toBeGreaterThan(10);
  });
});

describe('outcome', () => {
  it('is decided by which teams have units left', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('b', 'gunner', 'enemy', 2, 2)]);
    expect(outcome(s)).toBe('ongoing');
    expect(outcome({ ...s, units: s.units.filter((x) => x.team === 'player') })).toBe('victory');
    expect(outcome({ ...s, units: s.units.filter((x) => x.team === 'enemy') })).toBe('defeat');
    expect(outcome({ ...s, units: [] })).toBe('draw');
  });
});
