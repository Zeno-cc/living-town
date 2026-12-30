import Phaser from 'phaser';

class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create() {
    this.add
      .text(this.scale.width / 2, this.scale.height / 2, '活世界 · Living Town', {
        fontFamily: 'monospace',
        fontSize: '32px',
        color: '#f4f1de',
      })
      .setOrigin(0.5);
  }
}

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: 960,
  height: 540,
  pixelArt: true,
  backgroundColor: '#1d2b53',
  scene: [BootScene],
});
