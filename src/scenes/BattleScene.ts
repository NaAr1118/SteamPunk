import Phaser from 'phaser';
import { type BattleState, type Unit, createBattle, endTurn, getUnit, moveTargets, performAction, unitAt } from '../logic/battle';
import { type Hex, hex, hexCorners, hexEquals, hexKey, hexToPixel, pixelToHex, rectangleField } from '../logic/hex';

const FIELD_COLS = 11;
const FIELD_ROWS = 7;
const HEX_SIZE = 36;

const COLORS = {
  tile: 0x4a3a2a,
  tileAlt: 0x54412e,
  tileEdge: 0x8c6a3a,
  hover: 0x6b5236,
  moveFill: 0x3f7f8c,
  moveEdge: 0x8fe3ef,
  selectEdge: 0xf2d27a,
  brass: 0xb5873a,
  copper: 0x8c4a2f,
  dark: 0x1b140e,
  text: '#e8c27a',
  dimText: '#a08a64',
};

/** Debug/test handle exposed as window.__BATTLE__. */
export interface BattleDebug {
  state(): BattleState;
  selectedUnitId(): string | null;
  /** Game-space pixel center of a tile. */
  tileCenter(q: number, r: number): { x: number; y: number };
}

/** The battle field: hex tiles, units and the actions they can take. */
export class BattleScene extends Phaser.Scene {
  private state!: BattleState;
  private selectedId: string | null = null;
  private hovered: Hex | null = null;
  private origin = { x: 0, y: 0 };
  private tileLayer!: Phaser.GameObjects.Graphics;
  private overlay!: Phaser.GameObjects.Graphics;
  private unitSprites = new Map<string, Phaser.GameObjects.Container>();
  private turnText!: Phaser.GameObjects.Text;
  private hintText!: Phaser.GameObjects.Text;
  private animating = false;

  constructor() {
    super('Battle');
  }

  create(): void {
    const tiles = rectangleField(FIELD_COLS, FIELD_ROWS);
    this.state = createBattle(tiles, [{ id: 'hero', name: '기관사', team: 'player', pos: hex(3, 3) }]);

    this.computeOrigin(tiles);
    this.tileLayer = this.add.graphics();
    this.overlay = this.add.graphics();
    this.drawTiles();
    for (const u of this.state.units) this.unitSprites.set(u.id, this.createUnitSprite(u));
    this.createHud();

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      const h = this.hexAt(p.worldX, p.worldY);
      if (h && this.hovered && hexEquals(h, this.hovered)) return;
      this.hovered = h;
      this.refresh();
    });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.onTileClick(p.worldX, p.worldY));
    this.input.keyboard?.on('keydown-SPACE', () => this.onEndTurn());
    this.input.keyboard?.on('keydown-ESC', () => this.select(null));

    this.refresh();

    const debug: BattleDebug = {
      state: () => this.state,
      selectedUnitId: () => this.selectedId,
      tileCenter: (q, r) => this.tileCenter(hex(q, r)),
    };
    (window as unknown as { __BATTLE__?: BattleDebug }).__BATTLE__ = debug;
    this.game.events.emit('scene-ready', this.scene.key);
    (window as unknown as { __GAME_READY__?: boolean }).__GAME_READY__ = true;
  }

  // --- input ---------------------------------------------------------------

  private onTileClick(x: number, y: number): void {
    if (this.animating) return;
    const h = this.hexAt(x, y);
    if (!h) return this.select(null);

    const clickedUnit = unitAt(this.state, h);
    if (clickedUnit?.team === 'player') {
      return this.select(clickedUnit.id === this.selectedId ? null : clickedUnit.id);
    }
    if (this.selectedId && moveTargets(this.state, this.selectedId).some((t) => hexEquals(t, h))) {
      return this.move(this.selectedId, h);
    }
    this.select(null);
  }

  private select(unitId: string | null): void {
    this.selectedId = unitId;
    this.refresh();
  }

  private move(unitId: string, to: Hex): void {
    this.state = performAction(this.state, { type: 'move', unitId, to });
    this.selectedId = null;
    this.animating = true;
    const sprite = this.unitSprites.get(unitId)!;
    const target = this.tileCenter(to);
    this.refresh();
    this.tweens.add({
      targets: sprite,
      x: target.x,
      y: target.y,
      duration: 220,
      ease: 'Sine.easeInOut',
      onComplete: () => {
        this.animating = false;
        this.refresh();
      },
    });
  }

  private onEndTurn(): void {
    if (this.animating) return;
    this.state = endTurn(this.state);
    this.selectedId = null;
    this.refresh();
  }

  // --- geometry ------------------------------------------------------------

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

  // --- drawing -------------------------------------------------------------

  private hexPoints(h: Hex, inset = 0): Phaser.Math.Vector2[] {
    const c = this.tileCenter(h);
    return hexCorners(HEX_SIZE - inset).map((p) => new Phaser.Math.Vector2(c.x + p.x, c.y + p.y));
  }

  private drawTiles(): void {
    const g = this.tileLayer;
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

  /** Redraws everything that depends on state: highlights, unit tint, HUD. */
  private refresh(): void {
    const g = this.overlay;
    g.clear();

    if (this.hovered && !this.animating) {
      g.fillStyle(COLORS.hover, 0.5);
      g.fillPoints(this.hexPoints(this.hovered, 2), true);
    }

    const selected = this.selectedId ? getUnit(this.state, this.selectedId) : undefined;
    if (selected) {
      for (const t of moveTargets(this.state, selected.id)) {
        const isHover = this.hovered && hexEquals(t, this.hovered);
        g.fillStyle(COLORS.moveFill, isHover ? 0.85 : 0.55);
        g.fillPoints(this.hexPoints(t, 3), true);
        g.lineStyle(2, COLORS.moveEdge, 0.9);
        g.strokePoints(this.hexPoints(t, 3), true, true);
      }
      g.lineStyle(3, COLORS.selectEdge, 1);
      g.strokePoints(this.hexPoints(selected.pos, 2), true, true);
    }

    for (const u of this.state.units) {
      this.unitSprites.get(u.id)?.setAlpha(u.hasActed ? 0.55 : 1);
    }

    this.turnText.setText(`턴 ${this.state.turn}`);
    this.hintText.setText(this.hint(selected));
  }

  private hint(selected: Unit | undefined): string {
    if (selected) return `${selected.name}: 이동할 인접 타일을 고르세요`;
    const ready = this.state.units.filter((u) => u.team === 'player' && !u.hasActed);
    if (ready.length === 0) return '모든 캐릭터가 행동했습니다. 턴을 종료하세요';
    return '캐릭터를 클릭해 선택하세요';
  }

  private createUnitSprite(u: Unit): Phaser.GameObjects.Container {
    const c = this.tileCenter(u.pos);
    const g = this.add.graphics();
    // Brass cog ring.
    g.fillStyle(COLORS.brass, 1);
    const teeth = 10;
    for (let i = 0; i < teeth; i++) {
      const a = (i / teeth) * Math.PI * 2;
      g.fillCircle(Math.cos(a) * 21, Math.sin(a) * 21, 4.5);
    }
    g.fillCircle(0, 0, 21);
    g.fillStyle(COLORS.copper, 1);
    g.fillCircle(0, 0, 16);
    // Top hat.
    g.fillStyle(COLORS.dark, 1);
    g.fillRect(-9, -13, 18, 12);
    g.fillRect(-13, -3, 26, 4);
    g.fillStyle(COLORS.brass, 1);
    g.fillRect(-9, -5, 18, 2);
    // Goggles.
    g.fillStyle(0x9fd8e0, 1);
    g.fillCircle(-5, 7, 3.5);
    g.fillCircle(5, 7, 3.5);
    const label = this.add
      .text(0, 30, u.name, { fontFamily: 'Georgia, serif', fontSize: '13px', color: COLORS.text })
      .setOrigin(0.5, 0)
      .setStroke('#1b140e', 3);
    return this.add.container(c.x, c.y, [g, label]).setDepth(10);
  }

  private createHud(): void {
    const { width } = this.scale;
    this.turnText = this.add
      .text(24, 18, '', { fontFamily: 'Georgia, serif', fontSize: '28px', color: COLORS.text })
      .setStroke('#1b140e', 4);
    this.hintText = this.add
      .text(width / 2, 30, '', { fontFamily: 'Georgia, serif', fontSize: '18px', color: COLORS.dimText })
      .setOrigin(0.5);

    const btn = this.add.container(width - 90, 34);
    const bg = this.add.graphics();
    const draw = (hover: boolean) => {
      bg.clear();
      bg.fillStyle(hover ? COLORS.brass : COLORS.copper, 1);
      bg.fillRoundedRect(-70, -20, 140, 40, 8);
      bg.lineStyle(2, COLORS.brass, 1);
      bg.strokeRoundedRect(-70, -20, 140, 40, 8);
    };
    draw(false);
    const txt = this.add
      .text(0, 0, '턴 종료', { fontFamily: 'Georgia, serif', fontSize: '18px', color: '#f5e6c4' })
      .setOrigin(0.5);
    btn.add([bg, txt]);
    btn.setSize(140, 40).setInteractive({ useHandCursor: true });
    btn.on('pointerover', () => draw(true));
    btn.on('pointerout', () => draw(false));
    btn.on('pointerdown', (_p: Phaser.Input.Pointer, _x: number, _y: number, e: Phaser.Types.Input.EventData) => {
      e.stopPropagation();
      this.onEndTurn();
    });
    btn.setName('end-turn');
  }
}
