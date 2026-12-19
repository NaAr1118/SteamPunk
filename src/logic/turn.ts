// Simultaneous turn resolution: every unit's order for the turn runs at once,
// in phases decided by who the action affects (see ACTION_PHASE).
//
// 0. Orders are checked against the state at the start of the turn; invalid ones are dropped.
//    Each unit carries out at most one order (the first valid one).
// 1. Self (자신): moves. If two units move to the same tile, neither moves.
// 2. Ally (아군): heals. 치유 follows its target but fails if it moved out of range.
//    HP is capped at max right away, so healing a unit at full HP does nothing.
// 3. Opponent / tile (상대·타일): attacks, cleaves and marks, all at once.
//    - 공격 follows its target but misses if it moved out of range.
//    - 베기 hits whichever opponents stand on its three tiles after moving (no friendly fire).
//    - Damage on a unit that was already marked at the start of this phase is doubled.
//      A mark placed in this phase is simultaneous with this phase's attacks, so it starts
//      doubling damage from the next turn and lasts MARK_TURNS turns. Marking again refreshes it.
// 4. Units at 0 HP are removed. Units defeated this turn still carried out their own order.
// 5. End of turn: existing marks count down by one (fresh marks start at MARK_TURNS).
import {
  ACTION_PHASE,
  type Action,
  type ActionPhase,
  type BattleState,
  CLEAVE_DAMAGE,
  HEAL_AMOUNT,
  HEAL_RANGE,
  KINDS,
  MARK_TURNS,
  type Outcome,
  type Unit,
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
  | { type: 'heal'; unitId: string; targetId: string; success: boolean; amount: number }
  | { type: 'mark'; unitId: string; center: Hex; tiles: Hex[]; affected: string[] }
  | { type: 'attack'; unitId: string; targetId: string; hit: boolean; damage: number }
  | { type: 'cleave'; unitId: string; tiles: Hex[]; hits: { targetId: string; damage: number }[] }
  | { type: 'defeated'; unitId: string };

export interface TurnResult {
  readonly battle: BattleState;
  /** What happened, in phase order, for the scene to animate. */
  readonly events: readonly TurnEvent[];
  readonly outcome: Outcome;
}

export function resolveTurn(s: BattleState, orders: readonly Action[]): TurnResult {
  const events: TurnEvent[] = [];
  const valid = new Map<string, Action>();
  for (const o of orders) if (!valid.has(o.unitId) && validateAction(s, o) === null) valid.set(o.unitId, o);
  const inPhase = (p: ActionPhase) => [...valid.values()].filter((o) => ACTION_PHASE[o.type] === p);
  const unit = (id: string) => getUnit(s, id)!;

  const pos = new Map<string, Hex>(s.units.map((u) => [u.id, u.pos]));
  const hp = new Map<string, number>(s.units.map((u) => [u.id, u.hp]));
  const vulnerable = new Map<string, number>(s.units.map((u) => [u.id, u.vulnerable]));
  const freshMarks = new Set<string>();
  const inRange = (a: string, b: string, range: number) => hexDistance(pos.get(a)!, pos.get(b)!) <= range;
  const opponentsOn = (attacker: Unit, tiles: Hex[]) =>
    s.units.filter((o) => o.team !== attacker.team && tiles.some((t) => hexEquals(t, pos.get(o.id)!)));

  // --- 1. self: moves ---
  const moves = inPhase('self').filter((o) => o.type === 'move');
  const claims = new Map<string, number>();
  for (const m of moves) claims.set(hexKey(m.to), (claims.get(hexKey(m.to)) ?? 0) + 1);
  for (const m of moves) {
    const from = unit(m.unitId).pos;
    const ok = claims.get(hexKey(m.to)) === 1;
    if (ok) pos.set(m.unitId, m.to);
    events.push({ type: ok ? 'move' : 'blocked', unitId: m.unitId, from, to: m.to });
  }

  // --- 2. ally: heals ---
  for (const o of inPhase('ally')) {
    if (o.type !== 'heal') continue;
    const success = inRange(o.unitId, o.targetId, HEAL_RANGE);
    if (success) hp.set(o.targetId, Math.min(unit(o.targetId).maxHp, hp.get(o.targetId)! + HEAL_AMOUNT));
    events.push({ type: 'heal', unitId: o.unitId, targetId: o.targetId, success, amount: success ? HEAL_AMOUNT : 0 });
  }

  // --- 3. opponent / tile: attacks, cleaves, marks (simultaneous) ---
  const damage = new Map<string, number>();
  const hurt = (id: string, base: number) => {
    const dmg = vulnerable.get(id)! > 0 ? base * 2 : base;
    damage.set(id, (damage.get(id) ?? 0) + dmg);
    return dmg;
  };
  for (const o of inPhase('opponent')) {
    switch (o.type) {
      case 'attack': {
        const atk = KINDS[unit(o.unitId).kind].attack!;
        const hit = inRange(o.unitId, o.targetId, atk.range);
        events.push({ type: 'attack', unitId: o.unitId, targetId: o.targetId, hit, damage: hit ? hurt(o.targetId, atk.damage) : 0 });
        break;
      }
      case 'cleave': {
        const tiles = cleaveTiles(s, unit(o.unitId).pos, o.toward);
        const hits = opponentsOn(unit(o.unitId), tiles).map((t) => ({ targetId: t.id, damage: hurt(t.id, CLEAVE_DAMAGE) }));
        events.push({ type: 'cleave', unitId: o.unitId, tiles, hits });
        break;
      }
      case 'mark': {
        const tiles = markTiles(s, o.center);
        const affected = opponentsOn(unit(o.unitId), tiles).map((t) => t.id);
        for (const id of affected) freshMarks.add(id);
        events.push({ type: 'mark', unitId: o.unitId, center: o.center, tiles, affected });
        break;
      }
    }
  }

  // --- 4. defeats, 5. end-of-turn countdown ---
  const units: Unit[] = [];
  for (const u of s.units) {
    const left = hp.get(u.id)! - (damage.get(u.id) ?? 0);
    if (left <= 0) {
      events.push({ type: 'defeated', unitId: u.id });
      continue;
    }
    const v = freshMarks.has(u.id) ? MARK_TURNS : Math.max(0, vulnerable.get(u.id)! - 1);
    units.push({ ...u, pos: pos.get(u.id)!, hp: left, vulnerable: v });
  }

  const battle: BattleState = { ...s, turn: s.turn + 1, units };
  return { battle, events, outcome: outcome(battle) };
}
