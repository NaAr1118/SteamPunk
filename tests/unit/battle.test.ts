import { describe, expect, it } from 'vitest';
import {
  actionArea,
  actionTargets,
  attackTargets,
  createBattle,
  getUnit,
  moveTargets,
  outcome,
  validateAction,
} from '../../src/logic/battle';
import { hex, hexKey, rectangleField } from '../../src/logic/hex';

const field = rectangleField(8, 5);
const both = ['move', 'attack'] as const;
const setup = () =>
  createBattle(field, [
    { id: 'a', name: 'A', team: 'player', actions: [...both], pos: hex(1, 2) },
    { id: 'b', name: 'B', team: 'enemy', actions: [...both], pos: hex(2, 2) },
    { id: 'far', name: 'F', team: 'enemy', actions: [...both], pos: hex(6, 2) },
  ]);

describe('battle setup', () => {
  it('gives every unit 10 HP and 5 damage by default', () => {
    expect(getUnit(setup(), 'a')).toMatchObject({ hp: 10, maxHp: 10, damage: 5 });
  });

  it('rejects units off the field or sharing a tile', () => {
    expect(() => createBattle(field, [{ id: 'a', name: 'A', team: 'player', actions: [], pos: hex(-5, 0) }])).toThrow();
    expect(() =>
      createBattle(field, [
        { id: 'a', name: 'A', team: 'player', actions: [], pos: hex(0, 0) },
        { id: 'b', name: 'B', team: 'enemy', actions: [], pos: hex(0, 0) },
      ]),
    ).toThrow();
  });
});

describe('move', () => {
  it('offers adjacent free tiles only', () => {
    // 6 neighbors of (1,2) minus the one occupied by b at (2,2).
    expect(moveTargets(setup(), 'a').map(hexKey).sort()).toEqual(['0,2', '0,3', '1,1', '1,3', '2,1'].sort());
  });

  it('excludes tiles off the field', () => {
    const s = createBattle(field, [{ id: 'a', name: 'A', team: 'player', actions: ['move'], pos: hex(0, 0) }]);
    expect(moveTargets(s, 'a').map(hexKey).sort()).toEqual(['0,1', '1,0']);
  });

  it('rejects non-adjacent, occupied and off-field targets', () => {
    const s = setup();
    expect(validateAction(s, { type: 'move', unitId: 'a', to: hex(1, 4) })).toMatch(/adjacent/);
    expect(validateAction(s, { type: 'move', unitId: 'a', to: hex(2, 2) })).toMatch(/occupied/);
    expect(validateAction(s, { type: 'move', unitId: 'a', to: hex(1, 1) })).toBeNull();
  });
});

describe('attack', () => {
  it('reaches opponents within 3 tiles only', () => {
    const s = setup();
    expect(attackTargets(s, 'a').map((u) => u.id)).toEqual(['b']);
    expect(validateAction(s, { type: 'attack', unitId: 'a', targetId: 'b' })).toBeNull();
    expect(validateAction(s, { type: 'attack', unitId: 'a', targetId: 'far' })).toMatch(/range/);
    expect(validateAction(s, { type: 'attack', unitId: 'b', targetId: 'far' })).toMatch(/opponent/);
  });

  it('shows all tiles within 3 as the area, but only enemies as targets', () => {
    const s = setup();
    expect(actionTargets(s, 'a', 'attack')).toEqual([hex(2, 2)]);
    const area = actionArea(s, 'a', 'attack');
    expect(area.length).toBeGreaterThan(10);
    expect(area.map(hexKey)).not.toContain('1,2'); // not the attacker's own tile
  });

  it('is unavailable to units without the action', () => {
    const s = createBattle(field, [
      { id: 'a', name: 'A', team: 'player', actions: ['move'], pos: hex(1, 2) },
      { id: 'b', name: 'B', team: 'enemy', actions: [], pos: hex(2, 2) },
    ]);
    expect(actionTargets(s, 'a', 'attack')).toEqual([]);
    expect(validateAction(s, { type: 'attack', unitId: 'a', targetId: 'b' })).toMatch(/cannot/);
  });
});

describe('outcome', () => {
  it('is decided by which teams have units left', () => {
    const s = setup();
    expect(outcome(s)).toBe('ongoing');
    expect(outcome({ ...s, units: s.units.filter((u) => u.team === 'player') })).toBe('victory');
    expect(outcome({ ...s, units: s.units.filter((u) => u.team === 'enemy') })).toBe('defeat');
    expect(outcome({ ...s, units: [] })).toBe('draw');
  });
});
