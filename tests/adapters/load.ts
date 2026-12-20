import youtube from '../fixtures/dom/youtube.html?raw';
import reddit from '../fixtures/dom/reddit.html?raw';
import oldReddit from '../fixtures/dom/old-reddit.html?raw';
import linkedin from '../fixtures/dom/linkedin.html?raw';
import x from '../fixtures/dom/x.html?raw';
import xThread from '../fixtures/dom/x-thread.html?raw';
import google from '../fixtures/dom/google.html?raw';
import medium from '../fixtures/dom/medium.html?raw';
import mediumStory from '../fixtures/dom/medium-story.html?raw';
import genericListing from '../fixtures/dom/generic-listing.html?raw';
import genericArticle from '../fixtures/dom/generic-article.html?raw';

const FIXTURES: Record<string, string> = {
  'youtube.html': youtube,
  'reddit.html': reddit,
  'old-reddit.html': oldReddit,
  'linkedin.html': linkedin,
  'x.html': x,
  'x-thread.html': xThread,
  'google.html': google,
  'medium.html': medium,
  'medium-story.html': mediumStory,
  'generic-listing.html': genericListing,
  'generic-article.html': genericArticle,
};

export function loadFixture(name: string): void {
  const raw = FIXTURES[name];
  if (raw === undefined) throw new Error(`unknown fixture ${name}`);
  const inner = raw.replace(/^<!doctype html>\s*/i, '').replace(/^<html[^>]*>/i, '').replace(/<\/html>\s*$/i, '');
  document.documentElement.innerHTML = inner;
}

export function byId(id: string): Element {
  const el = document.getElementById(id);
  if (!el) throw new Error(`fixture element #${id} missing`);
  return el;
}
