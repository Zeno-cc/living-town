import Phaser from 'phaser';
import { buildTextures } from '../render/textures';

export class PreloadScene extends Phaser.Scene {
  constructor() {
    super('Preload');
  }

  create(): void {
    // v0 无外部美术资源：全部程序化贴图在这里生成一次。
    buildTextures(this);
    this.scene.start('World');
  }
}
