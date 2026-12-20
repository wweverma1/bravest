import { h } from '../popup/dom';
import { helmet } from '../ui/helmet';

export interface Choice<V extends string> { value: V; title: string; say: string; pic: () => Node; badge?: string }

export function choiceCards<V extends string>(root: HTMLElement, name: string, items: Choice<V>[], onPick: (v: V) => void): void {
  root.replaceChildren(...items.map((c) => {
    const id = `${name}-${c.value}`;
    return h('label', { class: 'choice', for: id, 'data-value': c.value },
      h('input', { type: 'radio', name, id, value: c.value, class: 'sr-only' }),
      h('span', { class: 'pic', 'aria-hidden': 'true' }, c.pic()),
      h('span', { class: 'c-title' }, c.title, c.badge ? h('span', { class: 'badge', text: c.badge }) : null),
      h('span', { class: 'c-say', text: c.say }),
      h('span', { class: 'c-status', 'data-status': c.value }),
      h('span', { class: 'tick', 'aria-hidden': 'true' }));
  }));
  root.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === name) onPick(t.value as V);
  });
}

export function markChoice(root: HTMLElement, value: string | null): void {
  for (const r of root.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
    r.checked = r.value === value;
    r.closest('.choice')?.setAttribute('data-on', String(r.checked));
  }
}

const div = (cls: string, ...kids: Node[]) => h('div', { class: cls }, ...kids);
const post = (extra = '') => div(`mp ${extra}`, div('mp-a'), div('mp-l'));

export function feedPic(kind: 'fold' | 'dim' | 'hide'): Node {
  const mid = kind === 'fold'
    ? div('mp mp-fold', helmet({ size: 14 }), div('mp-fl'), helmet({ size: 10 }))
    : kind === 'dim' ? post('mp-dim') : div('mp mp-gone');
  return div(`feed feed-${kind}`, post(), mid, post());
}

export function pickPic(level: 0 | 1 | 2): Node {
  const on = [[2], [1, 3], [0, 2, 4]][level];
  return div('pick', ...[0, 1, 2, 3, 4].map((i) => div(on.includes(i) ? 'pk pk-on' : 'pk')));
}

export function themePic(t: 'vellum' | 'spartan'): Node {
  return div(`tpic tpic-${t}`, div('tp-bar', helmet({ size: 12 }), div('tp-ln')), div('tp-big'), div('tp-row', div('tp-chip'), div('tp-chip on')));
}

export function coverPic(kind: 'mix' | 'stack' | 'quip'): Node {
  const quip = div('cv-quip', div('cv-ql'), div('cv-ql short'));
  const stack = div('cv-stack', ...[12, 10, 14, 9, 11].map((s) => helmet({ size: s })));
  return div(`cover cover-${kind}`, ...(kind === 'quip' ? [quip] : kind === 'stack' ? [stack] : [stack, quip]));
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function icon(d: string): Node {
  const s = document.createElementNS(SVG_NS, 'svg');
  s.setAttribute('viewBox', '0 0 48 48');
  s.setAttribute('width', '44');
  s.setAttribute('height', '44');
  s.setAttribute('class', 'ico-svg');
  s.innerHTML = d;
  return s;
}

export const aiPic = {
  auto: () => icon('<circle cx="24" cy="24" r="18" class="i-soft"/><path d="M24 11l3.2 9.8L37 24l-9.8 3.2L24 37l-3.2-9.8L11 24l9.8-3.2z" class="i-fill"/>'),
  local: () => icon('<rect x="8" y="10" width="32" height="21" rx="3" class="i-soft i-stroke"/><path d="M4 36h40l-3 4H7z" class="i-fill"/><circle cx="24" cy="20.5" r="4" class="i-fill"/>'),
  cloud: () => icon('<path d="M14 34a8 8 0 0 1-1-15.9A11 11 0 0 1 34 16a9 9 0 0 1 1 18z" class="i-soft i-stroke"/><path d="M24 22v9M20 27l4 4 4-4" class="i-line"/>'),
  rules: () => icon('<rect x="10" y="8" width="28" height="32" rx="4" class="i-soft i-stroke"/><path d="M16 17h16M16 24h16M16 31h10" class="i-line"/>'),
};
