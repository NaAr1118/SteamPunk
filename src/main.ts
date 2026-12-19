import Phaser from 'phaser';
import { BattleScene } from './scenes/BattleScene';
import { VERSION_LABEL, VersionOverlay } from './scenes/VersionOverlay';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: 960,
  height: 540,
  backgroundColor: '#2a1f16',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [BattleScene, VersionOverlay],
});

// Exposed for e2e tests and debugging from the browser console.
(window as unknown as { __GAME__?: Phaser.Game }).__GAME__ = game;
(window as unknown as { __VERSION__?: string }).__VERSION__ = VERSION_LABEL;
console.info(`SteamPunk ${VERSION_LABEL}`);
