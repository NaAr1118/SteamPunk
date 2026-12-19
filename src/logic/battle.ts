// Turn-based battle rules. Pure data in, new data out: scenes only render this state.
import { HEX_DIRECTIONS, type Hex, hexAdd, hexDistance, hexEquals, hexKey, hexNeighbors } from './hex';

export type Team = 'player' | 'enemy';
export type UnitKind = 'gunner' | 'brawler' | 'medic' | 'marker';

// --- action tuning -----------------------------------------------------------

/** 베기: hits the chosen direction and the two directions beside it, one tile out. */
export const CLEAVE_DAMAGE = 3;
/** 이동: a unit that collides goes back and takes this, and so does the unit it bumped into. */
export const COLLISION_DAMAGE = 1;
/** 치유: heals an ally (or itself) within this many tiles. */
export const HEAL_AMOUNT = 3;
export const HEAL_RANGE = 1;
/** 표식: pick a tile within MARK_RANGE; enemies within MARK_RADIUS of it take double damage. */
export const MARK_RANGE = 2;
export const MARK_RADIUS = 1;
/** Turns the mark lasts, starting from the turn after it is applied. */
export const MARK_TURNS = 3;

export interface KindInfo {
  readonly name: string;
  readonly role: string;
  readonly maxHp: number;
  readonly actions: readonly ActionType[];
  /** Single-target ranged attack, for kinds that have 'attack'. */
  readonly attack?: { readonly range: number; readonly damage: number };
}

/** The four kinds of character. Both teams use the same kinds. */
export const KINDS: Record<UnitKind, KindInfo> = {
  gunner: { name: '사수', role: '원거리 공격', maxHp: 10, actions: ['move', 'attack'], attack: { range: 3, damage: 5 } },
  brawler: { name: '투사', role: '근접 광역', maxHp: 10, actions: ['move', 'cleave'] },
  medic: { name: '의무관', role: '회복 지원', maxHp: 10, actions: ['move', 'attack', 'heal'], attack: { range: 2, damage: 2 } },
  marker: { name: '표식술사', role: '약화 표식', maxHp: 10, actions: ['move', 'mark'] },
};

export interface Unit {
  readonly id: string;
  readonly kind: UnitKind;
  readonly name: string;
  readonly team: Team;
  readonly pos: Hex;
  readonly hp: number;
  readonly maxHp: number;
  /** Turns left of taking double damage (0 = not marked). */
  readonly vulnerable: number;
}

export interface BattleState {
  readonly turn: number;
  /** Keys (hexKey) of tiles that exist on the field. */
  readonly tiles: ReadonlySet<string>;
  /** Living units only: defeated units are removed. */
  readonly units: readonly Unit[];
}

/** Everything a unit can do on its turn. New actions get added to this union. */
export type Action =
  | { type: 'move'; unitId: string; to: Hex }
  | { type: 'attack'; unitId: string; targetId: string }
  /** `toward` is the adjacent tile in the chosen direction. */
  | { type: 'cleave'; unitId: string; toward: Hex }
  | { type: 'heal'; unitId: string; targetId: string }
  | { type: 'mark'; unitId: string; center: Hex };
export type ActionType = Action['type'];

/**
 * Who an action's effect lands on. A turn resolves in this order:
 * self (moves, self buffs) -> ally (heals, ally buffs) -> opponent (attacks and other actions on enemies or tiles).
 */
export type ActionPhase = 'self' | 'ally' | 'opponent';
export const PHASE_ORDER: readonly ActionPhase[] = ['self', 'ally', 'opponent'];
export const ACTION_PHASE: Record<ActionType, ActionPhase> = {
  move: 'self',
  heal: 'ally',
  attack: 'opponent',
  cleave: 'opponent',
  mark: 'opponent',
};

/** Display name of each action type. */
export const ACTION_LABELS: Record<ActionType, string> = {
  move: '이동',
  attack: '공격',
  cleave: '베기',
  heal: '치유',
  mark: '표식',
};

export type UnitSetup = Pick<Unit, 'id' | 'kind' | 'team' | 'pos'> & Partial<Pick<Unit, 'name' | 'hp' | 'vulnerable'>>;

export function createBattle(tiles: readonly Hex[], units: readonly UnitSetup[]): BattleState {
  const tileSet = new Set(tiles.map(hexKey));
  const occupied = new Set<string>();
  for (const u of units) {
    const k = hexKey(u.pos);
    if (!tileSet.has(k)) throw new Error(`unit ${u.id} is off the field`);
    if (occupied.has(k)) throw new Error(`unit ${u.id} shares a tile`);
    occupied.add(k);
  }
  return {
    turn: 1,
    tiles: tileSet,
    units: units.map((u) => {
      const info = KINDS[u.kind];
      return { name: info.name, vulnerable: 0, ...u, maxHp: info.maxHp, hp: u.hp ?? info.maxHp };
    }),
  };
}

export const getUnit = (s: BattleState, id: string): Unit | undefined => s.units.find((u) => u.id === id);

export const unitAt = (s: BattleState, h: Hex): Unit | undefined => s.units.find((u) => hexEquals(u.pos, h));

export const isTile = (s: BattleState, h: Hex): boolean => s.tiles.has(hexKey(h));

export const isOpponent = (a: Unit, b: Unit): boolean => a.team !== b.team;

export const canDo = (u: Unit, type: ActionType): boolean => KINDS[u.kind].actions.includes(type);

function tilesWithin(s: BattleState, center: Hex, min: number, max: number): Hex[] {
  const out: Hex[] = [];
  for (const k of s.tiles) {
    const [q, r] = k.split(',').map(Number);
    const d = hexDistance(center, { q, r });
    if (d >= min && d <= max) out.push({ q, r });
  }
  return out;
}

/** Adjacent tiles the unit may move to. Occupied tiles count: the move works if the tile empties this turn. */
export function moveTargets(s: BattleState, unitId: string): Hex[] {
  const u = getUnit(s, unitId);
  if (!u) return [];
  return hexNeighbors(u.pos).filter((h) => isTile(s, h));
}

/** Opponents the unit can hit with its ranged attack from where it stands. */
export function attackTargets(s: BattleState, unitId: string): Unit[] {
  const u = getUnit(s, unitId);
  const range = u && KINDS[u.kind].attack?.range;
  if (!u || !range) return [];
  return s.units.filter((o) => isOpponent(u, o) && hexDistance(u.pos, o.pos) <= range);
}

/** Allies (including itself) the unit can heal. */
export function healTargets(s: BattleState, unitId: string): Unit[] {
  const u = getUnit(s, unitId);
  if (!u) return [];
  return s.units.filter((o) => o.team === u.team && hexDistance(u.pos, o.pos) <= HEAL_RANGE);
}

/** The fan of up to three tiles hit by a cleave from `from` toward the adjacent tile `toward`. */
export function cleaveTiles(s: BattleState, from: Hex, toward: Hex): Hex[] {
  const i = HEX_DIRECTIONS.findIndex((d) => hexEquals(hexAdd(from, d), toward));
  if (i < 0) return [];
  return [i + 5, i, i + 1].map((j) => hexAdd(from, HEX_DIRECTIONS[j % 6])).filter((h) => isTile(s, h));
}

/** Tiles covered by a mark centered on `center`. */
export function markTiles(s: BattleState, center: Hex): Hex[] {
  return tilesWithin(s, center, 0, MARK_RADIUS);
}

/** Tiles that can be picked as the target of an action. */
export function actionTargets(s: BattleState, unitId: string, type: ActionType): Hex[] {
  const u = getUnit(s, unitId);
  if (!u || !canDo(u, type)) return [];
  switch (type) {
    case 'move':
      return moveTargets(s, unitId);
    case 'attack':
      return attackTargets(s, unitId).map((o) => o.pos);
    case 'cleave':
      return hexNeighbors(u.pos).filter((h) => isTile(s, h));
    case 'heal':
      return healTargets(s, unitId).map((o) => o.pos);
    case 'mark':
      return tilesWithin(s, u.pos, 0, MARK_RANGE);
  }
}

/** Tiles shown as the action's reach (may be larger than the pickable targets). */
export function actionArea(s: BattleState, unitId: string, type: ActionType): Hex[] {
  const u = getUnit(s, unitId);
  if (!u || !canDo(u, type)) return [];
  switch (type) {
    case 'attack':
      return tilesWithin(s, u.pos, 1, KINDS[u.kind].attack?.range ?? 0);
    case 'heal':
      return tilesWithin(s, u.pos, 0, HEAL_RANGE);
    default:
      return actionTargets(s, unitId, type);
  }
}

/** Tiles the action will affect if aimed at `target` (for previews). */
export function effectTiles(s: BattleState, unitId: string, type: ActionType, target: Hex): Hex[] {
  const u = getUnit(s, unitId);
  if (!u) return [];
  switch (type) {
    case 'cleave':
      return cleaveTiles(s, u.pos, target);
    case 'mark':
      return markTiles(s, target);
    default:
      return [target];
  }
}

/** The concrete action for a unit, action type and chosen target tile. */
export function buildAction(s: BattleState, type: ActionType, unitId: string, target: Hex): Action {
  const targetId = () => {
    const t = unitAt(s, target);
    if (!t) throw new Error('no unit on target tile');
    return t.id;
  };
  switch (type) {
    case 'move':
      return { type, unitId, to: target };
    case 'attack':
      return { type, unitId, targetId: targetId() };
    case 'cleave':
      return { type, unitId, toward: target };
    case 'heal':
      return { type, unitId, targetId: targetId() };
    case 'mark':
      return { type, unitId, center: target };
  }
}

/** Why an order is not allowed (judged against the state when it is given), or null if it is. */
export function validateAction(s: BattleState, a: Action): string | null {
  const u = getUnit(s, a.unitId);
  if (!u) return 'unknown unit';
  if (!canDo(u, a.type)) return 'unit cannot do that';
  switch (a.type) {
    case 'move':
      if (!isTile(s, a.to)) return 'target is not a tile';
      if (hexDistance(u.pos, a.to) !== 1) return 'target is not adjacent';
      return null;
    case 'attack': {
      const t = getUnit(s, a.targetId);
      if (!t) return 'unknown target';
      if (!isOpponent(u, t)) return 'target is not an opponent';
      if (hexDistance(u.pos, t.pos) > KINDS[u.kind].attack!.range) return 'target is out of range';
      return null;
    }
    case 'cleave':
      if (!isTile(s, a.toward) || hexDistance(u.pos, a.toward) !== 1) return 'direction is not an adjacent tile';
      return null;
    case 'heal': {
      const t = getUnit(s, a.targetId);
      if (!t) return 'unknown target';
      if (t.team !== u.team) return 'target is not an ally';
      if (hexDistance(u.pos, t.pos) > HEAL_RANGE) return 'target is out of range';
      return null;
    }
    case 'mark':
      if (!isTile(s, a.center)) return 'target is not a tile';
      if (hexDistance(u.pos, a.center) > MARK_RANGE) return 'target is out of range';
      return null;
  }
}

export type Outcome = 'ongoing' | 'victory' | 'defeat' | 'draw';

/** Victory when no enemies are left, defeat when no player units are left, draw when both fall together. */
export function outcome(s: BattleState): Outcome {
  const players = s.units.some((u) => u.team === 'player');
  const enemies = s.units.some((u) => u.team === 'enemy');
  if (players && enemies) return 'ongoing';
  if (players) return 'victory';
  if (enemies) return 'defeat';
  return 'draw';
}
