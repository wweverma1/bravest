import { detectAiLabels } from '../filters/metadata';
import { uniq } from './util';

export function labelsOf(el: Element, extra: string[] = []): string[] | undefined {
  let found: string[] = [];
  try { found = detectAiLabels(el) ?? []; } catch { found = []; }
  const all = uniq([...found, ...extra]);
  return all.length ? all : undefined;
}
