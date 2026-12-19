// Simultaneous phase resolution. A turn is PHASES_PER_TURN phases; in every phase each unit
// carries out at most one action, all at once, in steps decided by who the action affects (see ACTION_STEP).
//
// 0. Orders are checked against the state at the start of the phase; invalid ones are dropped.
//    Each unit carries out at most one order (the first valid one). A unit busy with a delayed
//    action (Unit.charge) cannot take orders.
//    Delayed actions (KindInfo.delays) don't happen yet: the unit starts charging ('charge' event)
//    and the action happens in a later phase, as if it had been ordered then (its target was picked
//    when the order was given; whether it still reaches is judged when it happens).
// 1. Self (자신): moves and leaps.
//    Moves, see resolveMoves. A move may target an occupied tile and succeeds if that tile is empty
//    once the phase's moves settle. Otherwise the unit collides and goes back: COLLISION_DAMAGE to
//    itself and to the unit still standing there. Allies pass through each other; enemies trying to
//    swap tiles collide. Collision damage is added to step 3 damage.
//    Leaps land after the moves settle (a leaper's start tile counts as vacated for moves).
//    A leap onto a taken tile (or onto the same tile as another leap) comes down next to it, see
//    leapLanding, and both sides take COLLISION_DAMAGE.
// 2. Ally (아군): heals. 치유 follows its target but fails if it moved out of range.
//    HP is capped at max right away, so healing a unit at full HP does nothing.
// 3. Opponent / tile (상대·타일): attacks, cleaves and marks, all at once.
//    - 공격 follows its target but misses if it moved out of range (or was defeated before).
//    - 베기 hits whichever opponents stand on its three tiles after moving (no friendly fire).
//    - Damage on a unit marked for the current phase is doubled. A mark placed now starts on the
//      next phase and lasts MARK_PHASES phases (see applyMark). Marking again refreshes it.
// 4. Units at 0 HP are removed. Units defeated this phase still carried out their own action;
//    a defeated unit's charging action is lost.
// 5. The phase advances (after the last phase of a turn the next turn starts) and marks that
//    have run out are removed.
import {
  ACTION_STEP,
  type Action,
  type ActionStep,
  type BattleState,
  CLEAVE_DAMAGE,
  COLLISION_DAMAGE,
  type Charge,
  HEAL_AMOUNT,
  HEAL_RANGE,
  KINDS,
  type Mark,
  type Outcome,
  PHASES_PER_TURN,
  type Unit,
  actionDelay,
  applyMark,
  cleaveTiles,
  getUnit,
  isMarked,
  leapLanding,
  markTiles,
  outcome,
  phaseIndex,
  validateAction,
} from './battle';
import { type Hex, hexDistance, hexEquals, hexKey } from './hex';

export type PhaseEvent =
  /** A delayed action was ordered: the unit waits `wait` phases before it happens. */
  | { type: 'charge'; unitId: string; action: Action; wait: number }
  | { type: 'move'; unitId: string; from: Hex; to: Hex }
  /**
   * The unit could not enter `to` and went back to `from`, taking `damage`.
   * `hitId` is the unit it bumped into that stayed on `to` (taking `hitDamage`); absent when
   * it collided with another unit entering the same tile or with an enemy swapping tiles.
   */
  | { type: 'collide'; unitId: string; from: Hex; to: Hex; damage: number; hitId?: string; hitDamage?: number }
  /**
   * A leap aimed at `to` that came down on `landed`. When they differ the leaper was pushed aside
   * and took `damage`; `hitId` is the unit standing on `to` (taking `hitDamage`), absent when
   * another leap aimed at the same tile.
   */
  | { type: 'leap'; unitId: string; from: Hex; to: Hex; landed: Hex; damage?: number; hitId?: string; hitDamage?: number }
  | { type: 'heal'; unitId: string; targetId: string; success: boolean; amount: number }
  | { type: 'mark'; unitId: string; center: Hex; tiles: Hex[]; affected: string[] }
  | { type: 'attack'; unitId: string; targetId: string; hit: boolean; damage: number }
  | { type: 'cleave'; unitId: string; tiles: Hex[]; hits: { targetId: string; damage: number }[] }
  | { type: 'defeated'; unitId: string };

export interface PhaseResult {
  readonly battle: BattleState;
  /** What happened, in step order, for the scene to animate. */
  readonly events: readonly PhaseEvent[];
  readonly outcome: Outcome;
}

type MoveAction = Extract<Action, { type: 'move' }>;
type LeapAction = Extract<Action, { type: 'leap' }>;

export function resolvePhase(s: BattleState, orders: readonly Action[]): PhaseResult {
  const events: PhaseEvent[] = [];
  const unit = (id: string) => getUnit(s, id)!;
  const now = phaseIndex(s);

  // --- 0. charging actions that happen now, new orders ---
  const charge = new Map<string, Charge | null>(s.units.map((u) => [u.id, u.charge]));
  const acting: Action[] = [];
  for (const u of s.units) {
    if (!u.charge) continue;
    if (u.charge.wait > 1) charge.set(u.id, { ...u.charge, wait: u.charge.wait - 1 });
    else {
      charge.set(u.id, null);
      acting.push(u.charge.action);
    }
  }
  const ordered = new Set<string>();
  for (const o of orders) {
    if (ordered.has(o.unitId) || validateAction(s, o) !== null) continue;
    ordered.add(o.unitId);
    const wait = actionDelay(unit(o.unitId).kind, o.type);
    if (wait > 0) {
      charge.set(o.unitId, { action: o, wait });
      events.push({ type: 'charge', unitId: o.unitId, action: o, wait });
    } else acting.push(o);
  }
  // A target defeated in an earlier phase is gone: actions aimed at it don't happen.
  const alive = (id: string) => !!getUnit(s, id);
  const inStep = (p: ActionStep) =>
    acting.filter((o) => ACTION_STEP[o.type] === p && (!('targetId' in o) || alive(o.targetId)));

  const pos = new Map<string, Hex>(s.units.map((u) => [u.id, u.pos]));
  const hp = new Map<string, number>(s.units.map((u) => [u.id, u.hp]));
  const mark = new Map<string, Mark | null>(s.units.map((u) => [u.id, u.mark]));
  const inRange = (a: string, b: string, range: number) => hexDistance(pos.get(a)!, pos.get(b)!) <= range;
  const opponentsOn = (attacker: Unit, tiles: Hex[]) =>
    s.units.filter((o) => o.team !== attacker.team && tiles.some((t) => hexEquals(t, pos.get(o.id)!)));

  // --- 1. self: moves, then leaps ---
  const damage = new Map<string, number>();
  const hurt = (id: string, base: number) => {
    const dmg = isMarked(unit(id), now) ? base * 2 : base;
    damage.set(id, (damage.get(id) ?? 0) + dmg);
    return dmg;
  };
  const self = inStep('self');
  const moves = self.filter((o): o is MoveAction => o.type === 'move');
  const leaps = self.filter((o): o is LeapAction => o.type === 'leap');
  const leaping = new Set(leaps.map((l) => l.unitId));
  const walkers: BattleState = { ...s, units: s.units.filter((u) => !leaping.has(u.id)) };
  for (const r of resolveMoves(walkers, moves)) {
    const from = unit(r.unitId).pos;
    if (r.ok) {
      pos.set(r.unitId, r.to);
      events.push({ type: 'move', unitId: r.unitId, from, to: r.to });
      continue;
    }
    const e: PhaseEvent = { type: 'collide', unitId: r.unitId, from, to: r.to, damage: hurt(r.unitId, COLLISION_DAMAGE) };
    if (r.hitId) Object.assign(e, { hitId: r.hitId, hitDamage: hurt(r.hitId, COLLISION_DAMAGE) });
    events.push(e);
  }
  for (const l of resolveLeaps(s, leaps, [...walkers.units].map((u) => ({ id: u.id, pos: pos.get(u.id)! })))) {
    pos.set(l.unitId, l.landed);
    const e: PhaseEvent = { type: 'leap', unitId: l.unitId, from: unit(l.unitId).pos, to: l.to, landed: l.landed };
    if (l.bumped) Object.assign(e, { damage: hurt(l.unitId, COLLISION_DAMAGE) });
    if (l.hitId) Object.assign(e, { hitId: l.hitId, hitDamage: hurt(l.hitId, COLLISION_DAMAGE) });
    events.push(e);
  }

  // --- 2. ally: heals ---
  for (const o of inStep('ally')) {
    if (o.type !== 'heal') continue;
    const success = inRange(o.unitId, o.targetId, HEAL_RANGE);
    if (success) hp.set(o.targetId, Math.min(unit(o.targetId).maxHp, hp.get(o.targetId)! + HEAL_AMOUNT));
    events.push({ type: 'heal', unitId: o.unitId, targetId: o.targetId, success, amount: success ? HEAL_AMOUNT : 0 });
  }

  // --- 3. opponent / tile: attacks, cleaves, marks (simultaneous) ---
  for (const o of inStep('opponent')) {
    switch (o.type) {
      case 'attack': {
        const atk = KINDS[unit(o.unitId).kind].attack!;
        const hit = inRange(o.unitId, o.targetId, atk.range);
        events.push({ type: 'attack', unitId: o.unitId, targetId: o.targetId, hit, damage: hit ? hurt(o.targetId, atk.damage) : 0 });
        break;
      }
      case 'cleave': {
        const tiles = cleaveTiles(s, pos.get(o.unitId)!, o.toward);
        const hits = opponentsOn(unit(o.unitId), tiles).map((t) => ({ targetId: t.id, damage: hurt(t.id, CLEAVE_DAMAGE) }));
        events.push({ type: 'cleave', unitId: o.unitId, tiles, hits });
        break;
      }
      case 'mark': {
        const tiles = markTiles(s, o.center);
        const affected = opponentsOn(unit(o.unitId), tiles).map((t) => t.id);
        for (const id of affected) mark.set(id, applyMark(mark.get(id)!, now));
        events.push({ type: 'mark', unitId: o.unitId, center: o.center, tiles, affected });
        break;
      }
    }
  }

  // --- 4. defeats, 5. next phase ---
  const last = s.phase >= PHASES_PER_TURN;
  const turn = last ? s.turn + 1 : s.turn;
  const units: Unit[] = [];
  for (const u of s.units) {
    const left = hp.get(u.id)! - (damage.get(u.id) ?? 0);
    if (left <= 0) {
      events.push({ type: 'defeated', unitId: u.id });
      continue;
    }
    const m = mark.get(u.id)!;
    units.push({ ...u, pos: pos.get(u.id)!, hp: left, mark: m && m.until > now ? m : null, charge: charge.get(u.id)! });
  }

  const battle: BattleState = { ...s, turn, phase: last ? 1 : s.phase + 1, units };
  return { battle, events, outcome: outcome(battle) };
}

export interface LeapResult {
  readonly unitId: string;
  /** The tile aimed at. */
  readonly to: Hex;
  readonly landed: Hex;
  /** Pushed aside: the target was taken or another leap aimed at it. */
  readonly bumped: boolean;
  /** The unit standing on the target, if any. */
  readonly hitId?: string;
}

/**
 * Lands all leaps of a phase, after the moves settled. `standing`: where every unit that isn't
 * leaping stands now. A leap to a free tile nobody else leaps to lands there; the rest are
 * pushed aside (leapLanding), and two pushed leaps that would share a tile both land back at their start.
 */
export function resolveLeaps(s: BattleState, leaps: readonly LeapAction[], standing: readonly { id: string; pos: Hex }[]): LeapResult[] {
  const start = new Map(leaps.map((l) => [l.unitId, getUnit(s, l.unitId)!.pos]));
  const standingAt = new Map(standing.map((u) => [hexKey(u.pos), u.id]));
  const taken = new Set(standingAt.keys());
  const aimed = new Map<string, number>();
  for (const l of leaps) aimed.set(hexKey(l.to), (aimed.get(hexKey(l.to)) ?? 0) + 1);

  const result = new Map<string, LeapResult>();
  const clean = new Set(leaps.filter((l) => !taken.has(hexKey(l.to)) && aimed.get(hexKey(l.to)) === 1));
  for (const l of clean) {
    result.set(l.unitId, { unitId: l.unitId, to: l.to, landed: l.to, bumped: false });
  }
  for (const r of result.values()) taken.add(hexKey(r.landed));
  // Aimed tiles stay off limits for the pushed leaps.
  const blocked = new Set([...taken, ...aimed.keys()]);
  const pushed = leaps.filter((l) => !clean.has(l));
  const spot = new Map(pushed.map((l) => [l.unitId, leapLanding(s, start.get(l.unitId)!, l.to, blocked)]));
  for (const l of pushed) {
    const here = spot.get(l.unitId)!;
    const shared = pushed.some((o) => o !== l && hexEquals(spot.get(o.unitId)!, here));
    let landed = shared ? start.get(l.unitId)! : here;
    // The start tile can be taken by someone who walked in: come down on the nearest free tile.
    if (taken.has(hexKey(landed))) landed = nearestFree(s, landed, taken);
    taken.add(hexKey(landed));
    const hitId = standingAt.get(hexKey(l.to));
    result.set(l.unitId, { unitId: l.unitId, to: l.to, landed, bumped: true, ...(hitId ? { hitId } : {}) });
  }
  return leaps.map((l) => result.get(l.unitId)!);
}

function nearestFree(s: BattleState, h: Hex, taken: ReadonlySet<string>): Hex {
  let best = h;
  let bestD = Infinity;
  for (const k of s.tiles) {
    if (taken.has(k)) continue;
    const [q, r] = k.split(',').map(Number);
    const d = hexDistance(h, { q, r });
    if (d < bestD) [best, bestD] = [{ q, r }, d];
  }
  return best;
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
