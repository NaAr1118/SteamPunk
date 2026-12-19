import { describe, expect, it } from 'vitest';
import { type UnitSetup, createBattle } from '../../src/logic/battle';
import { IDLE, chooseAction, clickTile, livingOrders, setOrder } from '../../src/logic/command';
import { hex, rectangleField } from '../../src/logic/hex';

const u = (id: string, kind: UnitSetup['kind'], team: UnitSetup['team'], q: number, r: number): UnitSetup => ({ id, kind, team, pos: hex(q, r) });
const battle = () =>
  createBattle(rectangleField(8, 5), [
    u('a', 'gunner', 'player', 1, 2),
    u('b', 'brawler', 'player', 3, 2),
    u('e', 'gunner', 'enemy', 2, 0),
    u('far', 'gunner', 'enemy', 4, 4),
  ]);

describe('command flow', () => {
  it('selects player units only, switches and clears selection', () => {
    const b = battle();
    const sel = clickTile(b, IDLE, hex(1, 2)).command;
    expect(sel).toEqual({ mode: 'selected', unitId: 'a' });
    expect(clickTile(b, IDLE, hex(2, 0)).command).toBe(IDLE);
    expect(clickTile(b, sel, hex(3, 2)).command).toEqual({ mode: 'selected', unitId: 'b' });
    expect(clickTile(b, sel, hex(0, 0)).command).toBe(IDLE);
  });

  it('picking a target records the order and returns to idle', () => {
    const b = battle();
    const c = chooseAction(b, clickTile(b, IDLE, hex(1, 2)).command, 'move');
    expect(c).toEqual({ mode: 'targeting', unitId: 'a', action: 'move' });
    expect(clickTile(b, c, hex(1, 1))).toEqual({ command: IDLE, order: { type: 'move', unitId: 'a', to: hex(1, 1) } });
  });

  it('attack: empty tile in range is ignored, outside cancels', () => {
    const b = battle();
    const c = chooseAction(b, clickTile(b, IDLE, hex(1, 2)).command, 'attack');
    expect(clickTile(b, c, hex(1, 1)).command).toBe(c);
    expect(clickTile(b, c, hex(2, 0)).order).toEqual({ type: 'attack', unitId: 'a', targetId: 'e' });
    expect(clickTile(b, c, hex(4, 4))).toEqual({ command: IDLE });
  });

  it('cleave: any adjacent tile is a direction', () => {
    const b = battle();
    const c = chooseAction(b, clickTile(b, IDLE, hex(3, 2)).command, 'cleave');
    expect(clickTile(b, c, hex(4, 2)).order).toEqual({ type: 'cleave', unitId: 'b', toward: hex(4, 2) });
    expect(clickTile(b, c, hex(6, 2))).toEqual({ command: IDLE });
  });

  it('actions without targets are disabled', () => {
    const b = createBattle(rectangleField(8, 5), [u('a', 'gunner', 'player', 0, 2), u('far', 'gunner', 'enemy', 5, 2)]);
    const sel = clickTile(b, IDLE, hex(0, 2)).command;
    expect(chooseAction(b, sel, 'attack')).toBe(sel);
  });

  it('a unit waiting on a delayed action can be selected but takes no orders', () => {
    const charge = { action: { type: 'attack' as const, unitId: 'a', targetId: 'e' }, wait: 1 };
    const b = createBattle(rectangleField(8, 5), [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 2, 0)].map((x) => (x.id === 'a' ? { ...x, charge } : x)));
    const sel = clickTile(b, IDLE, hex(1, 2)).command;
    expect(sel).toEqual({ mode: 'selected', unitId: 'a' });
    expect(chooseAction(b, sel, 'move')).toBe(sel);
    expect(livingOrders(b, setOrder(new Map(), { type: 'move', unitId: 'a', to: hex(1, 1) }))).toEqual([]);
  });

  it('keeps one order per unit and drops orders of fallen units', () => {
    const b = battle();
    let orders = setOrder(new Map(), { type: 'move', unitId: 'a', to: hex(1, 1) });
    orders = setOrder(orders, { type: 'move', unitId: 'a', to: hex(0, 2) });
    orders = setOrder(orders, { type: 'move', unitId: 'gone', to: hex(0, 0) });
    expect(livingOrders(b, orders)).toEqual([{ type: 'move', unitId: 'a', to: hex(0, 2) }]);
  });
});
