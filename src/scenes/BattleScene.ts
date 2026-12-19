import Phaser from 'phaser';
import { type ActionType, type BattleState, type Unit, actionRange, createBattle, endTurn, getUnit } from '../logic/battle';
import { type CommandState, IDLE, chooseAction, clickTile, confirm } from '../logic/command';
import { type Hex, hex, hexCorners, hexEquals, hexKey, hexToPixel, pixelToHex, rectangleField } from '../logic/hex';
import type { BattleUIScene } from './BattleUIScene';
import { COLORS, FONT, drawUnitIcon } from './theme';

const FIELD_COLS = 11;
const FIELD_ROWS = 7;
const HEX_SIZE = 36;
/** Camera zoom while a unit is selected. */
export const SELECT_ZOOM = 1.5;
const CAMERA_MS = 300;

/** What the UI scene needs to draw, and the commands it can send back. */
export interface BattleController {
  battle(): BattleState;
  command(): CommandState;
  attach(ui: BattleUIScene): void;
  chooseAction(action: ActionType): void;
  confirm(): void;
  endTurn(): void;
  cancel(): void;
}

/** Debug/test handle exposed as window.__BATTLE__. */
export interface BattleDebug {
  state(): BattleState;
  command(): CommandState;
  zoom(): number;
  /** True once camera pan/zoom and unit movement have finished. */
  settled(): boolean;
  /** Where tile (q, r) is on screen, in game pixels (accounts for camera zoom). */
  tileCenter(q: number, r: number): { x: number; y: number };
  /** Where a named UI button is on screen, in game pixels. */
  button(name: string): { x: number; y: number; enabled: boolean } | null;
}

/** The battle field: hex tiles and units, plus the camera. HUD and panels live in BattleUIScene. */
export class BattleScene extends Phaser.Scene implements BattleController {
  private state!: BattleState;
  private cmd: CommandState = IDLE;
  private hovered: Hex | null = null;
  private origin = { x: 0, y: 0 };
  private overlay!: Phaser.GameObjects.Graphics;
  private unitSprites = new Map<string, Phaser.GameObjects.Container>();
  private ui?: BattleUIScene;
  private animating = false;

  constructor() {
    super('Battle');
  }

  create(): void {
    const tiles = rectangleField(FIELD_COLS, FIELD_ROWS);
    this.state = createBattle(tiles, [
      { id: 'hero', name: '기관사', team: 'player', actions: ['move'], pos: hex(3, 3) },
    ]);
    this.cmd = IDLE;

    this.computeOrigin(tiles);
    this.drawTiles(this.add.graphics());
    this.overlay = this.add.graphics();
    for (const u of this.state.units) this.unitSprites.set(u.id, this.createUnitSprite(u));

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const h = this.hexAt(p.worldX, p.worldY);
      if ((h && this.hovered && hexEquals(h, this.hovered)) || h === this.hovered) return;
      this.hovered = h;
      this.drawOverlay();
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.animating) return;
      this.setCommand(clickTile(this.state, this.cmd, this.hexAt(p.worldX, p.worldY)));
    });
    this.input.keyboard?.on('keydown-SPACE', () => this.endTurn());
    this.input.keyboard?.on('keydown-ESC', () => this.cancel());
    this.input.keyboard?.on('keydown-ENTER', () => this.confirm());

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

  confirm(): void {
    if (this.animating || this.cmd.phase !== 'targeting' || !this.cmd.target) return;
    const unitId = this.cmd.unitId;
    const result = confirm(this.state, this.cmd);
    this.state = result.battle;
    this.setCommand(result.command);
    this.animateUnit(unitId);
  }

  endTurn(): void {
    if (this.animating) return;
    this.state = endTurn(this.state);
    this.setCommand(IDLE);
  }

  cancel(): void {
    this.setCommand(IDLE);
  }

  // --- state changes ---------------------------------------------------------

  private setCommand(next: CommandState): void {
    const prev = this.cmd;
    this.cmd = next;
    const selectedNow = next.phase === 'selected' ? next.unitId : null;
    const selectedBefore = prev.phase === 'selected' ? prev.unitId : null;
    if (selectedNow && selectedNow !== selectedBefore) this.focusUnit(selectedNow);
    else if (!selectedNow && selectedBefore) this.resetCamera();
    this.render();
  }

  private render(): void {
    for (const u of this.state.units) this.unitSprites.get(u.id)?.setAlpha(u.hasActed ? 0.55 : 1);
    this.drawOverlay();
    this.ui?.render();
  }

  private animateUnit(unitId: string): void {
    const u = getUnit(this.state, unitId);
    const sprite = this.unitSprites.get(unitId);
    if (!u || !sprite) return;
    const to = this.tileCenter(u.pos);
    this.animating = true;
    this.tweens.add({
      targets: sprite,
      x: to.x,
      y: to.y,
      duration: 220,
      ease: 'Sine.easeInOut',
      onComplete: () => {
        this.animating = false;
        this.render();
      },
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
    const c = this.cmd;

    if (this.hovered && c.phase !== 'selected') {
      g.fillStyle(COLORS.hover, 0.5);
      g.fillPoints(this.hexPoints(this.hovered, 2), true);
    }

    if (c.phase === 'targeting') {
      for (const t of actionRange(this.state, c.unitId, c.action)) {
        const isTarget = c.target && hexEquals(t, c.target);
        const isHover = this.hovered && hexEquals(t, this.hovered);
        g.fillStyle(isTarget ? COLORS.targetFill : COLORS.rangeFill, isTarget ? 0.85 : isHover ? 0.8 : 0.55);
        g.fillPoints(this.hexPoints(t, 3), true);
        g.lineStyle(isTarget ? 3 : 2, isTarget ? COLORS.selectEdge : COLORS.rangeEdge, 1);
        g.strokePoints(this.hexPoints(t, 3), true, true);
      }
    }

    if (c.phase !== 'idle') {
      const u = getUnit(this.state, c.unitId);
      if (u) {
        g.lineStyle(3, COLORS.selectEdge, 1);
        g.strokePoints(this.hexPoints(u.pos, 2), true, true);
      }
    }
  }

  private createUnitSprite(u: Unit): Phaser.GameObjects.Container {
    const c = this.tileCenter(u.pos);
    const label = this.add
      .text(0, 30, u.name, { fontFamily: FONT, fontSize: '13px', color: COLORS.text })
      .setOrigin(0.5, 0)
      .setStroke('#1b140e', 3);
    return this.add.container(c.x, c.y, [drawUnitIcon(this.add.graphics()), label]).setDepth(10);
  }

  // --- debug -------------------------------------------------------------------

  private exposeDebug(): void {
    const cam = this.cameras.main;
    const debug: BattleDebug = {
      state: () => this.state,
      command: () => this.cmd,
      zoom: () => cam.zoom,
      settled: () => !this.animating && !!this.ui?.isSettled() && !cam.panEffect.isRunning && !cam.zoomEffect.isRunning,
      tileCenter: (q, r) => {
        const w = this.tileCenter(hex(q, r));
        const v = cam.worldView;
        return { x: cam.x + (w.x - v.x) * cam.zoom, y: cam.y + (w.y - v.y) * cam.zoom };
      },
      button: (name) => this.ui?.buttonInfo(name) ?? null,
    };
    (window as unknown as { __BATTLE__?: BattleDebug }).__BATTLE__ = debug;
  }
}
