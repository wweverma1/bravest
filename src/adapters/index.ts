import { youtube } from './youtube';
import { reddit } from './reddit';
import { linkedin } from './linkedin';
import { x } from './x';
import { google } from './google';
import { medium } from './medium';
import { generic } from './generic';
import type { BravestAdapter } from './util';

export type { BravestAdapter } from './util';

export const adapters: BravestAdapter[] = [youtube, reddit, linkedin, x, google, medium, generic];

export function pickAdapter(loc: { hostname: string; pathname: string }): BravestAdapter {
  for (const a of adapters) {
    try {
      if (a.matches(loc)) return a;
    } catch {
      continue;
    }
  }
  return generic;
}

export { youtube, reddit, linkedin, x, google, medium, generic };
