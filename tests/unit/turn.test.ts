import { describe, expect, it } from 'vitest';
import { type Action, type BattleState, type UnitSetup, createBattle, getUnit, leapLanding } from '../../src/logic/battle';
import { hex, hexKey, rectangleField } from '../../src/logic/hex';
import { resolvePhase } from '../../src/logic/turn';

const field = rectangleField(8, 5);
const u = (id: string, kind: UnitSetup['kind'], team: UnitSetup['team'], q: number, r: number, extra: Partial<UnitSetup> = {}): UnitSetup => ({
  id,
  kind,
  team,
  pos: hex(q, r),
  ...extra,
});
/** A unit whose delayed action happens in the next phase resolved. */
const charged = (action: Action): Partial<UnitSetup> => ({ charge: { action, wait: 1 } });
const aiming = (unitId: string, targetId: string) => charged({ type: 'attack', unitId, targetId });
/** Resolves `n` phases without new orders. */
const idle = (s: BattleState, n = 1) => {
  for (let i = 0; i < n; i++) s = resolvePhase(s, []).battle;
  return s;
};

describe('moves', () => {
  it('move together and advance the phase', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 5, 2)]);
    const r = resolvePhase(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'e', to: hex(4, 2) },
    ]);
    expect(r.battle).toMatchObject({ turn: 1, phase: 2 });
    expect(getUnit(r.battle, 'a')?.pos).toEqual(hex(2, 2));
    expect(getUnit(r.battle, 'e')?.pos).toEqual(hex(4, 2));
  });

  it('two units moving into the same tile collide: both stay and take 1', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 3, 2)]);
    const r = resolvePhase(s, [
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
    const r = resolvePhase(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'b', to: hex(3, 2) },
    ]);
    expect(getUnit(r.battle, 'a')?.pos).toEqual(hex(2, 2));
    expect(getUnit(r.battle, 'b')?.pos).toEqual(hex(3, 2));
    expect(r.battle.units.every((x) => x.hp === 10)).toBe(true);
  });

  it('also into an enemy tile, if the enemy moves elsewhere', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 2, 2)]);
    const r = resolvePhase(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'e', to: hex(3, 2) },
    ]);
    expect(getUnit(r.battle, 'a')?.pos).toEqual(hex(2, 2));
    expect(getUnit(r.battle, 'e')?.pos).toEqual(hex(3, 2));
  });

  it('bumps into a unit that stays: back to the start, 1 damage each', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 2, 2)]);
    const r = resolvePhase(s, [{ type: 'move', unitId: 'a', to: hex(2, 2) }]);
    expect(getUnit(r.battle, 'a')).toMatchObject({ pos: hex(1, 2), hp: 9 });
    expect(getUnit(r.battle, 'e')).toMatchObject({ pos: hex(2, 2), hp: 9 });
    expect(r.events).toEqual([{ type: 'collide', unitId: 'a', from: hex(1, 2), to: hex(2, 2), damage: 1, hitId: 'e', hitDamage: 1 }]);
  });

  it('bumping into an ally that stays hurts both too', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('b', 'gunner', 'player', 2, 2)]);
    const r = resolvePhase(s, [{ type: 'move', unitId: 'a', to: hex(2, 2) }]);
    expect(getUnit(r.battle, 'a')?.hp).toBe(9);
    expect(getUnit(r.battle, 'b')?.hp).toBe(9);
  });

  it('allies swapping tiles pass through each other', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('b', 'medic', 'player', 2, 2)]);
    const r = resolvePhase(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'b', to: hex(1, 2) },
    ]);
    expect(getUnit(r.battle, 'a')?.pos).toEqual(hex(2, 2));
    expect(getUnit(r.battle, 'b')?.pos).toEqual(hex(1, 2));
    expect(r.events.map((e) => e.type)).toEqual(['move', 'move']);
  });

  it('enemies swapping tiles collide head-on: both stay, 1 damage each', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 2, 2)]);
    const r = resolvePhase(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'e', to: hex(1, 2) },
    ]);
    expect(getUnit(r.battle, 'a')).toMatchObject({ pos: hex(1, 2), hp: 9 });
    expect(getUnit(r.battle, 'e')).toMatchObject({ pos: hex(2, 2), hp: 9 });
  });

  it('a failure goes back down the line', () => {
    // a -> b's tile, b -> c's tile, c stays: b bumps c, then a bumps b (b takes 2).
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('b', 'gunner', 'player', 2, 2), u('c', 'gunner', 'player', 3, 2)]);
    const r = resolvePhase(s, [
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
    const r = resolvePhase(s, [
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
    const r = resolvePhase(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'b', to: hex(1, 3) },
      { type: 'move', unitId: 'c', to: hex(1, 2) },
    ]);
    expect(r.events.map((e) => e.type)).toEqual(['move', 'move', 'move']);
    expect(getUnit(r.battle, 'c')?.pos).toEqual(hex(1, 2));
  });

  it('collision damage is doubled by a mark and counts toward defeat', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2, { hp: 2, mark: { from: 1, until: 2 } }), u('e', 'gunner', 'enemy', 2, 2)]);
    const r = resolvePhase(s, [{ type: 'move', unitId: 'a', to: hex(2, 2) }]);
    expect(r.events[0]).toMatchObject({ type: 'collide', damage: 2, hitDamage: 1 });
    expect(getUnit(r.battle, 'a')).toBeUndefined();
  });

  it('heals land before collision damage', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2, { hp: 9 }), u('m', 'medic', 'player', 1, 3), u('e', 'gunner', 'enemy', 2, 2)]);
    const r = resolvePhase(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'heal', unitId: 'm', targetId: 'a' },
    ]);
    expect(getUnit(r.battle, 'a')?.hp).toBe(9);
  });
});

describe('damage', () => {
  it('사수 deals 7, 의무관 attack deals 2', () => {
    const s = createBattle(field, [u('g', 'gunner', 'player', 1, 2, aiming('g', 'e')), u('m', 'medic', 'player', 2, 1), u('e', 'gunner', 'enemy', 3, 2)]);
    const r = resolvePhase(s, [{ type: 'attack', unitId: 'm', targetId: 'e' }]);
    expect(getUnit(r.battle, 'e')?.hp).toBe(1);
  });

  it('attacks follow the target but miss if it moved out of range', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 4, 2, aiming('e', 'a'))]);
    const r = resolvePhase(s, [{ type: 'move', unitId: 'a', to: hex(0, 2) }]);
    expect(getUnit(r.battle, 'a')?.hp).toBe(10);
    expect(r.events.find((e) => e.type === 'attack')).toMatchObject({ hit: false });
  });

  it('simultaneous: both can fall together (draw)', () => {
    const s = createBattle(field, [
      u('a', 'gunner', 'player', 1, 2, { hp: 7, ...aiming('a', 'e') }),
      u('e', 'gunner', 'enemy', 3, 2, { hp: 7, ...aiming('e', 'a') }),
    ]);
    const r = resolvePhase(s, []);
    expect(r.battle.units).toEqual([]);
    expect(r.outcome).toBe('draw');
  });
});

describe('phases and turns', () => {
  it('a turn is 5 phases', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 6, 2)]);
    expect(s).toMatchObject({ turn: 1, phase: 1 });
    expect(idle(s, 4)).toMatchObject({ turn: 1, phase: 5 });
    expect(idle(s, 5)).toMatchObject({ turn: 2, phase: 1 });
    expect(idle(s, 12)).toMatchObject({ turn: 3, phase: 3 });
  });
});

describe('delayed actions', () => {
  const setup = () => createBattle(field, [u('g', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 3, 2)]);
  const shot: Action = { type: 'attack', unitId: 'g', targetId: 'e' };

  it('사수 attack waits one phase, then hits', () => {
    const p1 = resolvePhase(setup(), [shot]);
    expect(p1.events).toEqual([{ type: 'charge', unitId: 'g', action: shot, wait: 1 }]);
    expect(getUnit(p1.battle, 'e')?.hp).toBe(10);
    expect(getUnit(p1.battle, 'g')?.charge).toEqual({ action: shot, wait: 1 });
    const p2 = resolvePhase(p1.battle, []);
    expect(p2.events).toEqual([{ type: 'attack', unitId: 'g', targetId: 'e', hit: true, damage: 7 }]);
    expect(getUnit(p2.battle, 'g')?.charge).toBeNull();
  });

  it('a waiting unit ignores new orders, including in the phase its action happens', () => {
    const p1 = resolvePhase(setup(), [shot]);
    const p2 = resolvePhase(p1.battle, [{ type: 'move', unitId: 'g', to: hex(0, 2) }]);
    expect(getUnit(p2.battle, 'g')?.pos).toEqual(hex(1, 2));
    expect(getUnit(p2.battle, 'e')?.hp).toBe(3);
    // Free again in the phase after.
    const p3 = resolvePhase(p2.battle, [{ type: 'move', unitId: 'g', to: hex(0, 2) }]);
    expect(getUnit(p3.battle, 'g')?.pos).toEqual(hex(0, 2));
  });

  it('carries over into the next turn', () => {
    const p5 = idle(setup(), 4);
    const r = resolvePhase(resolvePhase(p5, [shot]).battle, []);
    expect(r.battle).toMatchObject({ turn: 2, phase: 2 });
    expect(getUnit(r.battle, 'e')?.hp).toBe(3);
  });

  it('does nothing if the target fell before it happens', () => {
    const s = createBattle(field, [u('g', 'gunner', 'player', 1, 2), u('m', 'medic', 'player', 2, 1), u('e', 'gunner', 'enemy', 3, 2, { hp: 2 })]);
    const p1 = resolvePhase(s, [shot, { type: 'attack', unitId: 'm', targetId: 'e' }]);
    expect(getUnit(p1.battle, 'e')).toBeUndefined();
    const p2 = resolvePhase(p1.battle, []);
    expect(p2.events).toEqual([]);
    expect(getUnit(p2.battle, 'g')?.charge).toBeNull();
  });

  it('is lost if the unit falls while waiting', () => {
    const s = createBattle(field, [u('g', 'gunner', 'player', 1, 2, { hp: 2 }), u('e', 'gunner', 'enemy', 3, 2), u('m', 'medic', 'enemy', 2, 1)]);
    const p1 = resolvePhase(s, [shot, { type: 'attack', unitId: 'm', targetId: 'g' }]);
    expect(getUnit(p1.battle, 'g')).toBeUndefined();
    expect(resolvePhase(p1.battle, []).events).toEqual([]);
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
    const r = resolvePhase(s, [{ type: 'cleave', unitId: 'b', toward: hex(3, 2) }]);
    expect(getUnit(r.battle, 'e1')?.hp).toBe(7);
    expect(getUnit(r.battle, 'e2')?.hp).toBe(7);
    expect(getUnit(r.battle, 'ally')?.hp).toBe(10);
    expect(getUnit(r.battle, 'e3')?.hp).toBe(10);
  });

  it('hits whoever stands there after moving', () => {
    const s = createBattle(field, [u('b', 'brawler', 'player', 2, 2), u('e', 'gunner', 'enemy', 3, 2), u('f', 'gunner', 'enemy', 4, 1)]);
    const r = resolvePhase(s, [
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
    expect(getUnit(resolvePhase(s, [{ type: 'heal', unitId: 'm', targetId: 'a' }]).battle, 'a')?.hp).toBe(7);
    expect(getUnit(resolvePhase(s, [{ type: 'heal', unitId: 'm', targetId: 'm' }]).battle, 'm')?.hp).toBe(10);
  });

  it('lands before damage, so it can save a unit', () => {
    const s = createBattle(field, [u('m', 'medic', 'player', 1, 2), u('a', 'gunner', 'player', 2, 2, { hp: 5 }), u('e', 'gunner', 'enemy', 4, 2, aiming('e', 'a'))]);
    const r = resolvePhase(s, [{ type: 'heal', unitId: 'm', targetId: 'a' }]);
    expect(getUnit(r.battle, 'a')?.hp).toBe(1);
  });

  it('fails if the target moved out of reach', () => {
    const s = createBattle(field, [u('m', 'medic', 'player', 1, 2), u('a', 'gunner', 'player', 2, 2, { hp: 4 }), u('e', 'gunner', 'enemy', 6, 2)]);
    const r = resolvePhase(s, [
      { type: 'heal', unitId: 'm', targetId: 'a' },
      { type: 'move', unitId: 'a', to: hex(3, 2) },
    ]);
    expect(getUnit(r.battle, 'a')?.hp).toBe(4);
    expect(r.events.find((e) => e.type === 'heal')).toMatchObject({ success: false });
  });
});

describe('표식 (mark)', () => {
  // Damage is measured with the 의무관's attack (2, right away).
  const setup = (extra: Partial<UnitSetup> = {}) =>
    createBattle(field, [
      u('k', 'marker', 'player', 1, 2),
      u('m', 'medic', 'player', 2, 1),
      u('e', 'gunner', 'enemy', 3, 2, extra),
      u('far', 'gunner', 'enemy', 6, 2),
    ]);
  const poke = (s: BattleState) => getUnit(resolvePhase(s, [{ type: 'attack', unitId: 'm', targetId: 'e' }]).battle, 'e')!.hp;
  const markE: Action = { type: 'mark', unitId: 'k', center: hex(3, 2) };

  it('happens one phase after the order, and doubles damage from the next phase for 3 phases', () => {
    const p1 = resolvePhase(setup(), [markE]);
    expect(p1.events.map((e) => e.type)).toEqual(['charge']);
    expect(getUnit(p1.battle, 'e')?.mark).toBeNull();
    // Phase 2: the mark lands, together with this phase's attacks (not doubled yet).
    const p2 = resolvePhase(p1.battle, [{ type: 'attack', unitId: 'm', targetId: 'e' }]);
    expect(p2.events.map((e) => e.type).sort()).toEqual(['attack', 'mark']);
    expect(p2.events.find((e) => e.type === 'mark')).toMatchObject({ affected: ['e'] });
    expect(getUnit(p2.battle, 'e')).toMatchObject({ hp: 8, mark: { from: 3, until: 5 } });
    // Phases 3 to 5: doubled.
    const p3 = p2.battle;
    expect(poke(p3)).toBe(4);
    expect(poke(idle(p3, 2))).toBe(4);
    // Phase 6 (turn 2, phase 1): back to normal, and the mark is gone.
    const p6 = idle(p3, 3);
    expect(p6).toMatchObject({ turn: 2, phase: 1 });
    expect(getUnit(p6, 'e')?.mark).toBeNull();
    expect(poke(p6)).toBe(6);
  });

  it('only affects opponents in the area when it happens', () => {
    const s = createBattle(field, [
      u('k', 'marker', 'player', 1, 2, charged(markE)),
      u('ally', 'gunner', 'player', 3, 1),
      u('e', 'gunner', 'enemy', 3, 2),
      u('run', 'gunner', 'enemy', 4, 2),
    ]);
    const r = resolvePhase(s, [{ type: 'move', unitId: 'run', to: hex(5, 2) }]);
    expect(r.events.find((e) => e.type === 'mark')).toMatchObject({ affected: ['e'] });
    expect(getUnit(r.battle, 'ally')?.mark).toBeNull();
    expect(getUnit(r.battle, 'run')?.mark).toBeNull();
  });

  it('marking again extends it; the current mark keeps working meanwhile', () => {
    const s = createBattle(field, [
      u('k', 'marker', 'player', 1, 2, charged(markE)),
      u('m', 'medic', 'player', 2, 1),
      u('e', 'gunner', 'enemy', 3, 2, { mark: { from: 1, until: 1 } }),
    ]);
    const r = resolvePhase(s, [{ type: 'attack', unitId: 'm', targetId: 'e' }]);
    expect(getUnit(r.battle, 'e')).toMatchObject({ hp: 6, mark: { from: 1, until: 4 } });
    // The refreshed mark runs through phase 4.
    expect(getUnit(idle(r.battle, 2), 'e')?.mark).toEqual({ from: 1, until: 4 });
    expect(getUnit(idle(r.battle, 3), 'e')?.mark).toBeNull();
  });
});

describe('도약 (leap)', () => {
  const leap = (unitId: string, q: number, r: number): Action => ({ type: 'leap', unitId, to: hex(q, r) });

  it('waits one phase, then jumps over units to a tile 2 to 3 away', () => {
    const s = createBattle(field, [u('b', 'brawler', 'player', 1, 2), u('x', 'gunner', 'enemy', 2, 2), u('far', 'gunner', 'enemy', 7, 0)]);
    const p1 = resolvePhase(s, [leap('b', 4, 2)]);
    expect(p1.events.map((e) => e.type)).toEqual(['charge']);
    expect(getUnit(p1.battle, 'b')?.pos).toEqual(hex(1, 2));
    const p2 = resolvePhase(p1.battle, []);
    expect(p2.events).toEqual([{ type: 'leap', unitId: 'b', from: hex(1, 2), to: hex(4, 2), landed: hex(4, 2) }]);
    expect(getUnit(p2.battle, 'b')).toMatchObject({ pos: hex(4, 2), hp: 10 });
    expect(getUnit(p2.battle, 'x')?.hp).toBe(10);
  });

  it('only reaches 2 to 3 tiles', () => {
    const s = createBattle(field, [u('b', 'brawler', 'player', 1, 2), u('e', 'gunner', 'enemy', 7, 0)]);
    expect(resolvePhase(s, [leap('b', 2, 2)]).events).toEqual([]);
    expect(resolvePhase(s, [leap('b', 5, 2)]).events).toEqual([]);
  });

  it('onto a unit that stays: lands short on the free tile nearest the start, 1 damage each', () => {
    const s = createBattle(field, [u('b', 'brawler', 'player', 1, 2, charged(leap('b', 3, 2))), u('e', 'gunner', 'enemy', 3, 2)]);
    const r = resolvePhase(s, []);
    expect(r.events).toEqual([
      { type: 'leap', unitId: 'b', from: hex(1, 2), to: hex(3, 2), landed: hex(2, 2), damage: 1, hitId: 'e', hitDamage: 1 },
    ]);
    expect(getUnit(r.battle, 'e')?.hp).toBe(9);
  });

  it('lands normally if the unit there walks away, is pushed aside if someone walks in', () => {
    const away = createBattle(field, [u('b', 'brawler', 'player', 1, 2, charged(leap('b', 3, 2))), u('e', 'gunner', 'enemy', 3, 2)]);
    const r1 = resolvePhase(away, [{ type: 'move', unitId: 'e', to: hex(4, 2) }]);
    expect(getUnit(r1.battle, 'b')).toMatchObject({ pos: hex(3, 2), hp: 10 });

    const into = createBattle(field, [u('b', 'brawler', 'player', 1, 2, charged(leap('b', 3, 2))), u('e', 'gunner', 'enemy', 4, 2)]);
    const r2 = resolvePhase(into, [{ type: 'move', unitId: 'e', to: hex(3, 2) }]);
    expect(getUnit(r2.battle, 'e')).toMatchObject({ pos: hex(3, 2), hp: 9 });
    expect(getUnit(r2.battle, 'b')).toMatchObject({ pos: hex(2, 2), hp: 9 });
  });

  it('the start tile counts as vacated for moves', () => {
    const s = createBattle(field, [u('b', 'brawler', 'player', 1, 2, charged(leap('b', 3, 2))), u('a', 'gunner', 'player', 0, 2), u('e', 'gunner', 'enemy', 7, 0)]);
    const r = resolvePhase(s, [{ type: 'move', unitId: 'a', to: hex(1, 2) }]);
    expect(getUnit(r.battle, 'a')).toMatchObject({ pos: hex(1, 2), hp: 10 });
    expect(getUnit(r.battle, 'b')).toMatchObject({ pos: hex(3, 2), hp: 10 });
  });

  it('two leaps onto one tile: both pushed aside, 1 damage each', () => {
    const s = createBattle(field, [
      u('b', 'brawler', 'player', 1, 2, charged(leap('b', 3, 2))),
      u('c', 'brawler', 'enemy', 5, 2, charged(leap('c', 3, 2))),
    ]);
    const r = resolvePhase(s, []);
    expect(getUnit(r.battle, 'b')).toMatchObject({ pos: hex(2, 2), hp: 9 });
    expect(getUnit(r.battle, 'c')).toMatchObject({ pos: hex(4, 2), hp: 9 });
  });

  it('two pushed leaps that would share a tile both land back at the start', () => {
    const s = createBattle(field, [
      u('b', 'brawler', 'player', 1, 2, charged(leap('b', 3, 2))),
      u('c', 'brawler', 'player', 1, 3, charged(leap('c', 3, 2))),
      u('w1', 'gunner', 'enemy', 2, 3),
    ]);
    const r = resolvePhase(s, []);
    // b's nearest free tile is (2,2); c's nearest are (2,2) and (2,3) (taken), so both pick (2,2).
    expect(getUnit(r.battle, 'b')?.pos).toEqual(hex(1, 2));
    expect(getUnit(r.battle, 'c')?.pos).toEqual(hex(1, 3));
  });
});

describe('leapLanding', () => {
  const s = createBattle(field, []);
  const taken = (...hs: [number, number][]) => new Set(hs.map(([q, r]) => hexKey(hex(q, r))));

  it('free target: lands there', () => {
    expect(leapLanding(s, hex(1, 2), hex(3, 2), taken())).toEqual(hex(3, 2));
  });

  it('straight 2-tile leap: the tile in between', () => {
    expect(leapLanding(s, hex(1, 2), hex(3, 2), taken([3, 2]))).toEqual(hex(2, 2));
  });

  it('ties go to the tile nearer the straight line, then to the next nearest', () => {
    // From (1,2) to (2,4) (distance 2, not straight): (1,3) and (2,3) are both 1 from the start.
    const pick = leapLanding(s, hex(1, 2), hex(2, 4), taken([2, 4]));
    expect([hexKey(hex(1, 3)), hexKey(hex(2, 3))]).toContain(hexKey(pick));
    expect(leapLanding(s, hex(1, 2), hex(3, 2), taken([3, 2], [2, 2]))).toEqual(hex(3, 1));
  });

  it('everything around taken: back at the start', () => {
    const all = taken([3, 2], [4, 2], [4, 1], [3, 1], [2, 2], [2, 3], [3, 3]);
    expect(leapLanding(s, hex(1, 2), hex(3, 2), all)).toEqual(hex(1, 2));
  });
});

describe('step order: self -> ally -> opponent', () => {
  it('heals land before damage, so a heal on a full-HP unit is wasted', () => {
    const s = createBattle(field, [u('m', 'medic', 'player', 1, 2), u('a', 'gunner', 'player', 2, 2, { hp: 9 }), u('e', 'gunner', 'enemy', 4, 2, aiming('e', 'a'))]);
    const r = resolvePhase(s, [{ type: 'heal', unitId: 'm', targetId: 'a' }]);
    // 9 -> heal (capped at 10) -> 7 damage = 3.
    expect(getUnit(r.battle, 'a')?.hp).toBe(3);
    expect(r.events.map((e) => e.type)).toEqual(['heal', 'attack']);
  });

  it('moves come first: a unit that walks into a cleave gets hit', () => {
    const s = createBattle(field, [u('b', 'brawler', 'player', 2, 2), u('f', 'gunner', 'enemy', 4, 1)]);
    const r = resolvePhase(s, [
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
    const r = resolvePhase(s, [
      { type: 'attack', unitId: 'a', targetId: 'e' }, // out of range
      { type: 'move', unitId: 'e', to: hex(5, 2) },
      { type: 'move', unitId: 'e', to: hex(6, 1) },
    ]);
    expect(getUnit(r.battle, 'e')).toMatchObject({ hp: 10, pos: hex(5, 2) });
  });
});
