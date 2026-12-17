export function replenishmentOutboxScope(userId, warehouse) {
  return JSON.stringify([userId, warehouse]);
}

export function createReplenishmentOutbox(indexedDB) {
  let opening;
  function open() {
    if (!opening) opening = new Promise((resolve, reject) => {
      const request = indexedDB.open("wms-replenishment-outbox", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("orders", { keyPath: "key" }).createIndex("scope", "scope");
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); opening = undefined; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("Armazenamento de envios ocupado por outra aba."));
    }).catch(error => { opening = undefined; throw error; });
    return opening;
  }

  async function operation(mode, run) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("orders", mode);
      const request = run(tx.objectStore("orders"));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || new Error("Operação de armazenamento interrompida."));
    });
  }

  const key = (scope, id) => JSON.stringify([scope, id]);
  return {
    list: scope => operation("readonly", store => store.index("scope").getAll(scope)),
    read: (scope, id) => operation("readonly", store => store.get(key(scope, id))),
    put: (scope, row) => operation("readwrite", store => store.put({ ...row, scope, key: key(scope, row.id) })),
    remove: (scope, id) => operation("readwrite", store => store.delete(key(scope, id)))
  };
}

export async function sendPendingReplenishment(outbox, scope, row, send) {
  const saved = await send({ ...row.data, idempotencyKey: row.id, clientActionId: row.id, requireIdempotency: true });
  if (saved) await outbox.remove(scope, row.id);
  return saved;
}
