import Phaser from 'phaser';
import { registerAtlas, ATLAS_JSON_KEY, CHARS_KEY, TILES_KEY } from '../render/atlas';

export class PreloadScene extends Phaser.Scene {
  constructor() {
    super('Preload');
  }

  preload(): void {
    this.load.image(TILES_KEY, 'assets/tiles.png');
    this.load.image(CHARS_KEY, 'assets/characters.png');
    this.load.json(ATLAS_JSON_KEY, 'assets/atlas.json');
  }

  create(): void {
    registerAtlas(this);
    this.scene.start('World');
  }
}
