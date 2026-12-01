import { failure } from './contract.mjs';

// The provider validates the token. Merely decoding an unverified JWT cannot
// establish an account ID. This endpoint belongs to ONE configured environment.
export function createCloudBaseAuthenticator({ identityEndpoint, allowedUserIds,
  fetchImpl = fetch, timeoutMs = 7000 }) {
  const endpoint = new URL(identityEndpoint);
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash
    || !/^[a-z0-9-]+\.api\.tcloudbasegateway\.com$/.test(endpoint.hostname)
    || endpoint.pathname !== '/auth/v1/user/me') throw failure('INVALID_IDENTITY_ENDPOINT', 500);
  const allowlist = allowedUserIds === null ? null : new Set(allowedUserIds);
  if (allowlist?.size === 0) throw failure('PILOT_ACCOUNTS_REQUIRED', 500);
  return async token => {
    let response;
    try {
      response = await fetchImpl(endpoint.href, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs), redirect: 'error', cache: 'no-store' });
    } catch { throw failure('IDENTITY_UNAVAILABLE', 503); }
    if ([401, 403].includes(response.status)) throw failure('AUTH_REQUIRED', 401);
    if (!response.ok) throw failure('IDENTITY_UNAVAILABLE', 503);
    let user;
    try { user = await response.json(); } catch { throw failure('IDENTITY_UNAVAILABLE', 503); }
    if (!['ACTIVE', 'DEFAULT'].includes(user?.status) || typeof user.sub !== 'string'
      || !user.sub.trim() || user.sub.length > 200) throw failure('AUTH_REQUIRED', 401);
    if (allowlist && !allowlist.has(user.sub)) throw failure('PILOT_ACCOUNT_REQUIRED', 403);
    return user.sub;
  };
}
