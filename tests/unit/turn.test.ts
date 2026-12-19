import { describe, expect, it } from 'vitest';
import { type UnitSetup, createBattle, getUnit } from '../../src/logic/battle';
import { hex, rectangleField } from '../../src/logic/hex';
import { resolveTurn } from '../../src/logic/turn';

const field = rectangleField(8, 5);
const unit = (id: string, team: 'player' | 'enemy', q: number, r: number, extra: Partial<UnitSetup> = {}): UnitSetup => ({
  id,
  name: id,
  team,
  actions: ['move', 'attack'],
  pos: hex(q, r),
  ...extra,
});

describe('resolveTurn', () => {
  it('moves units and advances the turn', () => {
    const s = createBattle(field, [unit('a', 'player', 1, 2), unit('e', 'enemy', 5, 2)]);
    const r = resolveTurn(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'e', to: hex(4, 2) },
    ]);
    expect(r.battle.turn).toBe(2);
    expect(getUnit(r.battle, 'a')?.pos).toEqual(hex(2, 2));
    expect(getUnit(r.battle, 'e')?.pos).toEqual(hex(4, 2));
    expect(r.events.map((e) => e.type)).toEqual(['move', 'move']);
    expect(r.outcome).toBe('ongoing');
  });

  it('blocks both units when they move into the same tile', () => {
    const s = createBattle(field, [unit('a', 'player', 1, 2), unit('e', 'enemy', 3, 2)]);
    const r = resolveTurn(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'e', to: hex(2, 2) },
    ]);
    expect(getUnit(r.battle, 'a')?.pos).toEqual(hex(1, 2));
    expect(getUnit(r.battle, 'e')?.pos).toEqual(hex(3, 2));
    expect(r.events.map((e) => e.type)).toEqual(['blocked', 'blocked']);
  });

  it('deals 5 damage per hit', () => {
    const s = createBattle(field, [unit('a', 'player', 1, 2), unit('e', 'enemy', 3, 2)]);
    const r = resolveTurn(s, [{ type: 'attack', unitId: 'a', targetId: 'e' }]);
    expect(getUnit(r.battle, 'e')?.hp).toBe(5);
    expect(r.events).toEqual([{ type: 'attack', unitId: 'a', targetId: 'e', hit: true, damage: 5, hpAfter: 5 }]);
  });

  it('removes a unit at 0 HP and declares victory', () => {
    const s = createBattle(field, [unit('a', 'player', 1, 2), unit('e', 'enemy', 3, 2, { hp: 5 })]);
    const r = resolveTurn(s, [{ type: 'attack', unitId: 'a', targetId: 'e' }]);
    expect(getUnit(r.battle, 'e')).toBeUndefined();
    expect(r.events.at(-1)).toEqual({ type: 'defeated', unitId: 'e' });
    expect(r.outcome).toBe('victory');
  });

  it('resolves attacks simultaneously: both can fall together', () => {
    const s = createBattle(field, [unit('a', 'player', 1, 2, { hp: 5 }), unit('e', 'enemy', 3, 2, { hp: 5 })]);
    const r = resolveTurn(s, [
      { type: 'attack', unitId: 'a', targetId: 'e' },
      { type: 'attack', unitId: 'e', targetId: 'a' },
    ]);
    expect(r.battle.units).toEqual([]);
    expect(r.outcome).toBe('draw');
  });

  it('an attack follows its target but misses if it moved out of range', () => {
    const s = createBattle(field, [unit('a', 'player', 1, 2), unit('e', 'enemy', 4, 2)]);
    // e is 3 away; a steps back to 4 away while e attacks.
    const dodge = resolveTurn(s, [
      { type: 'move', unitId: 'a', to: hex(0, 2) },
      { type: 'attack', unitId: 'e', targetId: 'a' },
    ]);
    expect(getUnit(dodge.battle, 'a')?.hp).toBe(10);
    expect(dodge.events.find((e) => e.type === 'attack')).toMatchObject({ hit: false, damage: 0 });
    // Stepping sideways stays in range and still gets hit.
    const hit = resolveTurn(s, [
      { type: 'move', unitId: 'a', to: hex(1, 3) },
      { type: 'attack', unitId: 'e', targetId: 'a' },
    ]);
    expect(getUnit(hit.battle, 'a')?.hp).toBe(5);
  });

  it('drops invalid orders and extra orders for the same unit', () => {
    const s = createBattle(field, [unit('a', 'player', 1, 2), unit('e', 'enemy', 6, 2)]);
    const r = resolveTurn(s, [
      { type: 'attack', unitId: 'a', targetId: 'e' }, // out of range
      { type: 'move', unitId: 'e', to: hex(5, 2) },
      { type: 'move', unitId: 'e', to: hex(6, 1) }, // second order ignored
    ]);
    expect(getUnit(r.battle, 'e')?.hp).toBe(10);
    expect(getUnit(r.battle, 'e')?.pos).toEqual(hex(5, 2));
  });
});
