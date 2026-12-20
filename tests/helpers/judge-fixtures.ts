import { vi } from 'vitest';
import type { ContentItem, HeuristicResult, JudgeInput } from '../../src/shared/types';

export function makeItem(over: Partial<ContentItem> = {}): ContentItem {
  return {
    hash: over.hash ?? 'h1',
    kind: 'post',
    domain: 'www.linkedin.com',
    text: "In today's fast-paced world, leadership is more important than ever. Here are 5 lessons. Agree?",
    ...over,
  };
}

export function makeHeuristics(over: Partial<HeuristicResult> = {}): HeuristicResult {
  return { score: 0.55, decisive: false, signals: [{ code: 'template-opener', weight: 0.3 }], ...over };
}

export function makeInput(over: Partial<JudgeInput> = {}): JudgeInput {
  return { item: makeItem(), heuristics: makeHeuristics(), ...over };
}

export type Route = (init: RequestInit & { url: string; json?: any }) => Response | Promise<Response>;

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

export function mockFetch(routes: Record<string, Route>) {
  return vi.fn(async (url: string, init: RequestInit = {}) => {
    const key = `${(init.method ?? 'GET').toUpperCase()} ${url}`;
    const route = routes[key] ?? routes[url];
    if (!route) throw new TypeError('Failed to fetch');
    const parsed = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    return route({ ...init, url, json: parsed });
  });
}
