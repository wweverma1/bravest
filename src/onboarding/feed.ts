import { h, icon, mini } from './dom';

export type PostKind = 'human' | 'slop' | 'unsure';

export interface Post { id: string; who: string; kind: PostKind; text: string; tag?: string }

export const POSTS: Record<string, Post> = {
  maya: { id: 'maya', who: 'Maya', kind: 'human', text: 'Fixed the leaky tap. Took three tries and one very patient neighbour.' },
  guru: { id: 'guru', who: 'Growth Guru', kind: 'slop', tag: 'Engagement bait', text: 'Comment “AI” and I’ll DM you the guide 🚀🚀' },
  daily: { id: 'daily', who: 'Daily Insights', kind: 'unsure', tag: 'Checked by AI', text: 'In today’s fast-paced world, leadership matters more than ever.' },
  farm: { id: 'farm', who: 'Content Hub', kind: 'slop', tag: 'Copy-paste tell', text: 'As an AI language model, here are 5 key takeaways:' },
  sam: { id: 'sam', who: 'Sam', kind: 'human', text: 'Our little bakery turns ten today. Thank you, neighbours.' },
};

const PILE = [
  { x: 0, y: 1, c: 'c' }, { x: 1, y: 1, c: 'b' },
  { x: 0.5, y: 0, c: 'c' },
];

export interface Feed {
  el: HTMLElement;
  judge: HTMLElement | null;
  card(id: string): HTMLElement;
  flag(id: string, tone: 'crimson' | 'bronze'): void;
  fold(id: string): void;
  unfold(id: string): void;
  sweep(): void;
  travel(id: string, later: (fn: () => void, ms: number) => number): void;
}

function pile(): HTMLElement {
  const p = h('span', { class: 'ob-pile', 'aria-hidden': 'true' });
  PILE.forEach((b, i) => {
    const m = mini(`t-${b.c}`);
    m.style.setProperty('--x', String(b.x));
    m.style.setProperty('--y', String(b.y));
    m.style.setProperty('--i', String(i));
    p.append(m);
  });
  return p;
}

function postCard(post: Post, actions?: HTMLElement): HTMLElement {
  const body = h('div', { class: 'ob-post-body' },
    h('div', { class: 'ob-post-head' },
      h('span', { class: `ob-ava k-${post.kind}`, 'aria-hidden': 'true', text: post.who.charAt(0) }),
      h('span', { class: 'ob-who', text: post.who }),
      h('span', { class: 'ob-bar', 'aria-hidden': 'true' })),
    h('p', { class: 'ob-text', text: post.text }));
  const tag = h('span', { class: 'ob-tag', text: post.tag ?? '' });
  const folded = h('div', { class: 'ob-folded', 'aria-hidden': 'true' },
    pile(),
    h('span', { class: 'ob-folded-text' }, h('b', { text: 'Slop folded' }), h('span', { class: 'ob-folded-why', text: post.tag ?? '' })),
    actions ?? null);
  return h('li', { class: `ob-post k-${post.kind}`, 'data-id': post.id }, body, tag, folded);
}

export function feed(posts: Post[], opts: { judge?: boolean; actions?: Record<string, HTMLElement> } = {}): Feed {
  const list = h('ul', { class: 'ob-feed-list' });
  for (const p of posts) list.append(postCard(p, opts.actions?.[p.id]));
  const judge = opts.judge
    ? h('span', { class: 'ob-judge' }, icon('spark', 14), h('span', { text: 'AI' }))
    : null;
  const sweepLine = h('span', { class: 'ob-sweep', 'aria-hidden': 'true' });
  const el = h('figure', { class: 'ob-feed', 'aria-hidden': 'true' },
    h('div', { class: 'ob-feed-top' },
      h('span', { class: 'ob-lights' }, h('i'), h('i'), h('i')),
      h('span', { class: 'ob-feed-label', text: 'your feed' }),
      judge),
    h('div', { class: 'ob-feed-body' }, list, sweepLine));
  const card = (id: string): HTMLElement => list.querySelector<HTMLElement>(`[data-id="${id}"]`)!;
  return {
    el,
    judge,
    card,
    flag(id, tone) {
      const c = card(id);
      c.classList.add('flagged', `tone-${tone}`);
      const t = c.querySelector('.ob-tag');
      if (t && tone === 'bronze') t.textContent = 'Not sure…';
    },
    fold(id) {
      const c = card(id);
      c.classList.add('folded');
      c.querySelector('.ob-folded')?.removeAttribute('aria-hidden');
    },
    unfold(id) {
      const c = card(id);
      c.classList.remove('folded', 'flagged', 'tone-crimson', 'tone-bronze');
      const f = c.querySelector('.ob-folded');
      f?.setAttribute('aria-hidden', 'true');
      f?.setAttribute('inert', '');
    },
    sweep() {
      sweepLine.classList.remove('go');
      void sweepLine.getBoundingClientRect();
      sweepLine.classList.add('go');
    },
    travel(id, later) {
      const c = card(id);
      if (!judge) return;
      const token = h('span', { class: 'ob-token', 'aria-hidden': 'true' });
      const fb = el.getBoundingClientRect();
      const cb = c.getBoundingClientRect();
      const jb = judge.getBoundingClientRect();
      token.style.setProperty('--x0', `${cb.left - fb.left + 24}px`);
      token.style.setProperty('--y0', `${cb.top - fb.top + cb.height / 2 - 8}px`);
      token.style.setProperty('--x1', `${jb.left - fb.left + jb.width / 2 - 8}px`);
      token.style.setProperty('--y1', `${jb.top - fb.top + jb.height / 2 - 8}px`);
      el.append(token);
      token.classList.add('go');
      later(() => judge.classList.add('thinking'), 520);
      later(() => judge.classList.remove('thinking'), 1500);
      later(() => token.remove(), 2000);
    },
  };
}
