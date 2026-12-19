// The player's command flow: select a unit -> pick an action -> pick a target -> confirm.
// Pure state machine; the scenes only render it and forward input to it.
import { type ActionType, type BattleState, actionRange, buildAction, getUnit, performAction, unitAt } from './battle';
import { type Hex, hexEquals } from './hex';

export type CommandState =
  | { readonly phase: 'idle' }
  /** A unit is selected: camera zooms in, info and action panels are shown. */
  | { readonly phase: 'selected'; readonly unitId: string }
  /** An action was picked: its range is shown and the player picks a target tile. */
  | { readonly phase: 'targeting'; readonly unitId: string; readonly action: ActionType; readonly target: Hex | null };

export const IDLE: CommandState = { phase: 'idle' };

/** Player units can be selected (even after acting, to inspect them). */
function selectableAt(b: BattleState, h: Hex): string | null {
  const u = unitAt(b, h);
  return u && u.team === 'player' ? u.id : null;
}

/** A click on a field tile (or null for empty space outside the field). */
export function clickTile(b: BattleState, c: CommandState, h: Hex | null): CommandState {
  switch (c.phase) {
    case 'idle': {
      const id = h && selectableAt(b, h);
      return id ? { phase: 'selected', unitId: id } : c;
    }
    case 'selected': {
      const id = h && selectableAt(b, h);
      return id && id !== c.unitId ? { phase: 'selected', unitId: id } : IDLE;
    }
    case 'targeting': {
      // Inside the range picks the target; anything else cancels the command.
      if (h && actionRange(b, c.unitId, c.action).some((t) => hexEquals(t, h))) return { ...c, target: h };
      return IDLE;
    }
  }
}

/** Whether the selected unit's action button is enabled. */
export function canChoose(b: BattleState, unitId: string, action: ActionType): boolean {
  const u = getUnit(b, unitId);
  return !!u && !u.hasActed && u.actions.includes(action) && actionRange(b, unitId, action).length > 0;
}

/** Pressing an action button in the panel. */
export function chooseAction(b: BattleState, c: CommandState, action: ActionType): CommandState {
  if (c.phase !== 'selected' || !canChoose(b, c.unitId, action)) return c;
  return { phase: 'targeting', unitId: c.unitId, action, target: null };
}

/** Pressing "행동 시작": runs the ordered action once a target is picked. */
export function confirm(b: BattleState, c: CommandState): { battle: BattleState; command: CommandState } {
  if (c.phase !== 'targeting' || !c.target) return { battle: b, command: c };
  return { battle: performAction(b, buildAction(c.action, c.unitId, c.target)), command: IDLE };
}
