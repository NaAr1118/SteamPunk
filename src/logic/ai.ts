// Enemy decision making. Simple on purpose: attack if anyone is in range, otherwise close in.
import { type Action, type BattleState, type Unit, attackTargets, isOpponent, moveTargets } from './battle';
import { type Hex, hexDistance } from './hex';

/** Orders for every unit of a team, decided from the state at the start of the turn. */
export function teamOrders(s: BattleState, team: Unit['team']): Action[] {
  return s.units.filter((u) => u.team === team).flatMap((u) => {
    const o = chooseOrder(s, u);
    return o ? [o] : [];
  });
}

export function chooseOrder(s: BattleState, u: Unit): Action | null {
  if (u.actions.includes('attack')) {
    // Weakest target first, then nearest, then by id for determinism.
    const target = [...attackTargets(s, u.id)].sort(
      (a, b) => a.hp - b.hp || hexDistance(u.pos, a.pos) - hexDistance(u.pos, b.pos) || a.id.localeCompare(b.id),
    )[0];
    if (target) return { type: 'attack', unitId: u.id, targetId: target.id };
  }
  if (u.actions.includes('move')) {
    const foes = s.units.filter((o) => isOpponent(u, o));
    if (foes.length === 0) return null;
    const distToFoe = (h: Hex) => Math.min(...foes.map((f) => hexDistance(h, f.pos)));
    let best: Hex | null = null;
    let bestDist = distToFoe(u.pos);
    for (const h of moveTargets(s, u.id)) {
      const d = distToFoe(h);
      if (d < bestDist) {
        best = h;
        bestDist = d;
      }
    }
    if (best) return { type: 'move', unitId: u.id, to: best };
  }
  return null;
}
