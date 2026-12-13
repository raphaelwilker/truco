import Phaser from 'phaser';
import { STAGE } from './layout';
import { BootScene } from './scenes/BootScene';
import { EndScene } from './scenes/EndScene';
import { LobbyScene } from './scenes/LobbyScene';
import { MenuScene } from './scenes/MenuScene';
import { TableScene } from './scenes/TableScene';

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: STAGE.width,
  height: STAGE.height,
  backgroundColor: '#1b110a',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  // DOM elements (the menu's text fields) follow the canvas scaling.
  dom: { createContainer: true },
  scene: [BootScene, MenuScene, LobbyScene, TableScene, EndScene],
});
