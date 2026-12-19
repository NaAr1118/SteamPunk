import { describe, expect, it } from 'vitest';
import { type UnitSetup, createBattle, getUnit } from '../../src/logic/battle';
import { hex, rectangleField } from '../../src/logic/hex';
import { resolveTurn } from '../../src/logic/turn';

const field = rectangleField(8, 5);
const u = (id: string, kind: UnitSetup['kind'], team: UnitSetup['team'], q: number, r: number, extra: Partial<UnitSetup> = {}): UnitSetup => ({
  id,
  kind,
  team,
  pos: hex(q, r),
  ...extra,
});

describe('moves', () => {
  it('move together and advance the turn', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 5, 2)]);
    const r = resolveTurn(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'e', to: hex(4, 2) },
    ]);
    expect(r.battle.turn).toBe(2);
    expect(getUnit(r.battle, 'a')?.pos).toEqual(hex(2, 2));
    expect(getUnit(r.battle, 'e')?.pos).toEqual(hex(4, 2));
  });

  it('two units moving into the same tile collide: both stay and take 1', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 3, 2)]);
    const r = resolveTurn(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'e', to: hex(2, 2) },
    ]);
    expect(getUnit(r.battle, 'a')?.pos).toEqual(hex(1, 2));
    expect(getUnit(r.battle, 'e')?.pos).toEqual(hex(3, 2));
    expect(r.events.map((e) => e.type)).toEqual(['collide', 'collide']);
    expect(getUnit(r.battle, 'a')?.hp).toBe(9);
    expect(getUnit(r.battle, 'e')?.hp).toBe(9);
  });
});

describe('moving into an occupied tile', () => {
  it('works when the unit there moves away', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('b', 'gunner', 'player', 2, 2), u('e', 'gunner', 'enemy', 6, 2)]);
    const r = resolveTurn(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'b', to: hex(3, 2) },
    ]);
    expect(getUnit(r.battle, 'a')?.pos).toEqual(hex(2, 2));
    expect(getUnit(r.battle, 'b')?.pos).toEqual(hex(3, 2));
    expect(r.battle.units.every((x) => x.hp === 10)).toBe(true);
  });

  it('also into an enemy tile, if the enemy moves elsewhere', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 2, 2)]);
    const r = resolveTurn(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'e', to: hex(3, 2) },
    ]);
    expect(getUnit(r.battle, 'a')?.pos).toEqual(hex(2, 2));
    expect(getUnit(r.battle, 'e')?.pos).toEqual(hex(3, 2));
  });

  it('bumps into a unit that stays: back to the start, 1 damage each', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 2, 2)]);
    const r = resolveTurn(s, [{ type: 'move', unitId: 'a', to: hex(2, 2) }]);
    expect(getUnit(r.battle, 'a')).toMatchObject({ pos: hex(1, 2), hp: 9 });
    expect(getUnit(r.battle, 'e')).toMatchObject({ pos: hex(2, 2), hp: 9 });
    expect(r.events).toEqual([{ type: 'collide', unitId: 'a', from: hex(1, 2), to: hex(2, 2), damage: 1, hitId: 'e', hitDamage: 1 }]);
  });

  it('bumping into an ally that stays hurts both too', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('b', 'gunner', 'player', 2, 2)]);
    const r = resolveTurn(s, [{ type: 'move', unitId: 'a', to: hex(2, 2) }]);
    expect(getUnit(r.battle, 'a')?.hp).toBe(9);
    expect(getUnit(r.battle, 'b')?.hp).toBe(9);
  });

  it('allies swapping tiles pass through each other', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('b', 'medic', 'player', 2, 2)]);
    const r = resolveTurn(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'b', to: hex(1, 2) },
    ]);
    expect(getUnit(r.battle, 'a')?.pos).toEqual(hex(2, 2));
    expect(getUnit(r.battle, 'b')?.pos).toEqual(hex(1, 2));
    expect(r.events.map((e) => e.type)).toEqual(['move', 'move']);
  });

  it('enemies swapping tiles collide head-on: both stay, 1 damage each', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 2, 2)]);
    const r = resolveTurn(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'e', to: hex(1, 2) },
    ]);
    expect(getUnit(r.battle, 'a')).toMatchObject({ pos: hex(1, 2), hp: 9 });
    expect(getUnit(r.battle, 'e')).toMatchObject({ pos: hex(2, 2), hp: 9 });
  });

  it('a failure goes back down the line', () => {
    // a -> b's tile, b -> c's tile, c stays: b bumps c, then a bumps b (b takes 2).
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('b', 'gunner', 'player', 2, 2), u('c', 'gunner', 'player', 3, 2)]);
    const r = resolveTurn(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'b', to: hex(3, 2) },
    ]);
    expect(r.battle.units.map((x) => [x.id, x.pos.q, x.hp])).toEqual([
      ['a', 1, 9],
      ['b', 2, 8],
      ['c', 3, 9],
    ]);
  });

  it('two units entering a tile that empties collide with each other', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('b', 'gunner', 'player', 2, 2), u('e', 'gunner', 'enemy', 3, 2)]);
    const r = resolveTurn(s, [
      { type: 'move', unitId: 'b', to: hex(2, 3) },
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'e', to: hex(2, 2) },
    ]);
    expect(getUnit(r.battle, 'b')).toMatchObject({ pos: hex(2, 3), hp: 10 });
    expect(getUnit(r.battle, 'a')).toMatchObject({ pos: hex(1, 2), hp: 9 });
    expect(getUnit(r.battle, 'e')).toMatchObject({ pos: hex(3, 2), hp: 9 });
  });

  it('allies moving in a loop all get through', () => {
    // Three mutually adjacent tiles: (1,2), (2,2), (1,3).
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('b', 'gunner', 'player', 2, 2), u('c', 'gunner', 'player', 1, 3)]);
    const r = resolveTurn(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'b', to: hex(1, 3) },
      { type: 'move', unitId: 'c', to: hex(1, 2) },
    ]);
    expect(r.events.map((e) => e.type)).toEqual(['move', 'move', 'move']);
    expect(getUnit(r.battle, 'c')?.pos).toEqual(hex(1, 2));
  });

  it('collision damage is doubled by a mark and counts toward defeat', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2, { hp: 2, vulnerable: 2 }), u('e', 'gunner', 'enemy', 2, 2)]);
    const r = resolveTurn(s, [{ type: 'move', unitId: 'a', to: hex(2, 2) }]);
    expect(r.events[0]).toMatchObject({ type: 'collide', damage: 2, hitDamage: 1 });
    expect(getUnit(r.battle, 'a')).toBeUndefined();
  });

  it('heals land before collision damage', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2, { hp: 9 }), u('m', 'medic', 'player', 1, 3), u('e', 'gunner', 'enemy', 2, 2)]);
    const r = resolveTurn(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'heal', unitId: 'm', targetId: 'a' },
    ]);
    expect(getUnit(r.battle, 'a')?.hp).toBe(9);
  });
});

describe('damage', () => {
  it('사수 deals 5, 의무관 attack deals 2', () => {
    const s = createBattle(field, [u('g', 'gunner', 'player', 1, 2), u('m', 'medic', 'player', 2, 1), u('e', 'gunner', 'enemy', 3, 2)]);
    const r = resolveTurn(s, [
      { type: 'attack', unitId: 'g', targetId: 'e' },
      { type: 'attack', unitId: 'm', targetId: 'e' },
    ]);
    expect(getUnit(r.battle, 'e')?.hp).toBe(3);
  });

  it('attacks follow the target but miss if it moved out of range', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 4, 2)]);
    const r = resolveTurn(s, [
      { type: 'move', unitId: 'a', to: hex(0, 2) },
      { type: 'attack', unitId: 'e', targetId: 'a' },
    ]);
    expect(getUnit(r.battle, 'a')?.hp).toBe(10);
    expect(r.events.find((e) => e.type === 'attack')).toMatchObject({ hit: false });
  });

  it('simultaneous: both can fall together (draw)', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2, { hp: 5 }), u('e', 'gunner', 'enemy', 3, 2, { hp: 5 })]);
    const r = resolveTurn(s, [
      { type: 'attack', unitId: 'a', targetId: 'e' },
      { type: 'attack', unitId: 'e', targetId: 'a' },
    ]);
    expect(r.battle.units).toEqual([]);
    expect(r.outcome).toBe('draw');
  });
});

describe('베기 (cleave)', () => {
  it('hits every opponent on the three tiles for 3, never allies', () => {
    const s = createBattle(field, [
      u('b', 'brawler', 'player', 2, 2),
      u('e1', 'gunner', 'enemy', 3, 2), // east
      u('e2', 'gunner', 'enemy', 3, 1), // north-east
      u('ally', 'gunner', 'player', 2, 3), // south-east
      u('e3', 'gunner', 'enemy', 1, 2), // west: outside the fan
    ]);
    const r = resolveTurn(s, [{ type: 'cleave', unitId: 'b', toward: hex(3, 2) }]);
    expect(getUnit(r.battle, 'e1')?.hp).toBe(7);
    expect(getUnit(r.battle, 'e2')?.hp).toBe(7);
    expect(getUnit(r.battle, 'ally')?.hp).toBe(10);
    expect(getUnit(r.battle, 'e3')?.hp).toBe(10);
  });

  it('hits whoever stands there after moving', () => {
    const s = createBattle(field, [u('b', 'brawler', 'player', 2, 2), u('e', 'gunner', 'enemy', 3, 2), u('f', 'gunner', 'enemy', 4, 1)]);
    const r = resolveTurn(s, [
      { type: 'cleave', unitId: 'b', toward: hex(3, 2) },
      { type: 'move', unitId: 'e', to: hex(4, 2) }, // steps out
      { type: 'move', unitId: 'f', to: hex(3, 1) }, // steps in
    ]);
    expect(getUnit(r.battle, 'e')?.hp).toBe(10);
    expect(getUnit(r.battle, 'f')?.hp).toBe(7);
  });
});

describe('치유 (heal)', () => {
  it('restores 3 HP, capped at max', () => {
    const s = createBattle(field, [u('m', 'medic', 'player', 1, 2), u('a', 'gunner', 'player', 2, 2, { hp: 4 }), u('e', 'gunner', 'enemy', 6, 2)]);
    expect(getUnit(resolveTurn(s, [{ type: 'heal', unitId: 'm', targetId: 'a' }]).battle, 'a')?.hp).toBe(7);
    expect(getUnit(resolveTurn(s, [{ type: 'heal', unitId: 'm', targetId: 'm' }]).battle, 'm')?.hp).toBe(10);
  });

  it('lands before damage, so it can save a unit', () => {
    const s = createBattle(field, [u('m', 'medic', 'player', 1, 2), u('a', 'gunner', 'player', 2, 2, { hp: 5 }), u('e', 'gunner', 'enemy', 4, 2)]);
    const r = resolveTurn(s, [
      { type: 'heal', unitId: 'm', targetId: 'a' },
      { type: 'attack', unitId: 'e', targetId: 'a' },
    ]);
    expect(getUnit(r.battle, 'a')?.hp).toBe(3);
  });

  it('fails if the target moved out of reach', () => {
    const s = createBattle(field, [u('m', 'medic', 'player', 1, 2), u('a', 'gunner', 'player', 2, 2, { hp: 4 }), u('e', 'gunner', 'enemy', 6, 2)]);
    const r = resolveTurn(s, [
      { type: 'heal', unitId: 'm', targetId: 'a' },
      { type: 'move', unitId: 'a', to: hex(3, 2) },
    ]);
    expect(getUnit(r.battle, 'a')?.hp).toBe(4);
    expect(r.events.find((e) => e.type === 'heal')).toMatchObject({ success: false });
  });
});

describe('표식 (mark)', () => {
  it('lands with this turn\'s attacks, doubles damage from the next turn, for 3 turns', () => {
    const s = createBattle(field, [
      u('k', 'marker', 'player', 1, 2),
      u('g', 'gunner', 'player', 1, 3),
      u('e', 'gunner', 'enemy', 3, 2),
      u('e2', 'gunner', 'enemy', 4, 1),
    ]);
    const shoot = (b: typeof s) => resolveTurn(b, [{ type: 'attack', unitId: 'g', targetId: 'e' }]);
    // Turn 1: mark around e and shoot e2 in the same turn: same phase, so not doubled yet.
    const t1 = resolveTurn(s, [
      { type: 'mark', unitId: 'k', center: hex(3, 2) },
      { type: 'attack', unitId: 'g', targetId: 'e2' },
    ]);
    expect(getUnit(t1.battle, 'e2')).toMatchObject({ hp: 5, vulnerable: 3 });
    expect(getUnit(t1.battle, 'e')?.vulnerable).toBe(3);
    // Turns 2, 3 and 4 are doubled (10 damage = defeated), turn 5 is back to normal.
    let b = t1.battle;
    for (let turn = 2; turn <= 4; turn++) {
      expect(getUnit(shoot(b).battle, 'e')).toBeUndefined();
      b = resolveTurn(b, []).battle;
    }
    expect(getUnit(b, 'e')?.vulnerable).toBe(0);
    expect(getUnit(shoot(b).battle, 'e')?.hp).toBe(5);
  });

  it('only affects opponents in the area after moving; re-marking refreshes it', () => {
    const s = createBattle(field, [
      u('k', 'marker', 'player', 1, 2),
      u('ally', 'gunner', 'player', 3, 1),
      u('e', 'gunner', 'enemy', 3, 2, { vulnerable: 1 }),
      u('run', 'gunner', 'enemy', 4, 2),
    ]);
    const r = resolveTurn(s, [
      { type: 'mark', unitId: 'k', center: hex(3, 2) },
      { type: 'move', unitId: 'run', to: hex(5, 2) },
    ]);
    expect(r.events.find((e) => e.type === 'mark')).toMatchObject({ affected: ['e'] });
    expect(getUnit(r.battle, 'e')?.vulnerable).toBe(3);
    expect(getUnit(r.battle, 'ally')?.vulnerable).toBe(0);
    expect(getUnit(r.battle, 'run')?.vulnerable).toBe(0);
  });

  it('an existing mark still doubles damage in the turn it is refreshed', () => {
    const s = createBattle(field, [u('k', 'marker', 'player', 1, 2), u('g', 'gunner', 'player', 1, 3), u('e', 'gunner', 'enemy', 3, 2, { vulnerable: 1 })]);
    const r = resolveTurn(s, [
      { type: 'mark', unitId: 'k', center: hex(3, 2) },
      { type: 'attack', unitId: 'g', targetId: 'e' },
    ]);
    expect(getUnit(r.battle, 'e')).toBeUndefined();
  });
});

describe('phase order: self -> ally -> opponent', () => {
  it('heals land before damage, so a heal on a full-HP unit is wasted', () => {
    const s = createBattle(field, [u('m', 'medic', 'player', 1, 2), u('a', 'gunner', 'player', 2, 2, { hp: 9 }), u('e', 'gunner', 'enemy', 4, 2)]);
    const r = resolveTurn(s, [
      { type: 'attack', unitId: 'e', targetId: 'a' },
      { type: 'heal', unitId: 'm', targetId: 'a' },
    ]);
    // 9 -> heal (capped at 10) -> 5 damage = 5.
    expect(getUnit(r.battle, 'a')?.hp).toBe(5);
    expect(r.events.map((e) => e.type)).toEqual(['heal', 'attack']);
  });

  it('moves come first: a unit that walks into a cleave gets hit', () => {
    const s = createBattle(field, [u('b', 'brawler', 'player', 2, 2), u('f', 'gunner', 'enemy', 4, 1)]);
    const r = resolveTurn(s, [
      { type: 'cleave', unitId: 'b', toward: hex(3, 2) },
      { type: 'move', unitId: 'f', to: hex(3, 1) },
    ]);
    expect(r.events.map((e) => e.type)).toEqual(['move', 'cleave']);
    expect(getUnit(r.battle, 'f')?.hp).toBe(7);
  });
});

describe('orders', () => {
  it('drops invalid orders and extra orders for the same unit', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 6, 2)]);
    const r = resolveTurn(s, [
      { type: 'attack', unitId: 'a', targetId: 'e' }, // out of range
      { type: 'move', unitId: 'e', to: hex(5, 2) },
      { type: 'move', unitId: 'e', to: hex(6, 1) },
    ]);
    expect(getUnit(r.battle, 'e')).toMatchObject({ hp: 10, pos: hex(5, 2) });
  });
});
