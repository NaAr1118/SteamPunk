import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/logic/battle';
import { IDLE, chooseAction, clickTile, orderFor } from '../../src/logic/command';
import { hex, rectangleField } from '../../src/logic/hex';

const both = ['move', 'attack'] as const;
const battle = () =>
  createBattle(rectangleField(8, 5), [
    { id: 'a', name: 'A', team: 'player', actions: [...both], pos: hex(1, 2) },
    { id: 'b', name: 'B', team: 'player', actions: [...both], pos: hex(3, 2) },
    { id: 'e', name: 'E', team: 'enemy', actions: [...both], pos: hex(2, 0) },
    { id: 'far', name: 'F', team: 'enemy', actions: [...both], pos: hex(4, 4) },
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

  it('move: select -> 이동 -> pick adjacent tile -> order', () => {
    const b = battle();
    let c = chooseAction(b, clickTile(b, IDLE, hex(1, 2)), 'move');
    expect(c).toEqual({ phase: 'targeting', unitId: 'a', action: 'move', target: null });
    expect(orderFor(b, c)).toBeNull();
    c = clickTile(b, c, hex(1, 1));
    c = clickTile(b, c, hex(0, 3)); // re-picking changes the target
    expect(orderFor(b, c)).toEqual({ type: 'move', unitId: 'a', to: hex(0, 3) });
  });

  it('attack: picks an enemy within 3 tiles', () => {
    const b = battle();
    let c = chooseAction(b, clickTile(b, IDLE, hex(1, 2)), 'attack');
    expect(c).toMatchObject({ phase: 'targeting', action: 'attack' });
    // An empty tile inside the attack range is ignored, not a cancel.
    expect(clickTile(b, c, hex(1, 1))).toBe(c);
    c = clickTile(b, c, hex(2, 0));
    expect(orderFor(b, c)).toEqual({ type: 'attack', unitId: 'a', targetId: 'e' });
    // The far enemy is outside the range: cancels.
    expect(clickTile(b, c, hex(4, 4))).toBe(IDLE);
  });

  it('clicking outside the range cancels the command', () => {
    const b = battle();
    const c = chooseAction(b, clickTile(b, IDLE, hex(1, 2)), 'move');
    expect(clickTile(b, c, hex(5, 4))).toBe(IDLE);
    expect(clickTile(b, c, hex(1, 2))).toBe(IDLE);
    expect(clickTile(b, c, null)).toBe(IDLE);
  });

  it('attack is disabled when no enemy is in range', () => {
    const b = createBattle(rectangleField(8, 5), [
      { id: 'a', name: 'A', team: 'player', actions: [...both], pos: hex(0, 2) },
      { id: 'far', name: 'F', team: 'enemy', actions: [...both], pos: hex(6, 2) },
    ]);
    const sel = clickTile(b, IDLE, hex(0, 2));
    expect(chooseAction(b, sel, 'attack')).toBe(sel);
  });
});
