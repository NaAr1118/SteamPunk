// The player's command flow: select a unit -> pick an action -> pick a target -> 전투 시작.
// Pure state machine; the scenes only render it and forward input to it.
import { type Action, type ActionType, type BattleState, actionArea, actionTargets, buildAction, unitAt } from './battle';
import { type Hex, hexEquals } from './hex';

export type CommandState =
  | { readonly phase: 'idle' }
  /** A unit is selected: camera zooms in, info and action panels are shown. */
  | { readonly phase: 'selected'; readonly unitId: string }
  /** An action was picked: its range is shown and the player picks a target tile. */
  | { readonly phase: 'targeting'; readonly unitId: string; readonly action: ActionType; readonly target: Hex | null };

export const IDLE: CommandState = { phase: 'idle' };

const has = (list: Hex[], h: Hex) => list.some((t) => hexEquals(t, h));

function playerUnitAt(b: BattleState, h: Hex): string | null {
  const u = unitAt(b, h);
  return u && u.team === 'player' ? u.id : null;
}

/** A click on a field tile (or null for empty space outside the field). */
export function clickTile(b: BattleState, c: CommandState, h: Hex | null): CommandState {
  switch (c.phase) {
    case 'idle': {
      const id = h && playerUnitAt(b, h);
      return id ? { phase: 'selected', unitId: id } : c;
    }
    case 'selected': {
      const id = h && playerUnitAt(b, h);
      return id && id !== c.unitId ? { phase: 'selected', unitId: id } : IDLE;
    }
    case 'targeting': {
      if (!h) return IDLE;
      // A valid target picks it; elsewhere inside the shown range does nothing; outside cancels.
      if (has(actionTargets(b, c.unitId, c.action), h)) return { ...c, target: h };
      if (has(actionArea(b, c.unitId, c.action), h)) return c;
      return IDLE;
    }
  }
}

/** Whether the selected unit's action button is enabled. */
export function canChoose(b: BattleState, unitId: string, action: ActionType): boolean {
  return actionTargets(b, unitId, action).length > 0;
}

/** Pressing an action button in the panel. */
export function chooseAction(b: BattleState, c: CommandState, action: ActionType): CommandState {
  if (c.phase !== 'selected' || !canChoose(b, c.unitId, action)) return c;
  return { phase: 'targeting', unitId: c.unitId, action, target: null };
}

/** The order to carry out when 전투 시작 is pressed, or null if no target is picked yet. */
export function orderFor(b: BattleState, c: CommandState): Action | null {
  if (c.phase !== 'targeting' || !c.target) return null;
  return buildAction(b, c.action, c.unitId, c.target);
}
