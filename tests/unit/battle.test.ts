import { describe, expect, it } from 'vitest';
import { createBattle, endTurn, getUnit, moveTargets, performAction, validateAction } from '../../src/logic/battle';
import { hex, hexKey, rectangleField } from '../../src/logic/hex';

const field = rectangleField(5, 5);
const setup = () =>
  createBattle(field, [
    { id: 'a', name: 'A', team: 'player', actions: ['move'], pos: hex(1, 2) },
    { id: 'b', name: 'B', team: 'enemy', actions: ['move'], pos: hex(2, 2) },
  ]);

describe('battle: move', () => {
  it('offers adjacent free tiles only', () => {
    const targets = moveTargets(setup(), 'a').map(hexKey).sort();
    // 6 neighbors of (1,2) minus the one occupied by b at (2,2).
    expect(targets).toEqual(['0,2', '0,3', '1,1', '1,3', '2,1'].sort());
  });

  it('excludes tiles off the field', () => {
    const s = createBattle(field, [{ id: 'a', name: 'A', team: 'player', actions: ['move'], pos: hex(0, 0) }]);
    expect(moveTargets(s, 'a').map(hexKey).sort()).toEqual(['0,1', '1,0']);
  });

  it('moves the unit and uses up its action for the turn', () => {
    const s = performAction(setup(), { type: 'move', unitId: 'a', to: hex(1, 1) });
    expect(getUnit(s, 'a')).toMatchObject({ pos: hex(1, 1), hasActed: true });
    expect(moveTargets(s, 'a')).toEqual([]);
    expect(validateAction(s, { type: 'move', unitId: 'a', to: hex(1, 2) })).toMatch(/already acted/);
  });

  it('rejects non-adjacent, occupied and off-field targets', () => {
    const s = setup();
    expect(validateAction(s, { type: 'move', unitId: 'a', to: hex(1, 4) })).toMatch(/adjacent/);
    expect(validateAction(s, { type: 'move', unitId: 'a', to: hex(2, 2) })).toMatch(/occupied/);
    const edge = createBattle(field, [{ id: 'a', name: 'A', team: 'player', actions: ['move'], pos: hex(0, 0) }]);
    expect(validateAction(edge, { type: 'move', unitId: 'a', to: hex(-1, 0) })).toMatch(/not a tile/);
    expect(() => performAction(s, { type: 'move', unitId: 'a', to: hex(2, 2) })).toThrow();
  });

  it('lets units act again after the turn ends', () => {
    const s = endTurn(performAction(setup(), { type: 'move', unitId: 'a', to: hex(1, 1) }));
    expect(s.turn).toBe(2);
    expect(getUnit(s, 'a')?.hasActed).toBe(false);
    expect(moveTargets(s, 'a').length).toBeGreaterThan(0);
  });

  it('rejects invalid setups', () => {
    expect(() => createBattle(field, [{ id: 'a', name: 'A', team: 'player', actions: ['move'], pos: hex(-5, 0) }])).toThrow();
  });
});
