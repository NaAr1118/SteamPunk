import { describe, expect, it } from 'vitest';
import { createBattle } from '../../src/logic/battle';
import { chooseOrder, teamOrders } from '../../src/logic/ai';
import { hex, hexDistance, rectangleField } from '../../src/logic/hex';
import type { Action } from '../../src/logic/battle';

const field = rectangleField(11, 7);
const both = ['move', 'attack'] as const;

describe('enemy AI', () => {
  it('attacks a player unit in range', () => {
    const s = createBattle(field, [
      { id: 'p', name: 'P', team: 'player', actions: [...both], pos: hex(3, 3) },
      { id: 'e', name: 'E', team: 'enemy', actions: [...both], pos: hex(5, 3) },
    ]);
    expect(teamOrders(s, 'enemy')).toEqual([{ type: 'attack', unitId: 'e', targetId: 'p' }]);
  });

  it('prefers the weakest target in range', () => {
    const s = createBattle(field, [
      { id: 'p1', name: 'P', team: 'player', actions: [...both], pos: hex(4, 3) },
      { id: 'p2', name: 'P', team: 'player', actions: [...both], pos: hex(3, 3), hp: 5 },
      { id: 'e', name: 'E', team: 'enemy', actions: [...both], pos: hex(5, 3) },
    ]);
    expect(chooseOrder(s, s.units[2])).toEqual({ type: 'attack', unitId: 'e', targetId: 'p2' });
  });

  it('closes in when nobody is in range', () => {
    const s = createBattle(field, [
      { id: 'p', name: 'P', team: 'player', actions: [...both], pos: hex(1, 3) },
      { id: 'e', name: 'E', team: 'enemy', actions: [...both], pos: hex(7, 3) },
    ]);
    const o = chooseOrder(s, s.units[1]) as Extract<Action, { type: 'move' }>;
    expect(o.type).toBe('move');
    expect(hexDistance(o.to, hex(1, 3))).toBe(5);
  });

  it('does nothing without opponents', () => {
    const s = createBattle(field, [{ id: 'e', name: 'E', team: 'enemy', actions: [...both], pos: hex(7, 3) }]);
    expect(teamOrders(s, 'enemy')).toEqual([]);
  });
});
