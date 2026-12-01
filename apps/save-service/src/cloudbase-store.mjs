// Supports the document database API, including PostgreSQL with pgdoc enabled.
// Both collections must deny all direct client reads and writes. Only this
// server-side service may access them. No collection is auto-created here.
export function createCloudBaseRepository(db, { saves = 'sri_game_saves_v1', operations = 'sri_save_operations_v1' } = {}) {
  async function readDocument(collection, id) {
    const result = await collection.doc(id).get();
    if (!result || result.code || !Object.hasOwn(result, 'data')) throw new Error('INVALID_DATABASE_RESPONSE');
    // Node SDK 4 returns an array outside a transaction, and one document (or
    // null) inside a transaction. Treat neither SDK errors nor corrupt rows as
    // an empty account: that would let a first write replace existing data.
    const document = Array.isArray(result.data) ? result.data[0] ?? null : result.data;
    if (document === null) return null;
    if (typeof document !== 'object' || !Object.hasOwn(document, 'value') || document.value === null) throw new Error('INVALID_DATABASE_RESPONSE');
    return document.value;
  }
  return Object.freeze({
    read: accountKey => readDocument(db.collection(saves), accountKey),
    transaction(accountKey, operationKey, callback) {
      return db.runTransaction(async tx => callback({
        readSave: () => readDocument(tx.collection(saves), accountKey),
        readOperation: () => readDocument(tx.collection(operations), operationKey),
        writeSave: value => tx.collection(saves).doc(accountKey).set({ value }),
        writeOperation: value => tx.collection(operations).doc(operationKey).set({ value }),
      }));
    },
  });
}
