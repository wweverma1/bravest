import type { Mode, PlaceholderStyle, Sensitivity, ThemeId } from '../shared/types';
import { REPO_URL, SPONSOR_URL } from '../shared/settings';
import { $, setSwitch, setText } from '../popup/dom';
import { buildReportUrl, type ReportKind } from '../popup/issue';
import { openUrl } from '../popup/platform';
import { patchSettings, state, subscribe } from '../popup/state';
import { syncIllus } from './illus';
import { choiceCards, coverPic, feedPic, markChoice, pickPic, themePic } from './choices';

export const PRIVACY_URL = `${REPO_URL}/blob/main/PRIVACY.md`;

type ModeChoice = 'collapse' | 'dim' | 'hide';

export function applyTheme(t: unknown): ThemeId {
  const theme: ThemeId = t === 'spartan' ? 'spartan' : 'vellum';
  document.documentElement.dataset.theme = theme;
  syncIllus();
  try { localStorage.setItem('bravest-theme', theme); } catch { void 0; }
  return theme;
}

export function renderPrefs(): void {
  const s = state.settings;
  if (!s) return;
  markChoice($('mode-cards'), s.mode === 'off' ? null : s.mode);
  markChoice($('pick-cards'), s.sensitivity);
  markChoice($('theme-cards'), s.theme === 'spartan' ? 'spartan' : 'vellum');
  markChoice($('cover-cards'), s.placeholderStyle ?? 'mix');
  setSwitch($('aio-toggle'), !!s.collapseAiOverviews);
  setSwitch($('sync-toggle'), s.ruleSync !== false);
  const coverOff = s.mode !== 'collapse';
  $('cover-cards').dataset.muted = String(coverOff);
}

function wireLink(id: string, href: string): void {
  const a = $<HTMLAnchorElement>(id);
  a.href = href;
  a.addEventListener('click', (e) => { e.preventDefault(); openUrl(href); });
}

export function mountPrefs(opts: { onTheme: (t: ThemeId) => void }): void {
  choiceCards<ModeChoice>($('mode-cards'), 'mode', [
    { value: 'collapse', title: 'Fold it', say: 'Covers junk with a little screen. Tap to peek.', pic: () => feedPic('fold'), badge: 'Best' },
    { value: 'dim', title: 'Dim it', say: 'Fades junk so you can skim past.', pic: () => feedPic('dim') },
    { value: 'hide', title: 'Hide it', say: 'Junk disappears completely.', pic: () => feedPic('hide') },
  ], (v) => void patchSettings({ mode: v as Mode }));
  choiceCards<Sensitivity>($('pick-cards'), 'pick', [
    { value: 'chill', title: 'Relaxed', say: 'Only the obvious junk.', pic: () => pickPic(0) },
    { value: 'balanced', title: 'Balanced', say: 'Just right for most people.', pic: () => pickPic(1), badge: 'Best' },
    { value: 'strict', title: 'Strict', say: 'Catches more. Might grab a real post.', pic: () => pickPic(2) },
  ], (v) => void patchSettings({ sensitivity: v }));
  choiceCards<ThemeId>($('theme-cards'), 'theme', [
    { value: 'vellum', title: 'Vellum', say: 'Warm paper. Easy in daylight.', pic: () => themePic('vellum') },
    { value: 'spartan', title: 'Spartan', say: 'Dark bronze. Calm at night.', pic: () => themePic('spartan') },
  ], (v) => { opts.onTheme(applyTheme(v)); void patchSettings({ theme: v }); });
  choiceCards<PlaceholderStyle>($('cover-cards'), 'cover', [
    { value: 'mix', title: 'Mix', say: 'Floating helmets, sometimes a joke.', pic: () => coverPic('mix'), badge: 'Best' },
    { value: 'stack', title: 'Screensaver', say: 'Just the floating helmets.', pic: () => coverPic('stack') },
    { value: 'quip', title: 'Jokes', say: 'A short joke about the junk.', pic: () => coverPic('quip') },
  ], (v) => void patchSettings({ placeholderStyle: v }));

  $('aio-toggle').addEventListener('click', () => { if (state.settings) void patchSettings({ collapseAiOverviews: !state.settings.collapseAiOverviews }); });
  $('sync-toggle').addEventListener('click', () => { if (state.settings) void patchSettings({ ruleSync: !state.settings.ruleSync }); });

  const kind = $<HTMLSelectElement>('report-kind');
  const target = $<HTMLInputElement>('report-target');
  kind.addEventListener('change', () => {
    const k = kind.value as ReportKind;
    setText($('report-target-label'), k === 'slop-domain' ? 'Website' : 'Link');
    target.placeholder = k === 'slop-channel' ? 'https://www.youtube.com/@channel' : k === 'slop-domain' ? 'example.com' : 'https://…';
  });
  $<HTMLFormElement>('report').addEventListener('submit', (e) => {
    e.preventDefault();
    const s = state.settings;
    openUrl(buildReportUrl(kind.value as ReportKind, target.value, $<HTMLTextAreaElement>('report-note').value, {
      version: state.version, mode: s?.mode, sensitivity: s?.sensitivity, engine: s?.engine,
    }));
  });
  wireLink('star', REPO_URL);
  wireLink('sponsor', SPONSOR_URL);
  wireLink('privacy-link', PRIVACY_URL);
  subscribe(renderPrefs);
  renderPrefs();
}
