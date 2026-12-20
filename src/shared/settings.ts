import type { Settings } from './types';

export const REPO_URL = 'https://github.com/wweverma1/bravest';
/** Buy Me a Coffee link. Single source of truth: change the handle here only. */
export const BMC_URL = 'https://buymeacoffee.com/REPLACE_ME';

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  mode: 'collapse',
  sensitivity: 'balanced',
  engine: 'auto',
  pausedDomains: [],
  blockedDomains: [],
  blockedAuthors: [],
  ollama: { baseUrl: 'http://localhost:11434', model: 'qwen3:1.7b' },
  llamacpp: { baseUrl: 'http://localhost:8080' },
  byok: { baseUrl: '', apiKey: '', model: '' },
  sensitiveDomains: [
    'mail.google.com', 'outlook.live.com', 'outlook.office.com', 'web.whatsapp.com',
    'messages.google.com', 'discord.com', 'slack.com', 'teams.microsoft.com',
    'docs.google.com', 'drive.google.com', 'web.telegram.org', 'messenger.com',
  ],
  theme: 'system',
  ruleSync: true,
  showPill: true,
};

/** Domain match with subdomain suffix semantics: "example.com" matches "a.example.com". */
export function domainMatches(host: string, list: readonly string[]): boolean {
  const h = host.toLowerCase().replace(/^www\./, '');
  return list.some((d) => {
    const x = d.toLowerCase().replace(/^www\./, '');
    return h === x || h.endsWith('.' + x);
  });
}
