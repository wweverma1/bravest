import { REPO_URL } from '../shared/settings';

export type OS = 'windows' | 'mac' | 'linux';

interface NavLike {
  userAgent?: string;
  platform?: string;
  userAgentData?: { platform?: string } | null;
}

export function detectOS(nav: NavLike | undefined = typeof navigator !== 'undefined' ? navigator : undefined): OS {
  const hint = `${nav?.userAgentData?.platform ?? ''} ${nav?.platform ?? ''} ${nav?.userAgent ?? ''}`.toLowerCase();
  if (/win/.test(hint)) return 'windows';
  if (/mac|darwin|iphone|ipad/.test(hint)) return 'mac';
  return 'linux';
}

const RAW = REPO_URL.replace('https://github.com/', 'https://raw.githubusercontent.com/') + '/main/scripts/';
const BLOB = `${REPO_URL}/blob/main/scripts/`;

export interface SetupInfo {
  os: OS;
  label: string;
  script: string;
  downloadUrl: string;
  command: string;
  shell: string;
}

export function setupFor(os: OS): SetupInfo {
  switch (os) {
    case 'windows':
      return {
        os, label: 'Windows', script: 'Bravest-LocalAI-Setup.bat', downloadUrl: BLOB + 'Bravest-LocalAI-Setup.bat',
        command: `powershell -ExecutionPolicy Bypass -c "irm ${RAW}setup-windows.ps1 | iex"`, shell: 'PowerShell',
      };
    case 'mac':
      return {
        os, label: 'macOS', script: 'setup-mac.sh', downloadUrl: BLOB + 'setup-mac.sh',
        command: `curl -fsSL ${RAW}setup-mac.sh | bash`, shell: 'Terminal',
      };
    default:
      return {
        os: 'linux', label: 'Linux', script: 'setup-linux.sh', downloadUrl: BLOB + 'setup-linux.sh',
        command: `curl -fsSL ${RAW}setup-linux.sh | bash`, shell: 'Terminal',
      };
  }
}
