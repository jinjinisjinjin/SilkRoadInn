// Cloud function entry. The bundle adds save-vault.cjs from the game source.
// A private environment is the default; enabling public players is explicit.
let instance;
async function initialize() {
  const cloudbase = require('@cloudbase/node-sdk');
  const { inspect } = require('./save-vault.cjs');
  const [{ createSaveService }, { createHttpHandler }, { createCloudBaseRepository }, { createCloudBaseAuthenticator }] = await Promise.all([
    import('./src/contract.mjs'), import('./src/http.mjs'), import('./src/cloudbase-store.mjs'), import('./src/cloudbase-auth.mjs'),
  ]);
  const envId = process.env.SRI_CLOUDBASE_ENV;
  if (!envId || !/^[a-z0-9-]+$/.test(envId)) throw Error('CLOUD_ENV_REQUIRED');
  const mode = process.env.SRI_CLOUD_MODE;
  if (!['pilot', 'production'].includes(mode)) throw Error('CLOUD_MODE_REQUIRED');
  const allowedUserIds = mode === 'pilot' ? (process.env.SRI_PILOT_USER_IDS ?? '').split(',').map(s => s.trim()).filter(Boolean) : null;
  const authenticate = createCloudBaseAuthenticator({
    identityEndpoint: `https://${envId}.api.tcloudbasegateway.com/auth/v1/user/me`, allowedUserIds,
  });
  const app = cloudbase.init({ env: envId });
  const service = createSaveService({ repository: createCloudBaseRepository(app.database()), inspectSnapshot: inspect });
  return createHttpHandler({ service, authenticate,
    allowedOrigins: (process.env.SRI_ALLOWED_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean) });
}
exports.main = async function main(event) {
  try {
    if (!instance) instance = initialize().catch(error => { instance = null; throw error; });
    const handler = await instance;
    // HTTP gateway invocation only; arbitrary callFunction payloads cannot
    // impersonate a request or an authenticated end user.
    if (typeof event?.httpMethod !== 'string' || typeof event?.path !== 'string') {
      return { statusCode: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
        body: '{"error":"HTTP_REQUIRED"}', isBase64Encoded: false };
    }
    const body = event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString('utf8') : event.body ?? '';
    return await handler({ method: event.httpMethod, path: event.path, headers: event.headers, body });
  } catch {
    return { statusCode: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      body: '{"error":"SERVICE_UNAVAILABLE"}', isBase64Encoded: false };
  }
};
