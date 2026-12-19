import Phaser from 'phaser';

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
 * Draws the placeholder unit icon centered at 0,0.
 * Player: brass cog, top hat, blue goggles. Enemy: iron cog automaton with red eyes and an antenna.
 */
export function drawUnitIcon(g: Phaser.GameObjects.Graphics, team: 'player' | 'enemy' = 'player'): Phaser.GameObjects.Graphics {
  if (team === 'enemy') return drawEnemyIcon(g);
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

function drawEnemyIcon(g: Phaser.GameObjects.Graphics): Phaser.GameObjects.Graphics {
  const iron = 0x6b7077;
  g.fillStyle(iron, 1);
  const teeth = 8;
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2 + Math.PI / 8;
    g.fillRect(Math.cos(a) * 21 - 4, Math.sin(a) * 21 - 4, 8, 8);
  }
  g.fillCircle(0, 0, 21);
  g.fillStyle(0x3a3d42, 1);
  g.fillRoundedRect(-14, -12, 28, 26, 5);
  // Antenna.
  g.lineStyle(2, iron, 1);
  g.lineBetween(0, -12, 0, -22);
  g.fillStyle(0xe0533a, 1);
  g.fillCircle(0, -23, 3);
  // Red eyes and a grille mouth.
  g.fillCircle(-6, -3, 3.5);
  g.fillCircle(6, -3, 3.5);
  g.fillStyle(iron, 1);
  for (let i = -1; i <= 1; i++) g.fillRect(i * 6 - 2, 5, 4, 5);
  return g;
}
