// Simultaneous turn resolution: every unit's order for the turn runs at once.
//
// Rules, in phase order:
// 1. Orders are checked against the state at the start of the turn; invalid ones are dropped.
//    Each unit carries out at most one order (the first valid one).
// 2. Moves happen together. If two units move to the same tile, neither moves.
// 3. Marks (표식) land next, on the opposing units standing in the marked area after moving.
//    A mark takes effect immediately, so damage dealt this same turn is already doubled.
//    It lasts MARK_TURNS turns counting this one; marking again resets it (no stacking).
// 4. Attacks, cleaves (베기) and heals (치유) happen together:
//    - 공격 and 치유 follow their target, but fail if it moved out of range.
//    - 베기 hits whichever opponents stand on its three tiles after moving (no friendly fire).
//    - Damage on a marked unit is doubled. All damage and healing is summed per unit,
//      then HP is capped at max, so a heal can save a unit from a lethal hit that turn.
// 5. Units at 0 HP are removed. Units defeated this turn still carried out their own order.
// 6. End of turn: each mark counts down by one.
import {
  type Action,
  type BattleState,
  HEAL_AMOUNT,
  HEAL_RANGE,
  KINDS,
  MARK_TURNS,
  type Outcome,
  type Unit,
  CLEAVE_DAMAGE,
  cleaveTiles,
  getUnit,
  markTiles,
  outcome,
  validateAction,
} from './battle';
import { type Hex, hexDistance, hexEquals, hexKey } from './hex';

export type TurnEvent =
  | { type: 'move'; unitId: string; from: Hex; to: Hex }
  /** Two units tried to enter the same tile; both stay put. */
  | { type: 'blocked'; unitId: string; from: Hex; to: Hex }
  | { type: 'mark'; unitId: string; center: Hex; tiles: Hex[]; affected: string[] }
  | { type: 'attack'; unitId: string; targetId: string; hit: boolean; damage: number }
  | { type: 'cleave'; unitId: string; tiles: Hex[]; hits: { targetId: string; damage: number }[] }
  | { type: 'heal'; unitId: string; targetId: string; success: boolean; amount: number }
  | { type: 'defeated'; unitId: string };

export interface TurnResult {
  readonly battle: BattleState;
  /** What happened, in phase order, for the scene to animate. */
  readonly events: readonly TurnEvent[];
  readonly outcome: Outcome;
}

type Of<T extends Action['type']> = Extract<Action, { type: T }>;

export function resolveTurn(s: BattleState, orders: readonly Action[]): TurnResult {
  const events: TurnEvent[] = [];
  const valid = new Map<string, Action>();
  for (const o of orders) if (!valid.has(o.unitId) && validateAction(s, o) === null) valid.set(o.unitId, o);
  const list = <T extends Action['type']>(t: T) => [...valid.values()].filter((o): o is Of<T> => o.type === t);
  const unit = (id: string) => getUnit(s, id)!;

  // --- moves ---
  const claims = new Map<string, number>();
  for (const m of list('move')) claims.set(hexKey(m.to), (claims.get(hexKey(m.to)) ?? 0) + 1);
  const pos = new Map<string, Hex>(s.units.map((u) => [u.id, u.pos]));
  for (const m of list('move')) {
    const from = unit(m.unitId).pos;
    const ok = claims.get(hexKey(m.to)) === 1;
    if (ok) pos.set(m.unitId, m.to);
    events.push({ type: ok ? 'move' : 'blocked', unitId: m.unitId, from, to: m.to });
  }
  const opponentsOn = (attacker: Unit, tiles: Hex[]) =>
    s.units.filter((o) => o.team !== attacker.team && tiles.some((t) => hexEquals(t, pos.get(o.id)!)));

  // --- marks ---
  const vulnerable = new Map<string, number>(s.units.map((u) => [u.id, u.vulnerable]));
  for (const m of list('mark')) {
    const tiles = markTiles(s, m.center);
    const affected = opponentsOn(unit(m.unitId), tiles).map((o) => o.id);
    for (const id of affected) vulnerable.set(id, MARK_TURNS);
    events.push({ type: 'mark', unitId: m.unitId, center: m.center, tiles, affected });
  }

  // --- attacks, cleaves, heals ---
  const delta = new Map<string, number>(s.units.map((u) => [u.id, 0]));
  const hurt = (id: string, base: number) => {
    const dmg = vulnerable.get(id)! > 0 ? base * 2 : base;
    delta.set(id, delta.get(id)! - dmg);
    return dmg;
  };
  const inRange = (a: string, b: string, range: number) => hexDistance(pos.get(a)!, pos.get(b)!) <= range;
  for (const o of valid.values()) {
    switch (o.type) {
      case 'attack': {
        const hit = inRange(o.unitId, o.targetId, KINDS[unit(o.unitId).kind].attack!.range);
        const damage = hit ? hurt(o.targetId, KINDS[unit(o.unitId).kind].attack!.damage) : 0;
        events.push({ type: 'attack', unitId: o.unitId, targetId: o.targetId, hit, damage });
        break;
      }
      case 'cleave': {
        const tiles = cleaveTiles(s, unit(o.unitId).pos, o.toward);
        const hits = opponentsOn(unit(o.unitId), tiles).map((t) => ({ targetId: t.id, damage: hurt(t.id, CLEAVE_DAMAGE) }));
        events.push({ type: 'cleave', unitId: o.unitId, tiles, hits });
        break;
      }
      case 'heal': {
        const success = inRange(o.unitId, o.targetId, HEAL_RANGE);
        if (success) delta.set(o.targetId, delta.get(o.targetId)! + HEAL_AMOUNT);
        events.push({ type: 'heal', unitId: o.unitId, targetId: o.targetId, success, amount: success ? HEAL_AMOUNT : 0 });
        break;
      }
    }
  }

  // --- defeats, then end-of-turn countdown ---
  const units: Unit[] = [];
  for (const u of s.units) {
    const hp = Math.min(u.maxHp, u.hp + delta.get(u.id)!);
    if (hp <= 0) events.push({ type: 'defeated', unitId: u.id });
    else units.push({ ...u, pos: pos.get(u.id)!, hp, vulnerable: Math.max(0, vulnerable.get(u.id)! - 1) });
  }

  const battle: BattleState = { ...s, turn: s.turn + 1, units };
  return { battle, events, outcome: outcome(battle) };
}
