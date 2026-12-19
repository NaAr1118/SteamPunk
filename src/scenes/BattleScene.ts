import Phaser from 'phaser';
import { teamOrders } from '../logic/ai';
import {
  ACTION_LABELS,
  type Action,
  type ActionType,
  type BattleState,
  type Outcome,
  type Unit,
  type UnitSetup,
  actionArea,
  actionTargets,
  cleaveTiles,
  createBattle,
  effectTiles,
  getUnit,
  isMarked,
  leapLanding,
  markTiles,
  markPhasesLeft,
  phaseIndex,
  unitAt,
} from '../logic/battle';
import { type CommandState, IDLE, type Orders, chooseAction, clickTile, livingOrders, setOrder } from '../logic/command';
import { type Hex, hex, hexCorners, hexEquals, hexKey, hexToPixel, pixelToHex, rectangleField } from '../logic/hex';
import { type PhaseEvent, type PhaseResult, resolvePhase } from '../logic/turn';
import type { BattleUIScene } from './BattleUIScene';
import { COLORS, FONT, drawUnitIcon } from './theme';

const FIELD_COLS = 11;
const FIELD_ROWS = 7;
const HEX_SIZE = 36;
/** Camera zoom while a unit is selected. */
export const SELECT_ZOOM = 1.5;
const CAMERA_MS = 300;
const MOVE_MS = 300;
const SHOT_MS = 280;
const LEAP_MS = 520;
const HP_BAR_W = 40;

/** Offset (column, row) on the rectangular field to axial coordinates. */
const at = (col: number, row: number) => hex(col - Math.floor(row / 2), row);

/** Colors of each action's range and order markers. */
const ACTION_TONE: Record<ActionType, { fill: number; edge: number }> = {
  move: { fill: COLORS.rangeFill, edge: COLORS.rangeEdge },
  attack: { fill: COLORS.attackArea, edge: COLORS.attackEdge },
  cleave: { fill: 0x8c5a1f, edge: COLORS.cleave },
  heal: { fill: 0x3f7a3a, edge: COLORS.heal },
  mark: { fill: 0x5b2a8a, edge: COLORS.mark },
  leap: { fill: 0x6a6458, edge: COLORS.leap },
};

/** Starting line-up: both teams field one of each kind, mirrored. */
const LINEUP: UnitSetup[] = [
  { id: 'p-medic', kind: 'medic', team: 'player', pos: at(1, 1) },
  { id: 'p-brawler', kind: 'brawler', team: 'player', pos: at(2, 2) },
  { id: 'p-gunner', kind: 'gunner', team: 'player', pos: at(1, 3) },
  { id: 'p-marker', kind: 'marker', team: 'player', pos: at(2, 4) },
  { id: 'e-medic', kind: 'medic', team: 'enemy', pos: at(9, 1) },
  { id: 'e-brawler', kind: 'brawler', team: 'enemy', pos: at(8, 2) },
  { id: 'e-gunner', kind: 'gunner', team: 'enemy', pos: at(9, 3) },
  { id: 'e-marker', kind: 'marker', team: 'enemy', pos: at(8, 4) },
];

/** What the UI scene needs to draw, and the commands it can send back. */
export interface BattleController {
  battle(): BattleState;
  command(): CommandState;
  outcome(): Outcome;
  /** Orders given so far this phase. */
  orders(): Orders;
  /** Whether 전투 시작 would do something: an order was given, or a unit's delayed action is due. */
  canStart(): boolean;
  /** True while a turn is playing out. */
  busy(): boolean;
  attach(ui: BattleUIScene): void;
  chooseAction(action: ActionType): void;
  /** 전투 시작: the player's orders and the enemies' orders all run at once, then the next phase starts. */
  startCombat(): void;
  cancel(): void;
  restart(): void;
}

/** Debug/test handle exposed as window.__BATTLE__. */
export interface BattleDebug {
  state(): BattleState;
  command(): CommandState;
  outcome(): Outcome;
  orders(): Action[];
  zoom(): number;
  /** True once camera pan/zoom, panels and turn animations have finished. */
  settled(): boolean;
  /** Where tile (q, r) is on screen, in game pixels (accounts for camera zoom). */
  tileCenter(q: number, r: number): { x: number; y: number };
  /** Where a named UI button is on screen, in game pixels. */
  button(name: string): { x: number; y: number; enabled: boolean } | null;
  /** Events of the last resolved phase. */
  lastEvents(): readonly PhaseEvent[];
}

/** The battle field: hex tiles and units, plus the camera. HUD and panels live in BattleUIScene. */
export class BattleScene extends Phaser.Scene implements BattleController {
  private state!: BattleState;
  private cmd: CommandState = IDLE;
  private pending: Orders = new Map();
  private result: Outcome = 'ongoing';
  private turnEvents: readonly PhaseEvent[] = [];
  private hovered: Hex | null = null;
  private origin = { x: 0, y: 0 };
  private overlay!: Phaser.GameObjects.Graphics;
  /** Drawn above the unit icons: move arrows between adjacent tiles would be hidden under them. */
  private overlayTop!: Phaser.GameObjects.Graphics;
  /** "막히면 여기" under the fallback tile of a leap being aimed. */
  private previewLabel!: Phaser.GameObjects.Text;
  private unitSprites = new Map<string, Phaser.GameObjects.Container>();
  private ui?: BattleUIScene;
  private animating = false;

  constructor() {
    super('Battle');
  }

  create(): void {
    const tiles = rectangleField(FIELD_COLS, FIELD_ROWS);
    this.state = createBattle(tiles, LINEUP);
    this.cmd = IDLE;
    this.pending = new Map();
    this.result = 'ongoing';
    this.turnEvents = [];
    this.animating = false;
    this.hovered = null;
    this.unitSprites.clear();
    this.cameras.main.setZoom(1).centerOn(this.scale.width / 2, this.scale.height / 2);

    this.computeOrigin(tiles);
    this.drawTiles(this.add.graphics());
    this.overlay = this.add.graphics();
    this.overlayTop = this.add.graphics().setDepth(12);
    this.previewLabel = this.add
      .text(0, 0, '막히면 여기', { fontFamily: FONT, fontSize: '11px', color: '#dff8fb', backgroundColor: '#1b140e', padding: { x: 3, y: 1 } })
      .setOrigin(0.5)
      .setDepth(13)
      .setVisible(false);
    for (const u of this.state.units) this.unitSprites.set(u.id, this.createUnitSprite(u));

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const h = this.hexAt(p.worldX, p.worldY);
      if ((h && this.hovered && hexEquals(h, this.hovered)) || h === this.hovered) return;
      this.hovered = h;
      this.drawOverlay();
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.animating || this.result !== 'ongoing') return;
      const r = clickTile(this.state, this.cmd, this.hexAt(p.worldX, p.worldY));
      if (r.order) this.pending = setOrder(this.pending, r.order);
      this.setCommand(r.command);
    });
    this.input.keyboard?.on('keydown-ESC', () => this.cancel());
    this.input.keyboard?.on('keydown-ENTER', () => this.startCombat());

    this.drawOverlay();
    // The UI scene calls attach() once it is created; the game is ready after that.
    this.scene.launch('BattleUI', { controller: this as BattleController });
  }

  // --- BattleController ---------------------------------------------------

  battle(): BattleState {
    return this.state;
  }

  command(): CommandState {
    return this.cmd;
  }

  outcome(): Outcome {
    return this.result;
  }

  orders(): Orders {
    return this.pending;
  }

  busy(): boolean {
    return this.animating;
  }

  canStart(): boolean {
    return livingOrders(this.state, this.pending).length > 0 || this.state.units.some((u) => u.team === 'player' && u.charge);
  }

  attach(ui: BattleUIScene): void {
    this.ui = ui;
    ui.render();
    this.exposeDebug();
    this.game.events.emit('scene-ready', this.scene.key);
    (window as unknown as { __GAME_READY__?: boolean }).__GAME_READY__ = true;
  }

  chooseAction(action: ActionType): void {
    this.setCommand(chooseAction(this.state, this.cmd, action));
  }

  startCombat(): void {
    if (this.animating || this.result !== 'ongoing' || !this.canStart()) return;
    const mine = livingOrders(this.state, this.pending);
    const turn = resolvePhase(this.state, [...mine, ...teamOrders(this.state, 'enemy')]);
    this.turnEvents = turn.events;
    this.pending = new Map();
    this.animating = true;
    this.setCommand(IDLE);
    void this.playTurn(turn).then(() => {
      this.state = turn.battle;
      this.result = turn.outcome;
      this.animating = false;
      this.render();
    });
  }

  cancel(): void {
    if (this.animating) return;
    this.setCommand(IDLE);
  }

  restart(): void {
    this.scene.restart();
  }

  // --- state changes ---------------------------------------------------------

  private setCommand(next: CommandState): void {
    const prev = this.cmd;
    this.cmd = next;
    const selectedNow = next.mode === 'selected' ? next.unitId : null;
    const selectedBefore = prev.mode === 'selected' ? prev.unitId : null;
    if (selectedNow && selectedNow !== selectedBefore) this.focusUnit(selectedNow);
    else if (!selectedNow && selectedBefore) this.resetCamera();
    this.render();
  }

  private render(): void {
    this.drawOverlay();
    this.ui?.render();
  }

  // --- turn playback -------------------------------------------------------------

  /**
   * Plays a resolved phase step by step: new delayed orders, self (moves, then leaps), ally (heals),
   * opponent (attacks, cleaves, marks), then defeats.
   */
  private async playTurn(turn: PhaseResult): Promise<void> {
    const events = turn.events;
    const of = <T extends PhaseEvent['type']>(t: T) => events.filter((e): e is Extract<PhaseEvent, { type: T }> => e.type === t);

    // Delayed orders: the unit starts waiting (badge appears).
    await Promise.all(
      of('charge').map((e) => {
        this.setChargeBadge(e.unitId, true);
        return this.popup(this.unitSprites.get(e.unitId), `${ACTION_LABELS[e.action.type]} 대기`, '#ffcf7a', false);
      }),
    );

    await Promise.all([
      ...of('move').map((e) => this.tweenP(this.unitSprites.get(e.unitId), { ...this.tileCenter(e.to), duration: MOVE_MS })),
      // A colliding unit starts toward the tile, bumps, and goes back; both sides show the damage.
      ...of('collide').map(async (e) => {
        const from = this.tileCenter(e.from);
        const to = this.tileCenter(e.to);
        const sprite = this.unitSprites.get(e.unitId);
        await this.tweenP(sprite, {
          x: from.x + (to.x - from.x) * 0.45,
          y: from.y + (to.y - from.y) * 0.45,
          duration: MOVE_MS / 2,
          yoyo: true,
        });
        await Promise.all([
          this.popup(sprite, `충돌 -${e.damage}`, '#ffb35c', true),
          e.hitId ? this.popup(this.unitSprites.get(e.hitId), `충돌 -${e.hitDamage}`, '#ffb35c', true) : Promise.resolve(),
        ]);
      }),
    ]);

    // Leaps come down after the moves.
    await Promise.all(of('leap').map((e) => this.playLeap(e)));

    // Ally step: heals.
    await Promise.all(of('heal').map((e) => this.playHeal(e)));

    // Opponent / tile step: attacks, cleaves and marks, all at once.
    await Promise.all(
      events.map((e) => {
        switch (e.type) {
          case 'attack':
            return this.playShot(e.unitId, e.targetId, e.hit, e.damage);
          case 'cleave':
            return this.playCleave(e);
          case 'mark':
            return this.flashTiles(e.tiles, COLORS.mark);
          default:
            return Promise.resolve();
        }
      }),
    );

    // Bars and badges now show the end-of-phase values.
    for (const u of turn.battle.units) {
      this.setHpBar(u.id, u.hp);
      this.setUnitBadges(u, phaseIndex(turn.battle));
    }
    for (const e of of('defeated')) this.setHpBar(e.unitId, 0);

    await Promise.all(
      of('defeated').map(async (e) => {
        const sprite = this.unitSprites.get(e.unitId);
        await this.tweenP(sprite, { alpha: 0, scale: 0.6, duration: 350 });
        sprite?.destroy();
        this.unitSprites.delete(e.unitId);
      }),
    );
  }

  private async playShot(fromId: string, toId: string, hit: boolean, damage: number): Promise<void> {
    const from = this.unitSprites.get(fromId);
    const to = this.unitSprites.get(toId);
    if (!from || !to) return;
    // A glowing brass bolt flies to the target (or past it on a miss).
    const bolt = this.add.circle(from.x, from.y, 6, 0xffd27a).setStrokeStyle(2, 0xfff3c4).setDepth(20);
    const endX = hit ? to.x : to.x + (to.x - from.x) * 0.3 + 18;
    const endY = hit ? to.y : to.y + (to.y - from.y) * 0.3 - 18;
    await this.tweenP(bolt, { x: endX, y: endY, duration: SHOT_MS, ease: 'Quad.easeIn' });
    bolt.destroy();
    await this.popup(to, hit ? `-${damage}` : '빗나감', hit ? '#ff7a5c' : '#d8cbb0', hit);
  }

  /** A parabola to the target tile; when pushed aside, a short slide to where it came down. */
  private async playLeap(e: Extract<PhaseEvent, { type: 'leap' }>): Promise<void> {
    const sprite = this.unitSprites.get(e.unitId);
    if (!sprite) return;
    const from = this.tileCenter(e.from);
    const pushed = !hexEquals(e.to, e.landed);
    const aim = this.tileCenter(e.to);
    const land = this.tileCenter(e.landed);
    // Pushed aside: comes down at the edge of the target tile, then slides off.
    const peakTo = pushed ? { x: aim.x + (land.x - aim.x) * 0.45, y: aim.y + (land.y - aim.y) * 0.45 } : land;
    this.setChargeBadge(e.unitId, false);
    sprite.setDepth(15);
    const arc = { t: 0 };
    await this.tweenP(arc, {
      t: 1,
      duration: LEAP_MS,
      ease: 'Linear',
      onUpdate: () => {
        const t = arc.t;
        sprite.setPosition(from.x + (peakTo.x - from.x) * t, from.y + (peakTo.y - from.y) * t - Math.sin(Math.PI * t) * 70);
        sprite.setScale(1 + Math.sin(Math.PI * t) * 0.15);
      },
    });
    sprite.setDepth(10);
    if (!pushed) return;
    await this.tweenP(sprite, { x: land.x, y: land.y, duration: 160, ease: 'Quad.easeOut' });
    await Promise.all([
      this.popup(sprite, `충돌 -${e.damage}`, '#ffb35c', true),
      e.hitId ? this.popup(this.unitSprites.get(e.hitId), `충돌 -${e.hitDamage}`, '#ffb35c', true) : Promise.resolve(),
    ]);
  }

  private async playCleave(e: Extract<PhaseEvent, { type: 'cleave' }>): Promise<void> {
    const sprite = this.unitSprites.get(e.unitId);
    if (sprite && e.tiles.length) {
      // Lunge toward the middle of the fan.
      const mid = this.tileCenter(e.tiles[Math.floor(e.tiles.length / 2)]);
      void this.tweenP(sprite, { x: sprite.x + (mid.x - sprite.x) * 0.25, y: sprite.y + (mid.y - sprite.y) * 0.25, duration: 120, yoyo: true });
    }
    await this.flashTiles(e.tiles, COLORS.cleave);
    await Promise.all(e.hits.map((h) => this.popup(this.unitSprites.get(h.targetId), `-${h.damage}`, '#ff7a5c', true)));
  }

  private async playHeal(e: Extract<PhaseEvent, { type: 'heal' }>): Promise<void> {
    const to = this.unitSprites.get(e.targetId);
    if (!to) return;
    if (e.success) {
      const ring = this.add.circle(to.x, to.y, 10, COLORS.heal, 0.5).setDepth(19);
      await this.tweenP(ring, { scale: 2.6, alpha: 0, duration: SHOT_MS });
      ring.destroy();
    }
    await this.popup(to, e.success ? `+${e.amount}` : '실패', e.success ? '#9be08a' : '#d8cbb0', false);
  }

  private async flashTiles(tiles: Hex[], color: number): Promise<void> {
    const g = this.add.graphics().setDepth(5);
    for (const t of tiles) {
      g.fillStyle(color, 0.6);
      g.fillPoints(this.hexPoints(t, 3), true);
    }
    await this.tweenP(g, { alpha: 0, duration: 450, ease: 'Quad.easeIn' });
    g.destroy();
  }

  private async popup(at: Phaser.GameObjects.Container | undefined, label: string, color: string, flash: boolean): Promise<void> {
    if (!at) return;
    const text = this.add
      .text(at.x, at.y - 54, label, { fontFamily: FONT, fontSize: label.length > 3 ? '16px' : '24px', color })
      .setOrigin(0.5)
      .setStroke('#1b140e', 4)
      .setDepth(30);
    await Promise.all([
      this.tweenP(text, { y: text.y - 26, alpha: 0, duration: 650, ease: 'Sine.easeOut' }),
      flash ? this.tweenP(at, { alpha: 0.3, duration: 90, yoyo: true, repeat: 1 }) : Promise.resolve(),
    ]);
    text.destroy();
  }

  private tweenP(target: object | undefined, config: Omit<Phaser.Types.Tweens.TweenBuilderConfig, 'targets'>): Promise<void> {
    if (!target) return Promise.resolve();
    return new Promise((resolve) => {
      this.tweens.add({ ease: 'Sine.easeInOut', ...config, targets: target, onComplete: () => resolve() });
    });
  }

  // --- camera ----------------------------------------------------------------

  private focusUnit(unitId: string): void {
    const u = getUnit(this.state, unitId);
    if (!u) return;
    const c = this.tileCenter(u.pos);
    const cam = this.cameras.main;
    cam.pan(c.x, c.y, CAMERA_MS, 'Sine.easeInOut', true);
    cam.zoomTo(SELECT_ZOOM, CAMERA_MS, 'Sine.easeInOut', true);
  }

  private resetCamera(): void {
    const cam = this.cameras.main;
    cam.pan(this.scale.width / 2, this.scale.height / 2, CAMERA_MS, 'Sine.easeInOut', true);
    cam.zoomTo(1, CAMERA_MS, 'Sine.easeInOut', true);
  }

  // --- geometry ----------------------------------------------------------------

  private computeOrigin(tiles: Hex[]): void {
    const pts = tiles.map((t) => hexToPixel(t, HEX_SIZE));
    const minX = Math.min(...pts.map((p) => p.x));
    const maxX = Math.max(...pts.map((p) => p.x));
    const minY = Math.min(...pts.map((p) => p.y));
    const maxY = Math.max(...pts.map((p) => p.y));
    const { width, height } = this.scale;
    this.origin = { x: width / 2 - (minX + maxX) / 2, y: height / 2 + 20 - (minY + maxY) / 2 };
  }

  private tileCenter(h: Hex): { x: number; y: number } {
    const p = hexToPixel(h, HEX_SIZE);
    return { x: p.x + this.origin.x, y: p.y + this.origin.y };
  }

  private hexAt(x: number, y: number): Hex | null {
    const h = pixelToHex(x - this.origin.x, y - this.origin.y, HEX_SIZE);
    return this.state.tiles.has(hexKey(h)) ? h : null;
  }

  private hexPoints(h: Hex, inset = 0): Phaser.Math.Vector2[] {
    const c = this.tileCenter(h);
    return hexCorners(HEX_SIZE - inset).map((p) => new Phaser.Math.Vector2(c.x + p.x, c.y + p.y));
  }

  // --- drawing -----------------------------------------------------------------

  private drawTiles(g: Phaser.GameObjects.Graphics): void {
    for (const key of this.state.tiles) {
      const [q, r] = key.split(',').map(Number);
      const h = hex(q, r);
      g.fillStyle((q + r) % 2 === 0 ? COLORS.tile : COLORS.tileAlt, 1);
      g.fillPoints(this.hexPoints(h, 1), true);
      g.lineStyle(2, COLORS.tileEdge, 0.9);
      g.strokePoints(this.hexPoints(h, 1), true, true);
      // Rivet in each tile for a riveted metal plate look.
      const c = this.tileCenter(h);
      g.fillStyle(COLORS.dark, 0.35);
      g.fillCircle(c.x, c.y - HEX_SIZE * 0.62, 2);
    }
  }

  /** Hover, selection, action range and chosen target. */
  private drawOverlay(): void {
    const g = this.overlay;
    g.clear();
    this.overlayTop.clear();
    this.previewLabel.setVisible(false);
    const c = this.cmd;

    if (this.hovered && c.mode !== 'selected' && !this.animating) {
      g.fillStyle(COLORS.hover, 0.5);
      g.fillPoints(this.hexPoints(this.hovered, 2), true);
    }

    this.drawPendingOrders(g);

    if (c.mode === 'targeting') {
      const tone = ACTION_TONE[c.action];
      const targets = actionTargets(this.state, c.unitId, c.action);
      const isTarget = (h: Hex) => targets.some((t) => hexEquals(t, h));
      for (const t of actionArea(this.state, c.unitId, c.action)) {
        if (isTarget(t)) continue;
        g.fillStyle(tone.fill, 0.3);
        g.fillPoints(this.hexPoints(t, 3), true);
      }
      for (const t of targets) {
        g.fillStyle(tone.fill, 0.55);
        g.fillPoints(this.hexPoints(t, 3), true);
        g.lineStyle(2, tone.edge, 1);
        g.strokePoints(this.hexPoints(t, 3), true, true);
      }
      // Preview what the hovered target would hit.
      if (this.hovered && isTarget(this.hovered)) {
        for (const t of effectTiles(this.state, c.unitId, c.action, this.hovered)) {
          g.fillStyle(COLORS.targetFill, 0.75);
          g.fillPoints(this.hexPoints(t, 3), true);
          g.lineStyle(3, COLORS.selectEdge, 1);
          g.strokePoints(this.hexPoints(t, 3), true, true);
        }
        // A leap onto a taken tile: show where it would come down if that unit is still there.
        const u = getUnit(this.state, c.unitId);
        const fallback = c.action === 'leap' && u ? this.leapFallback(u, this.hovered) : null;
        if (fallback) {
          this.dashedHex(g, fallback, tone.edge);
          this.previewLabel.setPosition(this.tileCenter(fallback).x, this.tileCenter(fallback).y + HEX_SIZE * 0.55).setVisible(true);
        }
      }
    }

    if (c.mode !== 'idle') {
      const u = getUnit(this.state, c.unitId);
      if (u) {
        g.lineStyle(3, COLORS.selectEdge, 1);
        g.strokePoints(this.hexPoints(u.pos, 2), true, true);
      }
    }
  }

  /** Orders already given this phase, and delayed actions on their way (both teams: the enemy's are a warning). */
  private drawPendingOrders(g: Phaser.GameObjects.Graphics): void {
    // While a phase plays out the units move away from what is drawn; skip until it settles.
    if (this.animating) return;
    for (const u of this.state.units) if (u.charge) this.drawOrder(g, u.charge.action, true);
    for (const o of livingOrders(this.state, this.pending)) this.drawOrder(g, o, false);
  }

  /** One order on the field. `waiting`: a delayed action already under way, drawn dashed and fainter. */
  private drawOrder(g: Phaser.GameObjects.Graphics, o: Action, waiting: boolean): void {
    const u = getUnit(this.state, o.unitId);
    if (!u) return;
    const from = this.tileCenter(u.pos);
    const tone = ACTION_TONE[o.type];
    const alpha = waiting ? 0.75 : 1;
    const line = (to: Hex) => {
      const p = this.tileCenter(to);
      if (waiting) this.dashedLine(g, from, p, tone.edge);
      else {
        g.lineStyle(3, tone.edge, 0.9);
        g.lineBetween(from.x, from.y, p.x, p.y);
        g.fillStyle(tone.edge, 1);
        g.fillCircle(p.x, p.y, 5);
      }
    };
    switch (o.type) {
      case 'move': {
        const occupied = unitAt(this.state, o.to);
        // Into an occupied tile: dashed, since it only works if that unit moves away.
        if (occupied) this.dashedLine(g, from, this.tileCenter(o.to), tone.edge);
        else line(o.to);
        g.lineStyle(2, tone.edge, 0.9);
        g.strokePoints(this.hexPoints(o.to, 6), true, true);
        this.edgeArrow(this.overlayTop, from, this.tileCenter(o.to), tone.edge);
        break;
      }
      case 'leap': {
        this.leapArc(this.overlayTop, from, this.tileCenter(o.to), tone.edge, alpha);
        g.lineStyle(3, tone.edge, alpha);
        g.strokePoints(this.hexPoints(o.to, 5), true, true);
        // Where it comes down if the target tile is still taken when it lands.
        const fallback = this.leapFallback(u, o.to);
        if (fallback) this.dashedHex(g, fallback, tone.edge);
        break;
      }
      case 'attack':
      case 'heal': {
        const t = getUnit(this.state, o.targetId);
        if (t) line(t.pos);
        break;
      }
      case 'cleave':
      case 'mark':
        for (const t of o.type === 'cleave' ? cleaveTiles(this.state, u.pos, o.toward) : markTiles(this.state, o.center)) {
          g.fillStyle(tone.fill, waiting ? 0.25 : 0.4);
          g.fillPoints(this.hexPoints(t, 4), true);
          g.lineStyle(2, tone.edge, 0.8 * alpha);
          g.strokePoints(this.hexPoints(t, 4), true, true);
        }
        break;
    }
    if (waiting) return; // the unit carries a 대기 badge instead
    // A small badge on the unit's tile: this unit has its order.
    g.fillStyle(tone.edge, 1);
    g.fillCircle(from.x + 20, from.y + 14, 6);
    g.lineStyle(2, COLORS.dark, 1);
    g.strokeCircle(from.x + 20, from.y + 14, 6);
  }

  /** If a leap target is taken right now, the tile the leaper would come down on instead. */
  private leapFallback(u: Unit, to: Hex): Hex | null {
    if (!unitAt(this.state, to)) return null;
    const taken = new Set(this.state.units.filter((x) => x.id !== u.id).map((x) => hexKey(x.pos)));
    return leapLanding(this.state, u.pos, to, taken);
  }

  /** A jump arc from `a` to `b`, bulging upward, with an arrowhead at the end. */
  private leapArc(g: Phaser.GameObjects.Graphics, a: { x: number; y: number }, b: { x: number; y: number }, color: number, alpha = 1): void {
    const lift = 26 + Math.hypot(b.x - a.x, b.y - a.y) * 0.25;
    const pts: Phaser.Math.Vector2[] = [];
    for (let i = 0; i <= 20; i++) {
      const t = i / 20;
      pts.push(new Phaser.Math.Vector2(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - Math.sin(Math.PI * t) * lift));
    }
    g.lineStyle(6, COLORS.dark, 0.6 * alpha);
    g.strokePoints(pts, false, false);
    g.lineStyle(3, color, alpha);
    g.strokePoints(pts, false, false);
    const end = pts[pts.length - 1];
    const prev = pts[pts.length - 3];
    const len = Math.hypot(end.x - prev.x, end.y - prev.y) || 1;
    const ux = (end.x - prev.x) / len;
    const uy = (end.y - prev.y) / len;
    const tip = { x: end.x, y: end.y };
    const l = { x: end.x - ux * 14 - uy * 7, y: end.y - uy * 14 + ux * 7 };
    const r = { x: end.x - ux * 14 + uy * 7, y: end.y - uy * 14 - ux * 7 };
    g.fillStyle(color, alpha);
    g.fillTriangle(tip.x, tip.y, l.x, l.y, r.x, r.y);
  }

  /** A dashed hex outline: "it may end up here". */
  private dashedHex(g: Phaser.GameObjects.Graphics, h: Hex, color: number): void {
    const pts = this.hexPoints(h, 6);
    g.lineStyle(2, color, 0.9);
    for (let i = 0; i < 6; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % 6];
      for (let j = 0; j < 4; j += 2) {
        const t0 = j / 4;
        const t1 = (j + 1) / 4;
        g.lineBetween(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0, a.x + (b.x - a.x) * t1, a.y + (b.y - a.y) * t1);
      }
    }
  }

  /** A chevron on the shared edge of two tiles, pointing from `a` to `b` (stays visible between unit icons). */
  private edgeArrow(g: Phaser.GameObjects.Graphics, a: { x: number; y: number }, b: { x: number; y: number }, color: number): void {
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    const mx = (a.x + b.x) / 2 + ux * 4;
    const my = (a.y + b.y) / 2 + uy * 4;
    // A slim arrowhead (long, narrow) so its direction reads at a glance.
    const tip = { x: mx + ux * 11, y: my + uy * 11 };
    const l = { x: mx - ux * 9 - uy * 7, y: my - uy * 9 + ux * 7 };
    const r = { x: mx - ux * 9 + uy * 7, y: my - uy * 9 - ux * 7 };
    g.fillStyle(color, 1);
    g.fillTriangle(tip.x, tip.y, l.x, l.y, r.x, r.y);
    g.lineStyle(2, COLORS.dark, 1);
    g.strokeTriangle(tip.x, tip.y, l.x, l.y, r.x, r.y);
  }

  private dashedLine(g: Phaser.GameObjects.Graphics, a: { x: number; y: number }, b: { x: number; y: number }, color: number): void {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.floor(len / 10));
    g.lineStyle(3, color, 0.9);
    for (let i = 0; i < steps; i += 2) {
      const t0 = i / steps;
      const t1 = Math.min(1, (i + 1) / steps);
      g.lineBetween(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0, a.x + (b.x - a.x) * t1, a.y + (b.y - a.y) * t1);
    }
    g.strokeCircle(b.x, b.y, 6);
  }

  private createUnitSprite(u: Unit): Phaser.GameObjects.Container {
    const c = this.tileCenter(u.pos);
    // No name label on the field: with several units side by side they overlap. The icon shows the kind.
    const hp = this.add.graphics().setName('hp');
    const vuln = this.add
      .text(24, -40, '', { fontFamily: FONT, fontSize: '12px', color: '#f1e2ff', backgroundColor: '#5b2a8a', padding: { x: 3, y: 1 } })
      .setOrigin(0.5)
      .setName('vuln')
      .setVisible(false);
    const charge = this.add
      .text(-24, -40, '대기', { fontFamily: FONT, fontSize: '12px', color: '#1b140e', backgroundColor: '#ffcf7a', padding: { x: 3, y: 1 } })
      .setOrigin(0.5)
      .setName('charge')
      .setVisible(false);
    const sprite = this.add.container(c.x, c.y, [drawUnitIcon(this.add.graphics(), u.team, u.kind), hp, vuln, charge]).setDepth(10);
    sprite.setData('team', u.team).setData('maxHp', u.maxHp);
    this.drawHpBar(hp, u.team, u.hp, u.maxHp);
    this.unitSprites.set(u.id, sprite);
    this.setUnitBadges(u, phaseIndex(this.state));
    return sprite;
  }

  /** Purple mark badge ("x2 N" phases left, or "x2 예정" before it starts) and the 대기 badge. */
  private setUnitBadges(u: Unit, now: number): void {
    const t = this.unitSprites.get(u.id)?.getByName('vuln') as Phaser.GameObjects.Text | undefined;
    if (isMarked(u, now)) t?.setText(`x2 ${markPhasesLeft(u, now)}`).setVisible(true);
    else t?.setText('x2 예정').setVisible(!!u.mark);
    this.setChargeBadge(u.id, !!u.charge);
  }

  private setChargeBadge(unitId: string, on: boolean): void {
    (this.unitSprites.get(unitId)?.getByName('charge') as Phaser.GameObjects.Text | undefined)?.setVisible(on);
  }

  private setHpBar(unitId: string, hp: number): void {
    const sprite = this.unitSprites.get(unitId);
    if (!sprite) return;
    const g = sprite.getByName('hp') as Phaser.GameObjects.Graphics;
    this.drawHpBar(g, sprite.getData('team'), hp, sprite.getData('maxHp'));
  }

  private drawHpBar(g: Phaser.GameObjects.Graphics, team: Unit['team'], hp: number, maxHp: number): void {
    g.clear();
    const y = -36;
    g.fillStyle(COLORS.hpBack, 0.9);
    g.fillRect(-HP_BAR_W / 2 - 1, y - 1, HP_BAR_W + 2, 7);
    g.fillStyle(team === 'player' ? COLORS.hpPlayer : COLORS.hpEnemy, 1);
    g.fillRect(-HP_BAR_W / 2, y, (HP_BAR_W * Math.max(0, hp)) / maxHp, 5);
  }

  // --- debug -------------------------------------------------------------------

  private exposeDebug(): void {
    const cam = this.cameras.main;
    const debug: BattleDebug = {
      state: () => this.state,
      command: () => this.cmd,
      outcome: () => this.result,
      orders: () => livingOrders(this.state, this.pending),
      zoom: () => cam.zoom,
      settled: () => !this.animating && !!this.ui?.isSettled() && !cam.panEffect.isRunning && !cam.zoomEffect.isRunning,
      tileCenter: (q, r) => {
        const w = this.tileCenter(hex(q, r));
        const v = cam.worldView;
        return { x: cam.x + (w.x - v.x) * cam.zoom, y: cam.y + (w.y - v.y) * cam.zoom };
      },
      button: (name) => this.ui?.buttonInfo(name) ?? null,
      lastEvents: () => this.turnEvents,
    };
    (window as unknown as { __BATTLE__?: BattleDebug }).__BATTLE__ = debug;
  }
}
