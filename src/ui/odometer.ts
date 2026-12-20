const nf = typeof Intl !== 'undefined' ? new Intl.NumberFormat('en-US') : null;
const fmt = (n: number): string => (nf ? nf.format(Math.round(n)) : String(Math.round(n)));

const reduced = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function el(tag: string, cls: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

export function odometer(host: HTMLElement, n: number): void {
  const text = fmt(n);
  if (host.dataset.v === String(n)) return;
  host.dataset.v = String(n);
  if (reduced() || typeof requestAnimationFrame !== 'function') { host.textContent = text; return; }
  let vis = host.querySelector<HTMLElement>('.odo');
  const sr = host.querySelector<HTMLElement>('.sr-only');
  if (!vis || !sr || vis.dataset.len !== String(text.length)) {
    vis = el('span', 'odo');
    vis.setAttribute('aria-hidden', 'true');
    vis.dataset.len = String(text.length);
    for (const c of text) {
      if (/\d/.test(c)) {
        const col = el('span', 'odo-col');
        const strip = el('span', 'odo-strip');
        for (let d = 0; d < 10; d++) strip.append(el('span', '', String(d)));
        col.append(strip);
        vis.append(col);
      } else vis.append(el('span', 'odo-sep', c));
    }
    host.replaceChildren(el('span', 'sr-only', text), vis);
  } else sr.textContent = text;
  const strips = [...vis.querySelectorAll<HTMLElement>('.odo-strip')];
  const digits = [...text].filter((c) => /\d/.test(c)).map(Number);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    strips.forEach((s, i) => {
      s.style.transitionDelay = `${i * 70}ms`;
      s.style.transform = `translateY(${-digits[i] * 10}%)`;
    });
  }));
}
