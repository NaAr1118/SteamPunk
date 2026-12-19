// Turn-based battle rules. Pure data in, new data out: scenes only render this state.
import { type Hex, hexDistance, hexEquals, hexKey, hexNeighbors } from './hex';

export type Team = 'player' | 'enemy';

export interface Unit {
  readonly id: string;
  readonly name: string;
  readonly team: Team;
  readonly pos: Hex;
  /** Actions this unit can be ordered to take, in button order. */
  readonly actions: readonly ActionType[];
  /** Each unit may take one action per turn. */
  readonly hasActed: boolean;
}

export interface BattleState {
  readonly turn: number;
  /** Keys (hexKey) of tiles that exist on the field. */
  readonly tiles: ReadonlySet<string>;
  readonly units: readonly Unit[];
}

/** Everything a unit can do on its turn. New actions get added to this union. */
export type Action = { type: 'move'; unitId: string; to: Hex };
export type ActionType = Action['type'];

/** Display name of each action type. */
export const ACTION_LABELS: Record<ActionType, string> = {
  move: '이동',
};

export function createBattle(tiles: readonly Hex[], units: readonly Omit<Unit, 'hasActed'>[]): BattleState {
  const tileSet = new Set(tiles.map(hexKey));
  const occupied = new Set<string>();
  for (const u of units) {
    const k = hexKey(u.pos);
    if (!tileSet.has(k)) throw new Error(`unit ${u.id} is off the field`);
    if (occupied.has(k)) throw new Error(`unit ${u.id} shares a tile`);
    occupied.add(k);
  }
  return { turn: 1, tiles: tileSet, units: units.map((u) => ({ ...u, hasActed: false })) };
}

export const getUnit = (s: BattleState, id: string): Unit | undefined => s.units.find((u) => u.id === id);

export const unitAt = (s: BattleState, h: Hex): Unit | undefined => s.units.find((u) => hexEquals(u.pos, h));

export const isTile = (s: BattleState, h: Hex): boolean => s.tiles.has(hexKey(h));

/** Adjacent, existing, unoccupied tiles the unit may move to this turn. */
export function moveTargets(s: BattleState, unitId: string): Hex[] {
  const u = getUnit(s, unitId);
  if (!u || u.hasActed) return [];
  return hexNeighbors(u.pos).filter((h) => isTile(s, h) && !unitAt(s, h));
}

/** Tiles the unit could target with an action of this type right now. */
export function actionRange(s: BattleState, unitId: string, type: ActionType): Hex[] {
  const u = getUnit(s, unitId);
  if (!u || u.hasActed || !u.actions.includes(type)) return [];
  switch (type) {
    case 'move':
      return moveTargets(s, unitId);
  }
}

/** The concrete action for a unit, action type and chosen target tile. */
export function buildAction(type: ActionType, unitId: string, target: Hex): Action {
  switch (type) {
    case 'move':
      return { type: 'move', unitId, to: target };
  }
}

/** Why an action is not allowed, or null if it is. */
export function validateAction(s: BattleState, a: Action): string | null {
  const u = getUnit(s, a.unitId);
  if (!u) return 'unknown unit';
  if (u.hasActed) return 'unit already acted this turn';
  if (!u.actions.includes(a.type)) return 'unit cannot do that';
  switch (a.type) {
    case 'move':
      if (!isTile(s, a.to)) return 'target is not a tile';
      if (hexDistance(u.pos, a.to) !== 1) return 'target is not adjacent';
      if (unitAt(s, a.to)) return 'target is occupied';
      return null;
  }
}

/** Applies a valid action and marks the unit as having acted. Throws on invalid actions. */
export function performAction(s: BattleState, a: Action): BattleState {
  const err = validateAction(s, a);
  if (err) throw new Error(err);
  switch (a.type) {
    case 'move':
      return {
        ...s,
        units: s.units.map((u) => (u.id === a.unitId ? { ...u, pos: a.to, hasActed: true } : u)),
      };
  }
}

/** Ends the turn: every unit may act again. */
export function endTurn(s: BattleState): BattleState {
  return { ...s, turn: s.turn + 1, units: s.units.map((u) => ({ ...u, hasActed: false })) };
}
