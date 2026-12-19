// Simultaneous turn resolution: every unit's order for the turn runs at once,
// in phases decided by who the action affects (see ACTION_PHASE).
//
// 0. Orders are checked against the state at the start of the turn; invalid ones are dropped.
//    Each unit carries out at most one order (the first valid one).
// 1. Self (자신): moves, see resolveMoves. A move may target an occupied tile and succeeds if that
//    tile is empty once the turn's moves settle. Otherwise the unit collides and goes back:
//    COLLISION_DAMAGE to itself and to the unit still standing there. Allies pass through each other;
//    enemies trying to swap tiles collide. Collision damage is added to phase 3 damage.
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
  COLLISION_DAMAGE,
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
  /**
   * The unit could not enter `to` and went back to `from`, taking `damage`.
   * `hitId` is the unit it bumped into that stayed on `to` (taking `hitDamage`); absent when
   * it collided with another unit entering the same tile or with an enemy swapping tiles.
   */
  | { type: 'collide'; unitId: string; from: Hex; to: Hex; damage: number; hitId?: string; hitDamage?: number }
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
  const damage = new Map<string, number>();
  const hurt = (id: string, base: number) => {
    const dmg = vulnerable.get(id)! > 0 ? base * 2 : base;
    damage.set(id, (damage.get(id) ?? 0) + dmg);
    return dmg;
  };
  const moves = inPhase('self').filter((o): o is Extract<Action, { type: 'move' }> => o.type === 'move');
  for (const r of resolveMoves(s, moves)) {
    const from = unit(r.unitId).pos;
    if (r.ok) {
      pos.set(r.unitId, r.to);
      events.push({ type: 'move', unitId: r.unitId, from, to: r.to });
      continue;
    }
    const e: TurnEvent = { type: 'collide', unitId: r.unitId, from, to: r.to, damage: hurt(r.unitId, COLLISION_DAMAGE) };
    if (r.hitId) Object.assign(e, { hitId: r.hitId, hitDamage: hurt(r.hitId, COLLISION_DAMAGE) });
    events.push(e);
  }

  // --- 2. ally: heals ---
  for (const o of inPhase('ally')) {
    if (o.type !== 'heal') continue;
    const success = inRange(o.unitId, o.targetId, HEAL_RANGE);
    if (success) hp.set(o.targetId, Math.min(unit(o.targetId).maxHp, hp.get(o.targetId)! + HEAL_AMOUNT));
    events.push({ type: 'heal', unitId: o.unitId, targetId: o.targetId, success, amount: success ? HEAL_AMOUNT : 0 });
  }

  // --- 3. opponent / tile: attacks, cleaves, marks (simultaneous) ---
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

export interface MoveResult {
  readonly unitId: string;
  readonly to: Hex;
  readonly ok: boolean;
  /** For a failed move: the unit still standing on `to` that it bumped into, if any. */
  readonly hitId?: string;
}

/**
 * Settles all moves of a turn at once. Each move targets an adjacent tile, empty or not.
 * - The tile's unit stays (no move, or its own move failed): the mover bumps into it.
 * - Two or more units enter the same (emptied) tile: they all fail.
 * - Two enemies move into each other's tile: both fail. Allies swap (pass through each other).
 * - Units moving in a closed loop (A to B's tile, B to A's, ...) all succeed.
 * A failure goes back down the line: whoever moved into the failed unit's tile bumps into it.
 */
export function resolveMoves(s: BattleState, moves: readonly Extract<Action, { type: 'move' }>[]): MoveResult[] {
  const moving = new Map(moves.map((m) => [m.unitId, m]));
  const occupant = new Map(s.units.map((u) => [hexKey(u.pos), u]));
  const unit = new Map(s.units.map((u) => [u.id, u]));
  const result = new Map<string, MoveResult>();
  const decide = (m: Extract<Action, { type: 'move' }>, ok: boolean, hitId?: string) =>
    result.set(m.unitId, { unitId: m.unitId, to: m.to, ok, ...(hitId ? { hitId } : {}) });

  // Enemies trying to swap tiles collide head-on.
  for (const m of moves) {
    const o = occupant.get(hexKey(m.to));
    const back = o && moving.get(o.id);
    if (back && o.team !== unit.get(m.unitId)!.team && hexEquals(back.to, unit.get(m.unitId)!.pos)) decide(m, false);
  }

  const byTile = new Map<string, Extract<Action, { type: 'move' }>[]>();
  for (const m of moves) byTile.set(hexKey(m.to), [...(byTile.get(hexKey(m.to)) ?? []), m]);
  const pending = () => moves.filter((m) => !result.has(m.unitId));

  for (;;) {
    let changed = false;
    for (const [key, group] of byTile) {
      const open = group.filter((m) => !result.has(m.unitId));
      if (open.length === 0) continue;
      const o = occupant.get(key);
      const leaving = o && moving.has(o.id) ? result.get(o.id) : undefined;
      if (o && (!moving.has(o.id) || leaving?.ok === false)) {
        for (const m of open) decide(m, false, o.id); // the unit there stays: bump into it
      } else if (o && !leaving) {
        continue; // wait until we know whether it leaves
      } else if (group.length > 1) {
        for (const m of open) decide(m, false); // several units entering the same tile
      } else {
        decide(open[0], true);
      }
      changed = true;
    }
    if (pending().length === 0) break;
    if (changed) continue;
    // Stuck: only loops remain. A loop tile that others also enter is contested; otherwise the loop rotates.
    const contested = pending().filter((m) => byTile.get(hexKey(m.to))!.length > 1);
    if (contested.length) for (const m of contested) decide(m, false);
    else for (const m of pending()) decide(m, true);
  }
  return moves.map((m) => result.get(m.unitId)!);
}
