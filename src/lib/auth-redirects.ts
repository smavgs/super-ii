import { transferIntent } from './transfer-intent';
import { connectionReturnPath } from './connection-policy';
import { stripLocalePrefix } from './i18n';

const safeExactRedirects = new Set([
  '/account',
  '/account#agent-starter',
  '/account?welcome=agent-starter#agent-starter',
  '/account#ai-worker',
  '/account?welcome=ai-worker#ai-worker',
  '/account#agents',
  '/account#commerce',
  '/account#profile',
  '/account?welcome=handle#profile',
  '/account#repositories',
  '/bring-my-work',
  '/frontier-ai',
  '/frontier-ai#setup',
  '/new',
  '/new?kind=model',
  '/new?kind=dataset',
  '/new?kind=space',
  '/organizations/new',
  '/pricing',
  '/skills',
]);

function normalizeLocalRedirect(value: string): string | null {
  if (!value.startsWith('/') || value.startsWith('//') || value.length > 2048) return null;
  try {
    const url = new URL(value, 'https://superii.site');
    if (url.origin !== 'https://superii.site' || url.username || url.password) return null;
    const pathname = stripLocalePrefix(url.pathname);
    return `${pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

function isSafeReportRedirect(value: string): boolean {
  const url = new URL(value, 'https://superii.site');
  return /^\/transparent\/[a-z0-9][a-z0-9-]{0,127}$/i.test(url.pathname)
    && !url.search
    && !url.hash;
}

export function safeAuthRedirect(value: string | null, fallback: string): string {
  if (!value) return fallback;
  // Clerk can expand the download URL when switching between sign-up and sign-in.
  // Only return a local path that matches a known transfer exactly.
  for (const origin of ['https://superii.site', 'https://www.superii.site']) {
    if (!value.startsWith(origin + '/')) continue;
    const target = stripLocalePrefix(value.slice(origin.length));
    return transferIntent(target) ? target : fallback;
  }
  const normalized = normalizeLocalRedirect(value);
  if (!normalized) return fallback;
  return safeExactRedirects.has(normalized)
    || transferIntent(normalized) !== null
    || connectionReturnPath(normalized)
    || isSafeReportRedirect(normalized)
    ? normalized
    : fallback;
}
