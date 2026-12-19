import Phaser from 'phaser';
import { teamOrders } from '../logic/ai';
import { type ActionType, type BattleState, type Outcome, type Unit, actionArea, actionTargets, createBattle, getUnit } from '../logic/battle';
import { type CommandState, IDLE, chooseAction, clickTile, orderFor } from '../logic/command';
import { type Hex, hex, hexCorners, hexEquals, hexKey, hexToPixel, pixelToHex, rectangleField } from '../logic/hex';
import { type TurnEvent, resolveTurn } from '../logic/turn';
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
const HP_BAR_W = 40;

/** What the UI scene needs to draw, and the commands it can send back. */
export interface BattleController {
  battle(): BattleState;
  command(): CommandState;
  outcome(): Outcome;
  /** True while a turn is playing out. */
  busy(): boolean;
  attach(ui: BattleUIScene): void;
  chooseAction(action: ActionType): void;
  /** 전투 시작: the player's order and the enemies' orders all run at once, then the next turn starts. */
  startCombat(): void;
  cancel(): void;
  restart(): void;
}

/** Debug/test handle exposed as window.__BATTLE__. */
export interface BattleDebug {
  state(): BattleState;
  command(): CommandState;
  outcome(): Outcome;
  zoom(): number;
  /** True once camera pan/zoom, panels and turn animations have finished. */
  settled(): boolean;
  /** Where tile (q, r) is on screen, in game pixels (accounts for camera zoom). */
  tileCenter(q: number, r: number): { x: number; y: number };
  /** Where a named UI button is on screen, in game pixels. */
  button(name: string): { x: number; y: number; enabled: boolean } | null;
  /** Events of the last resolved turn. */
  lastEvents(): readonly TurnEvent[];
}

/** The battle field: hex tiles and units, plus the camera. HUD and panels live in BattleUIScene. */
export class BattleScene extends Phaser.Scene implements BattleController {
  private state!: BattleState;
  private cmd: CommandState = IDLE;
  private result: Outcome = 'ongoing';
  private turnEvents: readonly TurnEvent[] = [];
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
      { id: 'hero', name: '기관사', team: 'player', actions: ['move', 'attack'], pos: hex(3, 3) },
      { id: 'automaton', name: '자동인형', team: 'enemy', actions: ['move', 'attack'], pos: hex(7, 3) },
    ]);
    this.cmd = IDLE;
    this.result = 'ongoing';
    this.turnEvents = [];
    this.animating = false;
    this.hovered = null;
    this.unitSprites.clear();
    this.cameras.main.setZoom(1).centerOn(this.scale.width / 2, this.scale.height / 2);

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
      if (this.animating || this.result !== 'ongoing') return;
      this.setCommand(clickTile(this.state, this.cmd, this.hexAt(p.worldX, p.worldY)));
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

  busy(): boolean {
    return this.animating;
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
    if (this.animating || this.result !== 'ongoing') return;
    const order = orderFor(this.state, this.cmd);
    if (!order) return;
    const turn = resolveTurn(this.state, [order, ...teamOrders(this.state, 'enemy')]);
    this.turnEvents = turn.events;
    this.animating = true;
    this.setCommand(IDLE);
    void this.playTurn(turn.events).then(() => {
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
    const selectedNow = next.phase === 'selected' ? next.unitId : null;
    const selectedBefore = prev.phase === 'selected' ? prev.unitId : null;
    if (selectedNow && selectedNow !== selectedBefore) this.focusUnit(selectedNow);
    else if (!selectedNow && selectedBefore) this.resetCamera();
    this.render();
  }

  private render(): void {
    this.drawOverlay();
    this.ui?.render();
  }

  // --- turn playback -------------------------------------------------------------

  /** Plays a resolved turn: all moves together, then all attacks together, then defeats. */
  private async playTurn(events: readonly TurnEvent[]): Promise<void> {
    const of = <T extends TurnEvent['type']>(t: T) => events.filter((e): e is Extract<TurnEvent, { type: T }> => e.type === t);

    await Promise.all([
      ...of('move').map((e) => this.tweenP(this.unitSprites.get(e.unitId), { ...this.tileCenter(e.to), duration: MOVE_MS })),
      // Both units start toward the contested tile, bump, and go back.
      ...of('blocked').map((e) => {
        const from = this.tileCenter(e.from);
        const to = this.tileCenter(e.to);
        return this.tweenP(this.unitSprites.get(e.unitId), {
          x: from.x + (to.x - from.x) * 0.35,
          y: from.y + (to.y - from.y) * 0.35,
          duration: MOVE_MS / 2,
          yoyo: true,
        });
      }),
    ]);

    await Promise.all(of('attack').map((e) => this.playAttack(e)));

    await Promise.all(
      of('defeated').map(async (e) => {
        const sprite = this.unitSprites.get(e.unitId);
        await this.tweenP(sprite, { alpha: 0, scale: 0.6, duration: 350 });
        sprite?.destroy();
        this.unitSprites.delete(e.unitId);
      }),
    );
  }

  private async playAttack(e: Extract<TurnEvent, { type: 'attack' }>): Promise<void> {
    const from = this.unitSprites.get(e.unitId);
    const to = this.unitSprites.get(e.targetId);
    if (!from || !to) return;
    // A glowing brass bolt flies to the target (or past it on a miss).
    const bolt = this.add.circle(from.x, from.y, 6, 0xffd27a).setStrokeStyle(2, 0xfff3c4).setDepth(20);
    const endX = e.hit ? to.x : to.x + (to.x - from.x) * 0.3 + 18;
    const endY = e.hit ? to.y : to.y + (to.y - from.y) * 0.3 - 18;
    await this.tweenP(bolt, { x: endX, y: endY, duration: SHOT_MS, ease: 'Quad.easeIn' });
    bolt.destroy();

    const label = e.hit ? `-${e.damage}` : '빗나감';
    const popup = this.add
      .text(to.x, to.y - 54, label, { fontFamily: FONT, fontSize: e.hit ? '24px' : '16px', color: e.hit ? '#ff7a5c' : '#d8cbb0' })
      .setOrigin(0.5)
      .setStroke('#1b140e', 4)
      .setDepth(30);
    if (e.hit) this.setHpBar(e.targetId, e.hpAfter);
    await Promise.all([
      this.tweenP(popup, { y: popup.y - 26, alpha: 0, duration: 650, ease: 'Sine.easeOut' }),
      e.hit ? this.tweenP(to, { alpha: 0.3, duration: 90, yoyo: true, repeat: 1 }) : Promise.resolve(),
    ]);
    popup.destroy();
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
    const c = this.cmd;

    if (this.hovered && c.phase !== 'selected' && !this.animating) {
      g.fillStyle(COLORS.hover, 0.5);
      g.fillPoints(this.hexPoints(this.hovered, 2), true);
    }

    if (c.phase === 'targeting') {
      const attack = c.action === 'attack';
      const targets = actionTargets(this.state, c.unitId, c.action);
      const isTarget = (h: Hex) => targets.some((t) => hexEquals(t, h));
      for (const t of actionArea(this.state, c.unitId, c.action)) {
        if (isTarget(t)) continue;
        g.fillStyle(attack ? COLORS.attackArea : COLORS.rangeFill, attack ? 0.3 : 0.55);
        g.fillPoints(this.hexPoints(t, 3), true);
      }
      for (const t of targets) {
        const chosen = c.target && hexEquals(t, c.target);
        const hover = this.hovered && hexEquals(t, this.hovered);
        g.fillStyle(chosen ? COLORS.targetFill : attack ? COLORS.attackArea : COLORS.rangeFill, chosen || hover ? 0.85 : 0.6);
        g.fillPoints(this.hexPoints(t, 3), true);
        g.lineStyle(chosen ? 3 : 2, chosen ? COLORS.selectEdge : attack ? COLORS.attackEdge : COLORS.rangeEdge, 1);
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
      .text(0, 28, u.name, { fontFamily: FONT, fontSize: '13px', color: u.team === 'player' ? COLORS.text : '#ff9a80' })
      .setOrigin(0.5, 0)
      .setStroke('#1b140e', 3);
    const hp = this.add.graphics().setName('hp');
    const sprite = this.add.container(c.x, c.y, [drawUnitIcon(this.add.graphics(), u.team), hp, label]).setDepth(10);
    sprite.setData('team', u.team).setData('maxHp', u.maxHp);
    this.drawHpBar(hp, u.team, u.hp, u.maxHp);
    return sprite;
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
