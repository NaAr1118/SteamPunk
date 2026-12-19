import { describe, expect, it } from 'vitest';
import { createBattle, getUnit, performAction } from '../../src/logic/battle';
import { IDLE, chooseAction, clickTile, confirm } from '../../src/logic/command';
import { hex, rectangleField } from '../../src/logic/hex';

const battle = () =>
  createBattle(rectangleField(5, 5), [
    { id: 'a', name: 'A', team: 'player', actions: ['move'], pos: hex(1, 2) },
    { id: 'b', name: 'B', team: 'player', actions: ['move'], pos: hex(3, 2) },
    { id: 'e', name: 'E', team: 'enemy', actions: ['move'], pos: hex(2, 0) },
  ]);

describe('command flow', () => {
  it('selects a player unit, ignores enemies and empty tiles', () => {
    const b = battle();
    expect(clickTile(b, IDLE, hex(1, 2))).toEqual({ phase: 'selected', unitId: 'a' });
    expect(clickTile(b, IDLE, hex(2, 0))).toBe(IDLE);
    expect(clickTile(b, IDLE, hex(0, 0))).toBe(IDLE);
  });

  it('switches or clears the selection', () => {
    const b = battle();
    const sel = clickTile(b, IDLE, hex(1, 2));
    expect(clickTile(b, sel, hex(3, 2))).toEqual({ phase: 'selected', unitId: 'b' });
    expect(clickTile(b, sel, hex(0, 0))).toEqual(IDLE);
    expect(clickTile(b, sel, null)).toEqual(IDLE);
  });

  it('move: select -> 이동 -> pick adjacent tile -> confirm', () => {
    const b = battle();
    let c = chooseAction(b, clickTile(b, IDLE, hex(1, 2)), 'move');
    expect(c).toEqual({ phase: 'targeting', unitId: 'a', action: 'move', target: null });
    // Confirm does nothing until a target is picked.
    expect(confirm(b, c).command).toBe(c);
    c = clickTile(b, c, hex(1, 1));
    expect(c).toMatchObject({ phase: 'targeting', target: hex(1, 1) });
    // Re-picking another tile in range changes the target.
    c = clickTile(b, c, hex(0, 3));
    expect(c).toMatchObject({ target: hex(0, 3) });
    const r = confirm(b, c);
    expect(r.command).toBe(IDLE);
    expect(getUnit(r.battle, 'a')).toMatchObject({ pos: hex(0, 3), hasActed: true });
  });

  it('clicking outside the range cancels the command', () => {
    const b = battle();
    const c = chooseAction(b, clickTile(b, IDLE, hex(1, 2)), 'move');
    expect(clickTile(b, c, hex(4, 4))).toBe(IDLE); // too far
    expect(clickTile(b, c, hex(1, 2))).toBe(IDLE); // the unit's own tile
    expect(clickTile(b, c, null)).toBe(IDLE); // off the field
    const picked = clickTile(b, c, hex(1, 1));
    expect(clickTile(b, picked, hex(4, 4))).toBe(IDLE);
  });

  it('a unit that already acted can be selected but not ordered', () => {
    const b = performAction(battle(), { type: 'move', unitId: 'a', to: hex(1, 1) });
    const sel = clickTile(b, IDLE, hex(1, 1));
    expect(sel).toEqual({ phase: 'selected', unitId: 'a' });
    expect(chooseAction(b, sel, 'move')).toBe(sel);
  });
});
