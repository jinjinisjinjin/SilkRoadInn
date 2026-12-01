import { createHash } from 'node:crypto';

export const MAX_BODY_BYTES = 2 * 1024 * 1024;
export function failure(code, status = 400) {
  return Object.assign(new Error(code), { code, status });
}
export function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}
export function hash(value) { return createHash('sha256').update(value).digest('hex'); }
export function normalizeOperation(body, inspectSnapshot) {
  if (!body || Array.isArray(body) || typeof body !== 'object'
    || body.schemaVersion !== 1 || !Number.isSafeInteger(body.baseRevision) || body.baseRevision < 0
    || body.baseRevision >= Number.MAX_SAFE_INTEGER
    || typeof body.operationId !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(body.operationId)
    || typeof body.clientVersion !== 'string' || !body.clientVersion.trim() || body.clientVersion.length > 100
    || Object.keys(body).some(key => !['schemaVersion', 'baseRevision', 'operationId', 'clientVersion', 'payload'].includes(key))) {
    throw failure('INVALID_OPERATION');
  }
  const serialized = JSON.stringify(body.payload);
  if (!serialized || Buffer.byteLength(serialized) > MAX_BODY_BYTES) throw failure('INVALID_SNAPSHOT');
  const snapshot = inspectSnapshot(serialized);
  if (!snapshot?.data) throw failure('INVALID_SNAPSHOT');
  return { schemaVersion: 1, baseRevision: body.baseRevision, operationId: body.operationId,
    clientVersion: body.clientVersion, payload: snapshot.data };
}

// The repository's callback and both writes must commit in ONE transaction.
// An immutable operation record is also the retained historical snapshot.
export function createSaveService({ repository, inspectSnapshot, now = () => new Date() }) {
  if (!repository?.transaction || !repository.read || typeof inspectSnapshot !== 'function') throw failure('CONFIG_REQUIRED', 500);
  function owner(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > 200) throw failure('AUTH_REQUIRED', 401);
    return hash(value);
  }
  return Object.freeze({
    async read(accountId) {
      const result = await repository.read(owner(accountId));
      if (!result) return null;
      if (result.schemaVersion !== 1 || !Number.isSafeInteger(result.revision) || result.revision < 1
        || typeof result.updatedAt !== 'string' || !Number.isFinite(Date.parse(result.updatedAt))
        || !inspectSnapshot(JSON.stringify(result.payload))?.data) throw failure('STORED_SAVE_UNREADABLE', 503);
      return result;
    },
    async write(accountId, body) {
      const accountKey = owner(accountId), operation = normalizeOperation(body, inspectSnapshot);
      const operationKey = hash(`${accountKey}\n${operation.operationId}`);
      const fingerprint = hash(canonical(operation));
      return repository.transaction(accountKey, operationKey, async tx => {
        const previous = await tx.readOperation();
        if (previous) {
          if (previous.fingerprint !== fingerprint) throw failure('OPERATION_ID_REUSED', 422);
          return previous.response;
        }
        const current = await tx.readSave();
        if (current && (!Number.isSafeInteger(current.revision) || current.revision < 1
          || !inspectSnapshot(JSON.stringify(current.payload))?.data)) throw failure('STORED_SAVE_UNREADABLE', 503);
        if ((current?.revision ?? 0) !== operation.baseRevision) throw failure('CLOUD_CONFLICT', 409);
        const response = { schemaVersion: 1, revision: operation.baseRevision + 1,
          updatedAt: now().toISOString(), clientVersion: operation.clientVersion, payload: operation.payload };
        await tx.writeSave(response);
        await tx.writeOperation({ fingerprint, response });
        return response;
      });
    },
  });
}
