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

  it('two units moving into the same tile both stay', () => {
    const s = createBattle(field, [u('a', 'gunner', 'player', 1, 2), u('e', 'gunner', 'enemy', 3, 2)]);
    const r = resolveTurn(s, [
      { type: 'move', unitId: 'a', to: hex(2, 2) },
      { type: 'move', unitId: 'e', to: hex(2, 2) },
    ]);
    expect(getUnit(r.battle, 'a')?.pos).toEqual(hex(1, 2));
    expect(r.events.map((e) => e.type)).toEqual(['blocked', 'blocked']);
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

  it('is applied together with damage, so it can save a unit', () => {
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
  it('doubles damage taken the same turn and lasts 3 turns in total', () => {
    const s = createBattle(field, [
      u('k', 'marker', 'player', 1, 2),
      u('g', 'gunner', 'player', 1, 3),
      u('e', 'gunner', 'enemy', 3, 2),
      u('e2', 'gunner', 'enemy', 4, 1),
    ]);
    // Turn 1: mark around e (covers e and e2) and shoot e in the same turn: 5 x 2 = 10.
    const t1 = resolveTurn(s, [
      { type: 'mark', unitId: 'k', center: hex(3, 2) },
      { type: 'attack', unitId: 'g', targetId: 'e2' },
    ]);
    expect(getUnit(t1.battle, 'e2')).toBeUndefined();
    expect(getUnit(t1.battle, 'e')?.vulnerable).toBe(2);
    // Turns 2 and 3 still doubled, turn 4 back to normal.
    const t2 = resolveTurn(t1.battle, []);
    expect(getUnit(t2.battle, 'e')?.vulnerable).toBe(1);
    const shoot = (b: typeof s) => resolveTurn(b, [{ type: 'attack', unitId: 'g', targetId: 'e' }]);
    expect(getUnit(shoot(t2.battle).battle, 'e')).toBeUndefined(); // 3rd turn: doubled, 10 damage
    const t3 = resolveTurn(t2.battle, []);
    expect(getUnit(t3.battle, 'e')?.vulnerable).toBe(0);
    expect(getUnit(shoot(t3.battle).battle, 'e')?.hp).toBe(5); // 4th turn: normal
  });

  it('only affects opponents in the area after moving, and re-marking resets it', () => {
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
    expect(getUnit(r.battle, 'e')?.vulnerable).toBe(2);
    expect(getUnit(r.battle, 'ally')?.vulnerable).toBe(0);
    expect(getUnit(r.battle, 'run')?.vulnerable).toBe(0);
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
