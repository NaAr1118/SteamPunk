import Phaser from 'phaser';
import type { UnitKind } from '../logic/battle';

export const COLORS = {
  tile: 0x4a3a2a,
  tileAlt: 0x54412e,
  tileEdge: 0x8c6a3a,
  hover: 0x6b5236,
  rangeFill: 0x3f7f8c,
  rangeEdge: 0x8fe3ef,
  attackArea: 0x8c3a2f,
  attackEdge: 0xff8a6a,
  hpBack: 0x1b140e,
  mark: 0xa45cff,
  heal: 0x7fe07a,
  cleave: 0xff9a3c,
  leap: 0xf5f0e0,
  hpPlayer: 0x7fc46a,
  hpEnemy: 0xe0533a,
  targetFill: 0xc9973f,
  selectEdge: 0xf2d27a,
  brass: 0xb5873a,
  copper: 0x8c4a2f,
  dark: 0x1b140e,
  panel: 0x2e231a,
  disabled: 0x4d4238,
  text: '#e8c27a',
  dimText: '#a08a64',
  lightText: '#f5e6c4',
};

export const FONT = 'Georgia, serif';

/**
 * Draws the placeholder unit icon centered at 0,0: a cog body in team colors
 * (brass for the player, iron for the enemy) with an emblem for the kind of character.
 */
export function drawUnitIcon(g: Phaser.GameObjects.Graphics, team: 'player' | 'enemy', kind: UnitKind): Phaser.GameObjects.Graphics {
  const player = team === 'player';
  const rim = player ? COLORS.brass : 0x6b7077;
  const body = player ? COLORS.copper : 0x3a3d42;
  g.fillStyle(rim, 1);
  const teeth = player ? 10 : 8;
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    if (player) g.fillCircle(Math.cos(a) * 21, Math.sin(a) * 21, 4.5);
    else g.fillRect(Math.cos(a + Math.PI / 8) * 21 - 4, Math.sin(a + Math.PI / 8) * 21 - 4, 8, 8);
  }
  g.fillCircle(0, 0, 21);
  g.fillStyle(body, 1);
  g.fillCircle(0, 0, 16);

  const ink = player ? 0xf5e6c4 : 0xff7a5c;
  switch (kind) {
    case 'gunner': // crosshair
      g.lineStyle(2.5, ink, 1);
      g.strokeCircle(0, 0, 9);
      g.lineBetween(-13, 0, -5, 0);
      g.lineBetween(5, 0, 13, 0);
      g.lineBetween(0, -13, 0, -5);
      g.lineBetween(0, 5, 0, 13);
      g.fillStyle(ink, 1);
      g.fillCircle(0, 0, 2);
      break;
    case 'brawler': // gauntlet
      g.fillStyle(ink, 1);
      g.fillRoundedRect(-9, -8, 18, 15, 4);
      g.fillRect(-7, 6, 14, 5);
      g.lineStyle(2, body, 1);
      for (const x of [-3, 3]) g.lineBetween(x, -8, x, -1);
      break;
    case 'medic': // cross
      g.fillStyle(player ? 0x9be08a : ink, 1);
      g.fillRect(-3.5, -10, 7, 20);
      g.fillRect(-10, -3.5, 20, 7);
      break;
    case 'marker': // eye
      g.fillStyle(ink, 1);
      g.fillEllipse(0, 0, 24, 13);
      g.fillStyle(COLORS.mark, 1);
      g.fillCircle(0, 0, 5);
      g.fillStyle(body, 1);
      g.fillCircle(0, 0, 2);
      break;
  }
  return g;
}
