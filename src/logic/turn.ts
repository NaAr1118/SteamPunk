// Simultaneous turn resolution: every unit's order for the turn runs at once.
//
// Rules:
// 1. Orders are checked against the state at the start of the turn; invalid ones are dropped.
// 2. Moves happen first, all at once. If two units move to the same tile, neither moves.
// 3. Then attacks, all at once. An attack follows its target, but misses if the target
//    moved out of range (or the attacker moved, which can't happen with one order per turn).
// 4. Damage is applied together, so a unit defeated this turn still lands its own attack.
//    Units at 0 HP are removed afterwards.
import { ATTACK_RANGE, type Action, type BattleState, type Outcome, type Unit, getUnit, outcome, validateAction } from './battle';
import { type Hex, hexDistance, hexKey } from './hex';

export type TurnEvent =
  | { type: 'move'; unitId: string; from: Hex; to: Hex }
  /** Two units tried to enter the same tile; both stay put. */
  | { type: 'blocked'; unitId: string; from: Hex; to: Hex }
  | { type: 'attack'; unitId: string; targetId: string; hit: boolean; damage: number; hpAfter: number }
  | { type: 'defeated'; unitId: string };

export interface TurnResult {
  readonly battle: BattleState;
  /** What happened, in phase order (moves, attacks, defeats), for the scene to animate. */
  readonly events: readonly TurnEvent[];
  readonly outcome: Outcome;
}

export function resolveTurn(s: BattleState, orders: readonly Action[]): TurnResult {
  const events: TurnEvent[] = [];
  // At most one valid order per unit: the first one given.
  const valid = new Map<string, Action>();
  for (const o of orders) if (!valid.has(o.unitId) && validateAction(s, o) === null) valid.set(o.unitId, o);

  // --- moves ---
  const moves = [...valid.values()].filter((o): o is Extract<Action, { type: 'move' }> => o.type === 'move');
  const claims = new Map<string, number>();
  for (const m of moves) claims.set(hexKey(m.to), (claims.get(hexKey(m.to)) ?? 0) + 1);
  const pos = new Map<string, Hex>(s.units.map((u) => [u.id, u.pos]));
  for (const m of moves) {
    const from = getUnit(s, m.unitId)!.pos;
    if (claims.get(hexKey(m.to)) === 1) {
      pos.set(m.unitId, m.to);
      events.push({ type: 'move', unitId: m.unitId, from, to: m.to });
    } else {
      events.push({ type: 'blocked', unitId: m.unitId, from, to: m.to });
    }
  }

  // --- attacks ---
  const hp = new Map<string, number>(s.units.map((u) => [u.id, u.hp]));
  for (const a of valid.values()) {
    if (a.type !== 'attack') continue;
    const attacker = getUnit(s, a.unitId)!;
    const inRange = hexDistance(pos.get(a.unitId)!, pos.get(a.targetId)!) <= ATTACK_RANGE;
    const damage = inRange ? attacker.damage : 0;
    const after = Math.max(0, hp.get(a.targetId)! - damage);
    hp.set(a.targetId, after);
    events.push({ type: 'attack', unitId: a.unitId, targetId: a.targetId, hit: inRange, damage, hpAfter: after });
  }

  // --- defeats ---
  const units: Unit[] = [];
  for (const u of s.units) {
    if (hp.get(u.id)! <= 0) events.push({ type: 'defeated', unitId: u.id });
    else units.push({ ...u, pos: pos.get(u.id)!, hp: hp.get(u.id)! });
  }

  const battle: BattleState = { ...s, turn: s.turn + 1, units };
  return { battle, events, outcome: outcome(battle) };
}
