/**
 * Git hosting provider detection and host-specific pull/merge request wording for the mobile app,
 * matching `packages/gx-protocol/src/git_provider.rs`.
 *
 * Defaults to GitHub when the server does not send a provider field (older gxserver versions) or
 * when a repository has no recognized remote host.
 */

export type GitHostProvider = 'github' | 'gitlab';

export type GitHostTerms = {
  readonly hostName: string;
  readonly short: string;
  readonly singular: string;
  readonly singularTitle: string;
  readonly plural: string;
  readonly numberPrefix: string;
  readonly openShort: string;
  readonly copyLink: string;
  readonly unlinkSingular: string;
  readonly linkSingularTitle: string;
  readonly searchPluralPlaceholder: string;
};

const GITHUB_TERMS: GitHostTerms = {
  hostName: 'GitHub',
  short: 'PR',
  singular: 'pull request',
  singularTitle: 'Pull request',
  plural: 'pull requests',
  numberPrefix: '#',
  openShort: 'Open PR',
  copyLink: 'Copy PR Link',
  unlinkSingular: 'Unlink pull request',
  linkSingularTitle: 'Link a pull request',
  searchPluralPlaceholder: 'Search pull requests',
};

const GITLAB_TERMS: GitHostTerms = {
  hostName: 'GitLab',
  short: 'MR',
  singular: 'merge request',
  singularTitle: 'Merge request',
  plural: 'merge requests',
  numberPrefix: '!',
  openShort: 'Open MR',
  copyLink: 'Copy MR Link',
  unlinkSingular: 'Unlink merge request',
  linkSingularTitle: 'Link a merge request',
  searchPluralPlaceholder: 'Search merge requests',
};

export function gitHostTerms(provider: GitHostProvider = 'github'): GitHostTerms {
  return provider === 'gitlab' ? GITLAB_TERMS : GITHUB_TERMS;
}

/** Normalizes a server wire `provider` / `gitProvider` string; unknown or missing values return null. */
export function normalizeGitHostProvider(value: unknown): GitHostProvider | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  if (trimmed === 'github' || trimmed === 'gitlab') return trimmed;
  return null;
}

export function isGitLabHost(host: string): boolean {
  const lower = host.trim().toLowerCase();
  if (lower.length === 0) return false;
  if (lower === 'gitlab.com') return true;
  return lower.split('.').some((label) => label === 'gitlab' || label.startsWith('gitlab-'));
}

export function extractRemoteHost(remoteUrl: string | null | undefined): string | null {
  if (typeof remoteUrl !== 'string') return null;
  const first = remoteUrl.trim().split(/\s+/u)[0] ?? '';
  if (first.length === 0) return null;
  let host: string;
  const schemeIndex = first.indexOf('://');
  if (schemeIndex >= 0) {
    const rest = first.slice(schemeIndex + 3);
    const authority = rest.split(/[/?#]/u)[0] ?? '';
    const withoutUser = authority.includes('@') ? authority.slice(authority.lastIndexOf('@') + 1) : authority;
    host = withoutUser.split(':')[0] ?? '';
  } else {
    const colonIndex = first.indexOf(':');
    const slashIndex = first.indexOf('/');
    if (colonIndex >= 0 && (slashIndex < 0 || colonIndex < slashIndex)) {
      const beforeColon = first.slice(0, colonIndex);
      host = beforeColon.includes('@') ? beforeColon.slice(beforeColon.lastIndexOf('@') + 1) : beforeColon;
    } else if (slashIndex > 0) {
      // Bare `<host>/<owner>/<repo>` projectKey form (for example Cloud Boxes).
      const candidate = first.slice(0, slashIndex);
      host = candidate.split(':')[0] ?? '';
    } else {
      return null;
    }
  }
  const lower = host.trim().toLowerCase();
  return lower.length > 0 && /^[a-z0-9][a-z0-9.-]*[a-z0-9]$/u.test(lower) && !lower.includes('..') ? lower : null;
}

export function detectProviderFromHost(host: string | null | undefined): GitHostProvider | null {
  if (typeof host !== 'string') return null;
  const lower = host.trim().toLowerCase();
  if (lower === 'github.com') return 'github';
  if (isGitLabHost(lower)) return 'gitlab';
  return null;
}

export function detectProviderFromRemoteUrl(remoteUrl: string | null | undefined): GitHostProvider | null {
  return detectProviderFromHost(extractRemoteHost(remoteUrl));
}

export function detectProviderFromPrUrl(url: string | null | undefined): GitHostProvider | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://')) return null;
  const host = extractRemoteHost(trimmed);
  if (host === null) return null;
  const slashIndex = trimmed.indexOf('/', 8);
  if (slashIndex < 0) return null;
  const path = trimmed.slice(slashIndex + 1).split(/[?#]/u)[0] ?? '';
  if (host === 'github.com' && /^[^/]+\/[^/]+\/pull\/\d+$/u.test(path)) {
    return 'github';
  }
  // CDXC:Git 2026-12-10 WHY: a self-hosted GitLab may have any host name (PR #799 comment); the `/-/merge_requests/<n>` path, not the host, marks a merge request, matching gx-protocol's `validate_gitlab_merge_request_url`.
  if (/^.+\/-\/merge_requests\/\d+$/u.test(path)) {
    return 'gitlab';
  }
  return null;
}

/**
 * Resolves the hosting provider from the server's explicit `provider` / `gitProvider` field first,
 * then from a PR/MR URL, remote origin URL, or projectKey, defaulting to GitHub.
 */
export function resolveGitHostProvider(options: {
  provider?: unknown;
  prUrl?: string | null;
  remoteUrl?: string | null;
  projectKey?: string | null;
}): GitHostProvider {
  return (
    normalizeGitHostProvider(options.provider) ??
    detectProviderFromPrUrl(options.prUrl) ??
    detectProviderFromRemoteUrl(options.remoteUrl) ??
    detectProviderFromRemoteUrl(options.projectKey) ??
    'github'
  );
}
