import { domainMatches } from '../shared/settings';
import type { Mode, Sensitivity } from '../shared/types';
import { coverageFor, siteKey } from './coverage';
import { $, h, prefersReducedMotion, setSwitch, setText } from './dom';
import { ENGINE_LABEL, fmtInt, statusText, statusTone } from './format';
import { call, requestOrigins } from './platform';
import { emit, patchSettings, state, subscribe } from './state';

export const SENS: Sensitivity[] = ['chill', 'balanced', 'strict'];
const SENS_LABEL: Record<Sensitivity, string> = { chill: 'Chill', balanced: 'Balanced', strict: 'Strict' };
const SENS_HINT: Record<Sensitivity, string> = {
  chill: 'Only the obvious stuff',
  balanced: 'Recommended',
  strict: 'Catches more, may flag a few humans',
};
const MODE_HINT: Record<Mode, string> = {
  off: 'Detect only. Nothing on the page changes.',
  dim: 'Fades slop so it stays readable on hover.',
  collapse: 'Folds slop into a 1-line bar with Show and Not Slop.',
  hide: 'Removes slop, leaving a tiny marker you can open.',
};

export function animateCount(el: HTMLElement, to: number): void {
  const from = Number(el.dataset.v ?? NaN);
  el.dataset.v = String(to);
  if (!Number.isFinite(from) || from === to || prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
    setText(el, fmtInt(to));
    return;
  }
  const start = performance.now();
  const dur = Math.min(600, 200 + Math.abs(to - from) * 8);
  const step = (t: number) => {
    if (el.dataset.v !== String(to)) return;
    const k = Math.min(1, (t - start) / dur);
    const e = 1 - Math.pow(1 - k, 3);
    setText(el, fmtInt(from + (to - from) * e));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function countUpFromZero(el: HTMLElement, to: number): void {
  if (el.dataset.v === undefined) el.dataset.v = prefersReducedMotion() ? String(to) : '0';
  animateCount(el, to);
}

export function togglePause(): void {
  const s = state.settings;
  const key = siteKey(state.tab?.url);
  if (!s || !key) return;
  const paused = domainMatches(key, s.pausedDomains);
  const pausedDomains = paused
    ? s.pausedDomains.filter((d) => !domainMatches(key, [d]))
    : [...s.pausedDomains, key];
  void patchSettings({ pausedDomains });
}

export function mountShield(onOpenEngine: () => void): void {
  const power = $('power');
  const siteToggle = $('site-toggle');
  const sens = $<HTMLInputElement>('sens');
  const protectTab = $<HTMLButtonElement>('protect-tab');
  const protectAll = $<HTMLButtonElement>('protect-all');

  power.addEventListener('click', () => {
    if (!state.settings) return;
    void patchSettings({ enabled: !state.settings.enabled });
  });

  siteToggle.addEventListener('click', togglePause);

  $('mode-seg').addEventListener('change', (e) => {
    const v = (e.target as HTMLInputElement).value as Mode;
    if (state.settings && state.settings.mode !== v) void patchSettings({ mode: v });
  });

  const sensPreview = () => {
    const v = SENS[Number(sens.value)] ?? 'balanced';
    setText($('sens-out'), SENS_LABEL[v]);
    sens.setAttribute('aria-valuetext', `${SENS_LABEL[v]}: ${SENS_HINT[v]}`);
  };
  sens.addEventListener('input', sensPreview);
  sens.addEventListener('change', () => {
    const v = SENS[Number(sens.value)] ?? 'balanced';
    if (state.settings && state.settings.sensitivity !== v) void patchSettings({ sensitivity: v });
  });

  $('engine-pill').addEventListener('click', onOpenEngine);

  protectTab.addEventListener('click', async () => {
    const tabId = state.tab?.id;
    if (tabId == null) return;
    protectTab.disabled = true;
    const res = await call({ type: 'enable-tab', tabId });
    protectTab.disabled = false;
    if (res?.ok) { state.tabEnabled = true; emit(); }
    else setText($('coverage-text'), res?.error ? `Couldn't start here: ${res.error}` : "Couldn't start on this tab. Try reloading the page.");
  });

  protectAll.addEventListener('click', () => {
    const granted = requestOrigins(['<all_urls>']);
    protectAll.disabled = true;
    void granted.then(async (ok) => {
      protectAll.disabled = false;
      if (!ok) return;
      state.hasAllUrls = true;
      emit();
      if (state.tab?.id != null) await call({ type: 'enable-tab', tabId: state.tab.id });
    });
  });

  subscribe(renderShield);
  renderShield();
}

function renderPaused(paused: string[]): void {
  const list = $('paused-list');
  setText($('paused-count'), String(paused.length));
  $('paused-empty').hidden = paused.length > 0;
  const want = paused.join('\n');
  if (list.dataset.v === want) return;
  list.dataset.v = want;
  list.replaceChildren(...paused.map((d) =>
    h('li', {},
      h('span', { text: d }),
      h('button', {
        type: 'button', 'aria-label': `Resume Bravest on ${d}`, title: 'Resume', text: '×',
        onclick: () => {
          if (!state.settings) return;
          void patchSettings({ pausedDomains: state.settings.pausedDomains.filter((x) => x !== d) });
        },
      })),
  ));
}

export function renderShield(): void {
  const s = state.settings;
  const url = state.tab?.url;
  const key = siteKey(url);
  const cov = state.tab ? coverageFor(url, state.matches, state.hasAllUrls) : null;
  const app = $('app');

  const enabled = s?.enabled ?? true;
  setSwitch($('power'), enabled);
  $('power').setAttribute('aria-label', enabled ? 'Bravest is on. Turn off everywhere' : 'Bravest is off. Turn on');
  setText($('power-state'), !s ? 'Loading…' : enabled ? 'Shield on' : 'Shield off everywhere');
  app.dataset.off = String(!enabled);

  const domainEl = $('site-domain');
  const mark = $('site-mark');
  const status = $('site-status');
  const toggle = $<HTMLButtonElement>('site-toggle');
  if (state.tab) {
    setText(domainEl, cov === 'restricted' ? (url?.split(':')[0] ?? 'this page') + ' page' : key ?? 'this page');
    setText(mark, cov === 'restricted' ? '·' : (key ?? '?').charAt(0));
  }
  const paused = !!(s && key && domainMatches(key, s.pausedDomains));
  const canToggle = !!s && !!key && cov !== 'restricted';
  toggle.disabled = !canToggle;
  setSwitch(toggle, !paused && cov !== 'restricted');
  setText($('site-toggle-label'), paused ? 'Paused' : 'Active');
  let tone = '';
  let msg = 'Checking this page…';
  if (cov === 'restricted') msg = "Browser page. Can't run here";
  else if (s && !enabled) { msg = 'Bravest is off everywhere'; tone = 'warn'; }
  else if (paused) { msg = 'Paused on this site'; tone = 'warn'; }
  else if (cov === 'static' || cov === 'all') { msg = 'Protected'; tone = 'ok'; }
  else if (cov === 'none' && state.tabEnabled) { msg = 'Protected for this visit'; tone = 'ok'; }
  else if (cov === 'none') msg = 'Not running on this site';
  setText(status, msg);
  if (tone) status.dataset.tone = tone; else delete status.dataset.tone;

  const coverage = $('coverage');
  coverage.hidden = cov !== 'none';
  $('restricted').hidden = cov !== 'restricted';
  if (cov === 'none') {
    $('protect-tab').hidden = state.tabEnabled;
    if (state.tabEnabled) {
      coverage.dataset.tone = 'ok';
      setText($('coverage-title'), 'Protecting this tab');
      setText($('coverage-text'), 'Bravest is filtering this page until you leave it. Want it on every site automatically?');
    } else {
      delete coverage.dataset.tone;
      setText($('coverage-title'), "Bravest isn't running here");
    }
  }

  if (s) {
    for (const r of document.querySelectorAll<HTMLInputElement>('input[name="mode"]')) r.checked = r.value === s.mode;
    setText($('mode-hint'), MODE_HINT[s.mode] ?? '');
    const sens = $<HTMLInputElement>('sens');
    if (document.activeElement !== sens) {
      sens.value = String(Math.max(0, SENS.indexOf(s.sensitivity)));
      setText($('sens-out'), SENS_LABEL[s.sensitivity] ?? 'Balanced');
      sens.setAttribute('aria-valuetext', `${SENS_LABEL[s.sensitivity]}: ${SENS_HINT[s.sensitivity]}`);
    }
    renderPaused(s.pausedDomains);
  }

  if (state.stats) {
    countUpFromZero($('stat-tab'), state.stats.tab);
    countUpFromZero($('stat-today'), state.stats.today);
    countUpFromZero($('stat-all'), state.stats.allTime);
  }

  const eng = state.engine;
  if (eng) {
    const st = eng.statuses[eng.active] ?? (eng.active === 'layer1' ? { state: 'ready' } : null);
    $('engine-pill').querySelector('.dot')!.setAttribute('data-tone', statusTone(st));
    setText($('engine-pill-text'), ENGINE_LABEL[eng.active] ?? eng.active);
    $('engine-pill').title = `${ENGINE_LABEL[eng.active] ?? eng.active}: ${statusText(st)}. Open engine settings`;
  }
}
