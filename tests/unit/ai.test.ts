import { describe, expect, it } from 'vitest';
import { chooseOrder, teamOrders } from '../../src/logic/ai';
import { type Action, type UnitSetup, createBattle, getUnit } from '../../src/logic/battle';
import { hex, hexDistance, rectangleField } from '../../src/logic/hex';
import { resolveTurn } from '../../src/logic/turn';

const field = rectangleField(11, 7);
const u = (id: string, kind: UnitSetup['kind'], team: UnitSetup['team'], q: number, r: number, extra: Partial<UnitSetup> = {}): UnitSetup => ({
  id,
  kind,
  team,
  pos: hex(q, r),
  ...extra,
});
const order = (setups: UnitSetup[], id: string) => {
  const s = createBattle(field, setups);
  return chooseOrder(s, getUnit(s, id)!);
};

describe('enemy AI', () => {
  it('사수 shoots the most fragile target in range (marked counts double)', () => {
    expect(order([u('p1', 'gunner', 'player', 4, 3), u('p2', 'gunner', 'player', 3, 3, { hp: 8, vulnerable: 2 }), u('e', 'gunner', 'enemy', 6, 3)], 'e')).toEqual({
      type: 'attack',
      unitId: 'e',
      targetId: 'p2',
    });
  });

  it('closes in when nothing is in range', () => {
    const o = order([u('p', 'gunner', 'player', 1, 3), u('e', 'gunner', 'enemy', 7, 3)], 'e') as Extract<Action, { type: 'move' }>;
    expect(o.type).toBe('move');
    expect(hexDistance(o.to, hex(1, 3))).toBe(5);
  });

  it('투사 swings where it hits the most foes', () => {
    const o = order([u('p1', 'gunner', 'player', 4, 3), u('p2', 'gunner', 'player', 4, 2), u('p3', 'gunner', 'player', 2, 3), u('e', 'brawler', 'enemy', 3, 3)], 'e');
    expect(o).toEqual({ type: 'cleave', unitId: 'e', toward: hex(4, 3) });
  });

  it('의무관 heals a hurt ally nearby before attacking', () => {
    const setups = [u('p', 'gunner', 'player', 4, 3), u('ally', 'gunner', 'enemy', 6, 2, { hp: 5 }), u('e', 'medic', 'enemy', 6, 3)];
    expect(order(setups, 'e')).toEqual({ type: 'heal', unitId: 'e', targetId: 'ally' });
    setups[1] = u('ally', 'gunner', 'enemy', 6, 2, { hp: 9 });
    expect(order(setups, 'e')).toEqual({ type: 'attack', unitId: 'e', targetId: 'p' });
  });

  it('표식술사 marks where it covers the most unmarked foes', () => {
    const o = order([u('p1', 'gunner', 'player', 4, 3), u('p2', 'gunner', 'player', 4, 4), u('e', 'marker', 'enemy', 6, 3)], 'e') as Extract<Action, { type: 'mark' }>;
    expect(o.type).toBe('mark');
    expect(hexDistance(o.center, hex(4, 3))).toBeLessThanOrEqual(1);
    expect(hexDistance(o.center, hex(4, 4))).toBeLessThanOrEqual(1);
  });

  it('teammates do not step into the same tile', () => {
    const s = createBattle(field, [u('p', 'gunner', 'player', 1, 3), u('e1', 'gunner', 'enemy', 7, 2), u('e2', 'gunner', 'enemy', 7, 4)]);
    const orders = teamOrders(s, 'enemy') as Extract<Action, { type: 'move' }>[];
    expect(orders).toHaveLength(2);
    expect(orders[0].to).not.toEqual(orders[1].to);
  });

  it('steps into a tile a teammate is leaving, without bumping anyone', () => {
    // Two enemies in a row: the one behind follows into the front one's tile.
    const s = createBattle(field, [u('p', 'gunner', 'player', 0, 3), u('e1', 'brawler', 'enemy', 6, 3), u('e2', 'brawler', 'enemy', 7, 3)]);
    const orders = teamOrders(s, 'enemy');
    const r = resolveTurn(s, orders);
    expect(r.events.some((e) => e.type === 'collide')).toBe(false);
    expect(r.events.filter((e) => e.type === 'move')).toHaveLength(2);
    expect(orders).toEqual([
      { type: 'move', unitId: 'e1', to: hex(5, 3) },
      { type: 'move', unitId: 'e2', to: hex(6, 3) }, // e1's tile
    ]);
  });

  it('does nothing without opponents', () => {
    expect(teamOrders(createBattle(field, [u('e', 'gunner', 'enemy', 7, 3)]), 'enemy')).toEqual([]);
  });
});
