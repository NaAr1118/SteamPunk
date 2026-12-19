import Phaser from 'phaser';
import { formatVersionLabel } from '../logic/version';

export const VERSION_LABEL = formatVersionLabel({
  version: __APP_VERSION__,
  commit: __GIT_COMMIT__,
  buildTime: __BUILD_TIME__,
});

/**
 * Always-on overlay that shows the build version in the bottom-left corner,
 * so testers can tell which build they are playing. Runs above every other scene.
 */
export class VersionOverlay extends Phaser.Scene {
  constructor() {
    super({ key: 'VersionOverlay', active: true });
  }

  create(): void {
    this.add
      .text(10, this.scale.height - 8, VERSION_LABEL, {
        fontFamily: 'Consolas, Menlo, monospace',
        fontSize: '12px',
        color: '#f5e6c4',
      })
      .setOrigin(0, 1)
      .setAlpha(0.45)
      .setName('version-label');
    this.scene.bringToTop();
  }
}
