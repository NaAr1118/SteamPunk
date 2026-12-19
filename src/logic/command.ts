// The player's command flow: select a unit -> pick an action -> pick a target.
// Picking the target records that unit's order for the turn; once orders are in, 전투 시작 runs them.
// Pure state machine; the scenes only render it and forward input to it.
import { type Action, type ActionType, type BattleState, actionArea, actionTargets, buildAction, unitAt } from './battle';
import { type Hex, hexEquals } from './hex';

export type CommandState =
  | { readonly mode: 'idle' }
  /** A unit is selected: camera zooms in, info and action panels are shown. */
  | { readonly mode: 'selected'; readonly unitId: string }
  /** An action was picked: its range is shown and the player picks a target tile. */
  | { readonly mode: 'targeting'; readonly unitId: string; readonly action: ActionType };

export const IDLE: CommandState = { mode: 'idle' };

/** Orders given this turn, one per player unit. */
export type Orders = ReadonlyMap<string, Action>;

const has = (list: Hex[], h: Hex) => list.some((t) => hexEquals(t, h));

function playerUnitAt(b: BattleState, h: Hex): string | null {
  const u = unitAt(b, h);
  return u && u.team === 'player' ? u.id : null;
}

export interface ClickResult {
  readonly command: CommandState;
  /** Set when the click picked a target: the order to record for the unit. */
  readonly order?: Action;
}

/** A click on a field tile (or null for empty space outside the field). */
export function clickTile(b: BattleState, c: CommandState, h: Hex | null): ClickResult {
  switch (c.mode) {
    case 'idle': {
      const id = h && playerUnitAt(b, h);
      return { command: id ? { mode: 'selected', unitId: id } : c };
    }
    case 'selected': {
      const id = h && playerUnitAt(b, h);
      return { command: id && id !== c.unitId ? { mode: 'selected', unitId: id } : IDLE };
    }
    case 'targeting': {
      if (!h) return { command: IDLE };
      // A valid target records the order; elsewhere inside the shown range does nothing; outside cancels.
      if (has(actionTargets(b, c.unitId, c.action), h)) {
        return { command: IDLE, order: buildAction(b, c.action, c.unitId, h) };
      }
      if (has(actionArea(b, c.unitId, c.action), h)) return { command: c };
      return { command: IDLE };
    }
  }
}

/** Whether the selected unit's action button is enabled. */
export function canChoose(b: BattleState, unitId: string, action: ActionType): boolean {
  return actionTargets(b, unitId, action).length > 0;
}

/** Pressing an action button in the panel. */
export function chooseAction(b: BattleState, c: CommandState, action: ActionType): CommandState {
  if (c.mode !== 'selected' || !canChoose(b, c.unitId, action)) return c;
  return { mode: 'targeting', unitId: c.unitId, action };
}

/** Records (or replaces) a unit's order for this turn. */
export function setOrder(orders: Orders, order: Action): Orders {
  return new Map(orders).set(order.unitId, order);
}

/** Orders that still make sense: units that are alive, on the player team and not busy with a delayed action. */
export function livingOrders(b: BattleState, orders: Orders): Action[] {
  return [...orders.values()].filter((o) => b.units.some((u) => u.id === o.unitId && u.team === 'player' && !u.charge));
}
