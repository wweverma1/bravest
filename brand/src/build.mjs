import { build as logo } from './build-logo.mjs';
import { build as icons } from './build-icons.mjs';
import { build as illustrations } from './build-illustrations.mjs';
import { build as promo } from './build-promo.mjs';
import { build as sheet } from './build-sheet.mjs';
import { close } from './render.mjs';

logo();
illustrations();
await icons();
await promo();
await sheet();
await close();
console.log('brand ok');
