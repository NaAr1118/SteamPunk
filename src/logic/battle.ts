// Turn-based battle rules. Pure data in, new data out: scenes only render this state.
import { type Hex, hexDistance, hexEquals, hexKey, hexNeighbors } from './hex';

export type Team = 'player' | 'enemy';

/** Default stats for every character, for now. */
export const DEFAULT_MAX_HP = 10;
export const DEFAULT_DAMAGE = 5;
/** Attack reaches enemies up to this many tiles away. */
export const ATTACK_RANGE = 3;

export interface Unit {
  readonly id: string;
  readonly name: string;
  readonly team: Team;
  readonly pos: Hex;
  readonly hp: number;
  readonly maxHp: number;
  /** Damage dealt by this unit's attack. */
  readonly damage: number;
  /** Actions this unit can be ordered to take, in button order. */
  readonly actions: readonly ActionType[];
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
  | { type: 'attack'; unitId: string; targetId: string };
export type ActionType = Action['type'];

/** Display name of each action type. */
export const ACTION_LABELS: Record<ActionType, string> = {
  move: '이동',
  attack: '공격',
};

export type UnitSetup = Pick<Unit, 'id' | 'name' | 'team' | 'pos' | 'actions'> &
  Partial<Pick<Unit, 'hp' | 'maxHp' | 'damage'>>;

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
      const maxHp = u.maxHp ?? DEFAULT_MAX_HP;
      return { damage: DEFAULT_DAMAGE, ...u, maxHp, hp: u.hp ?? maxHp };
    }),
  };
}

export const getUnit = (s: BattleState, id: string): Unit | undefined => s.units.find((u) => u.id === id);

export const unitAt = (s: BattleState, h: Hex): Unit | undefined => s.units.find((u) => hexEquals(u.pos, h));

export const isTile = (s: BattleState, h: Hex): boolean => s.tiles.has(hexKey(h));

export const isOpponent = (a: Unit, b: Unit): boolean => a.team !== b.team;

/** Adjacent, existing, unoccupied tiles the unit may move to. */
export function moveTargets(s: BattleState, unitId: string): Hex[] {
  const u = getUnit(s, unitId);
  if (!u) return [];
  return hexNeighbors(u.pos).filter((h) => isTile(s, h) && !unitAt(s, h));
}

/** Opponents the unit can attack from where it stands. */
export function attackTargets(s: BattleState, unitId: string): Unit[] {
  const u = getUnit(s, unitId);
  if (!u) return [];
  return s.units.filter((o) => isOpponent(u, o) && hexDistance(u.pos, o.pos) <= ATTACK_RANGE);
}

/** Tiles that can be picked as the target of an action. */
export function actionTargets(s: BattleState, unitId: string, type: ActionType): Hex[] {
  const u = getUnit(s, unitId);
  if (!u || !u.actions.includes(type)) return [];
  switch (type) {
    case 'move':
      return moveTargets(s, unitId);
    case 'attack':
      return attackTargets(s, unitId).map((o) => o.pos);
  }
}

/** Tiles shown as the action's reach (may be larger than the pickable targets). */
export function actionArea(s: BattleState, unitId: string, type: ActionType): Hex[] {
  const u = getUnit(s, unitId);
  if (!u || !u.actions.includes(type)) return [];
  switch (type) {
    case 'move':
      return moveTargets(s, unitId);
    case 'attack':
      return [...s.tiles]
        .map((k) => {
          const [q, r] = k.split(',').map(Number);
          return { q, r };
        })
        .filter((h) => {
          const d = hexDistance(u.pos, h);
          return d >= 1 && d <= ATTACK_RANGE;
        });
  }
}

/** The concrete action for a unit, action type and chosen target tile. */
export function buildAction(s: BattleState, type: ActionType, unitId: string, target: Hex): Action {
  switch (type) {
    case 'move':
      return { type: 'move', unitId, to: target };
    case 'attack': {
      const t = unitAt(s, target);
      if (!t) throw new Error('no unit on target tile');
      return { type: 'attack', unitId, targetId: t.id };
    }
  }
}

/** Why an order is not allowed (judged against the state when it is given), or null if it is. */
export function validateAction(s: BattleState, a: Action): string | null {
  const u = getUnit(s, a.unitId);
  if (!u) return 'unknown unit';
  if (!u.actions.includes(a.type)) return 'unit cannot do that';
  switch (a.type) {
    case 'move':
      if (!isTile(s, a.to)) return 'target is not a tile';
      if (hexDistance(u.pos, a.to) !== 1) return 'target is not adjacent';
      if (unitAt(s, a.to)) return 'target is occupied';
      return null;
    case 'attack': {
      const t = getUnit(s, a.targetId);
      if (!t) return 'unknown target';
      if (!isOpponent(u, t)) return 'target is not an opponent';
      if (hexDistance(u.pos, t.pos) > ATTACK_RANGE) return 'target is out of range';
      return null;
    }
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
