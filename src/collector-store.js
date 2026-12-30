// O índice de pendências é atualizado na mesma transação que o histórico.
export function createCollectorStore(name = 'wms-coletor-v1') {
  let connection;
  function open() {
    if (!connection) {
      connection = new Promise((resolve, reject) => {
        const request = indexedDB.open(name, 1);
        request.onupgradeneeded = () => {
          const records = request.result.createObjectStore('history', {keyPath:['scope','id']});
          records.createIndex('queue', ['scope','pending','at']);
          const images = request.result.createObjectStore('photos', {keyPath:['scope','key']});
          images.createIndex('age', 'at');
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          db.onversionchange = () => { db.close(); connection = null; };
          db.onclose = () => { connection = null; };
          resolve(db);
        };
      }).catch(error => { connection = null; throw error; });
    }
    return connection;
  }
  async function transact(table, write, run) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(table, write ? 'readwrite' : 'readonly');
      let request;
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(tx.error || new Error('Gravação interrompida'));
      try { request = run(tx.objectStore(table)); }
      catch (error) { tx.abort(); reject(error); }
    });
  }
  function range(scope, pending) {
    return globalThis.IDBKeyRange.bound([scope,pending,0], [scope,pending,Number.MAX_SAFE_INTEGER]);
  }
  function trim(index, filter, limit) {
    const count = index.count(filter);
    count.onsuccess = () => {
      let extra = count.result - limit;
      if (extra <= 0) return;
      const cursor = index.openCursor(filter);
      cursor.onsuccess = () => {
        if (!cursor.result) return;
        cursor.result.delete();
        if (--extra > 0) cursor.result.continue();
      };
    };
  }
  return {
    count: scope => transact('history', false, s => s.index('queue').count(range(scope,1))),
    batch: scope => transact('history', false, s => s.index('queue').getAll(range(scope,1),50)),
    read: (scope,id) => transact('history', false, s => s.get([scope,id])),
    append(scope, items, pending = true) {
      return transact('history', true, s => {
        for (const item of items) {
          if (!item.id || !scope) throw new Error('Identificação ausente');
          s.add({scope, id:item.id, item, pending:Number(pending), at:Date.now()});
        }
        if (!pending) trim(s.index('queue'),range(scope,0),5000);
      });
    },
    confirm(scope, rows) {
      return transact('history', true, s => {
        for (const row of rows) {
          if (row.scope !== scope) throw new Error('Estoque ou operador diferente');
          s.put({...row, pending:0});
        }
        trim(s.index('queue'),range(scope,0),5000);
      });
    },
    photo: (scope,key) => transact('photos', false, s => s.get([scope,key])),
    savePhoto(scope,key,value) {
      return transact('photos', true, s => {
        s.put({scope,key,...value,at:Date.now()});
        trim(s.index('age'),undefined,300);
      });
    },
    forget: (scope,key) => transact('photos', true, s => s.delete([scope,key]))
  };
}
