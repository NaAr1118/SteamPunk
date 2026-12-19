import Phaser from 'phaser';
import { drivenGearSpeed } from '../logic/gear';

const BRASS = 0xb5873a;
const COPPER = 0x8c4a2f;

/** Placeholder scene: two meshed gears turning, to prove build + render work. */
export class BootScene extends Phaser.Scene {
  private big!: Phaser.GameObjects.Graphics;
  private small!: Phaser.GameObjects.Graphics;
  private readonly bigSpeed = 0.6; // radians per second

  constructor() {
    super('Boot');
  }

  create(): void {
    const { width, height } = this.scale;
    this.big = this.drawGear(width / 2 - 70, height / 2, 100, 16, BRASS);
    this.small = this.drawGear(width / 2 + 105, height / 2, 60, 10, COPPER);
    this.add
      .text(width / 2, 60, 'STEAMPUNK', { fontFamily: 'Georgia, serif', fontSize: '48px', color: '#e8c27a' })
      .setOrigin(0.5);

    // Lets e2e tests know the scene finished setting up.
    this.game.events.emit('scene-ready', this.scene.key);
    (window as unknown as { __GAME_READY__?: boolean }).__GAME_READY__ = true;
  }

  update(_time: number, deltaMs: number): void {
    const dt = deltaMs / 1000;
    this.big.rotation += this.bigSpeed * dt;
    this.small.rotation += drivenGearSpeed(this.bigSpeed, 16, 10) * dt;
  }

  private drawGear(x: number, y: number, radius: number, teeth: number, color: number) {
    const g = this.add.graphics({ x, y });
    g.fillStyle(color, 1);
    g.fillCircle(0, 0, radius * 0.85);
    const toothW = (Math.PI * 2 * radius) / teeth / 2;
    for (let i = 0; i < teeth; i++) {
      const a = (i / teeth) * Math.PI * 2;
      const pts = [
        new Phaser.Math.Vector2(-toothW / 2, -radius * 0.8),
        new Phaser.Math.Vector2(toothW / 2, -radius * 0.8),
        new Phaser.Math.Vector2(toothW / 3, -radius * 1.05),
        new Phaser.Math.Vector2(-toothW / 3, -radius * 1.05),
      ].map((p) => p.rotate(a));
      g.fillPoints(pts, true);
    }
    g.fillStyle(0x1b140e, 1);
    g.fillCircle(0, 0, radius * 0.2);
    return g;
  }
}
