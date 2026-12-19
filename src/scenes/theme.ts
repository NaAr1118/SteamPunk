import Phaser from 'phaser';

export const COLORS = {
  tile: 0x4a3a2a,
  tileAlt: 0x54412e,
  tileEdge: 0x8c6a3a,
  hover: 0x6b5236,
  rangeFill: 0x3f7f8c,
  rangeEdge: 0x8fe3ef,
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

/** Draws the placeholder unit icon (brass cog, top hat, goggles) centered at 0,0. */
export function drawUnitIcon(g: Phaser.GameObjects.Graphics): Phaser.GameObjects.Graphics {
  g.fillStyle(COLORS.brass, 1);
  const teeth = 10;
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    g.fillCircle(Math.cos(a) * 21, Math.sin(a) * 21, 4.5);
  }
  g.fillCircle(0, 0, 21);
  g.fillStyle(COLORS.copper, 1);
  g.fillCircle(0, 0, 16);
  g.fillStyle(COLORS.dark, 1);
  g.fillRect(-9, -13, 18, 12);
  g.fillRect(-13, -3, 26, 4);
  g.fillStyle(COLORS.brass, 1);
  g.fillRect(-9, -5, 18, 2);
  g.fillStyle(0x9fd8e0, 1);
  g.fillCircle(-5, 7, 3.5);
  g.fillCircle(5, 7, 3.5);
  return g;
}
