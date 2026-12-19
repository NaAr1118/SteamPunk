// Enemy decision making. Simple and deterministic on purpose:
// each kind uses its own action when it would do something useful, otherwise it closes in.
import {
  type Action,
  type BattleState,
  HEAL_AMOUNT,
  type Unit,
  actionTargets,
  attackTargets,
  canDo,
  cleaveTiles,
  healTargets,
  isOpponent,
  markTiles,
  moveTargets,
  unitAt,
} from './battle';
import { type Hex, hexDistance, hexEquals, hexKey } from './hex';

/**
 * Orders for every unit of a team, decided from the state at the start of the turn.
 * Units nearest the foes decide first, so the ones behind can step into tiles they are leaving.
 */
export function teamOrders(s: BattleState, team: Unit['team']): Action[] {
  const foes = s.units.filter((x) => x.team !== team);
  const front = (u: Unit) => Math.min(...foes.map((f) => hexDistance(u.pos, f.pos)));
  const claimed = new Set<string>();
  const vacated = new Set<string>();
  const orders: Action[] = [];
  for (const u of s.units.filter((x) => x.team === team).sort((a, b) => front(a) - front(b))) {
    const o = chooseOrder(s, u, claimed, vacated);
    if (!o) continue;
    if (o.type === 'move') {
      claimed.add(hexKey(o.to));
      vacated.add(hexKey(u.pos));
    }
    orders.push(o);
  }
  // Keep the team's usual order for readability.
  const index = new Map(s.units.map((u, i) => [u.id, i]));
  return orders.sort((a, b) => index.get(a.unitId)! - index.get(b.unitId)!);
}

/** HP that actually stands between a unit and defeat, counting the damage-doubling mark. */
const effectiveHp = (u: Unit) => (u.vulnerable > 0 ? u.hp / 2 : u.hp);

/**
 * `claimed`: tiles teammates already move into. `vacated`: tiles of teammates that move away,
 * which this unit may step into (the move works if they get away).
 */
export function chooseOrder(
  s: BattleState,
  u: Unit,
  claimed: ReadonlySet<string> = new Set(),
  vacated: ReadonlySet<string> = new Set(),
): Action | null {
  const foes = s.units.filter((o) => isOpponent(u, o));
  if (foes.length === 0) return null;

  if (canDo(u, 'heal')) {
    const hurt = healTargets(s, u.id)
      .filter((a) => a.maxHp - a.hp >= HEAL_AMOUNT)
      .sort((a, b) => a.hp - b.hp || a.id.localeCompare(b.id))[0];
    if (hurt) return { type: 'heal', unitId: u.id, targetId: hurt.id };
  }

  if (canDo(u, 'attack')) {
    const target = [...attackTargets(s, u.id)].sort(
      (a, b) =>
        effectiveHp(a) - effectiveHp(b) ||
        hexDistance(u.pos, a.pos) - hexDistance(u.pos, b.pos) ||
        a.id.localeCompare(b.id),
    )[0];
    if (target) return { type: 'attack', unitId: u.id, targetId: target.id };
  }

  if (canDo(u, 'cleave')) {
    const hitsToward = (t: Hex) => foes.filter((f) => cleaveTiles(s, u.pos, t).some((h) => hexEquals(h, f.pos))).length;
    const best = bestBy(actionTargets(s, u.id, 'cleave'), hitsToward);
    if (best) return { type: 'cleave', unitId: u.id, toward: best };
  }

  if (canDo(u, 'mark')) {
    // Only count foes that aren't already marked for longer than this turn.
    const fresh = foes.filter((f) => f.vulnerable <= 1);
    const covered = (c: Hex) => fresh.filter((f) => markTiles(s, c).some((h) => hexEquals(h, f.pos))).length;
    const best = bestBy(actionTargets(s, u.id, 'mark'), covered);
    if (best) return { type: 'mark', unitId: u.id, center: best };
  }

  // Close in on the nearest foe, into an empty tile or one a teammate is leaving (never bump on purpose).
  const distToFoe = (h: Hex) => Math.min(...foes.map((f) => hexDistance(h, f.pos)));
  let step: Hex | null = null;
  let bestDist = distToFoe(u.pos);
  for (const h of moveTargets(s, u.id)) {
    if (claimed.has(hexKey(h)) || (unitAt(s, h) && !vacated.has(hexKey(h)))) continue;
    const d = distToFoe(h);
    if (d < bestDist) {
      step = h;
      bestDist = d;
    }
  }
  return step ? { type: 'move', unitId: u.id, to: step } : null;
}

/** The option with the highest positive score (first one wins ties), or null if none scores. */
function bestBy(options: Hex[], score: (h: Hex) => number): Hex | null {
  let best: Hex | null = null;
  let top = 0;
  for (const h of options) {
    const v = score(h);
    if (v > top) {
      best = h;
      top = v;
    }
  }
  return best;
}
