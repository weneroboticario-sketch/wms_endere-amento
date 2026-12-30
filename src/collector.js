import {createCollectorStore} from './collector-store.js';

export const enabled = import.meta.env?.VITE_WMS_COLETOR_LOCAL === 'true';
const labels = {offline:'☁ Offline', pending:'◷ Pendente', sending:'↻ Sincronizando', done:'✓ Sincronizado'};
export function statusText(online, sending, count) {
  const state = !online ? 'offline' : sending ? 'sending' : count ? 'pending' : 'done';
  return `${labels[state]} · ${count} ${count === 1 ? 'pendente' : 'pendentes'}`;
}

export function createCollector({scope, online, send, report, store = createCollectorStore()}) {
  let running = false, timer, failures = 0, dirty = false;
  const failedScopes = new Set();
  function schedule(ms) {
    clearTimeout(timer);
    timer = setTimeout(sync, ms);
  }
  async function refresh() {
    const key = scope();
    if (!key) return report('');
    try {
      const count = await store.count(key);
      if (key === scope()) report(failedScopes.has(key)
        ? `⚠ Falha ao registrar leitura · ${count} na fila`
        : statusText(online(), running && count > 0, count));
    } catch { if (scope() === key) report('⚠ Histórico local indisponível'); }
  }
  async function sync() {
    clearTimeout(timer);
    timer = undefined;
    if (running) { dirty = true; return; }
    const key = scope();
    if (!key || !online()) return refresh();
    running = true;
    try {
      for (;;) {
        const rows = await store.batch(key);
        if (!rows.length || key !== scope() || !online()) break;
        await refresh();
        if (key !== scope() || !online()) break;
        // Somente histórico. Nunca repetir uma movimentação ou exclusão de endereço.
        await send(rows.map(row => row.item), key);
        await store.confirm(key, rows);
        if (rows.length < 50) break;
      }
      failures = 0;
    } catch { failures++; }
    finally {
      running = false;
      if (dirty || (failures && online() && scope())) schedule(dirty ? 250 : Math.min(300000, 5000 * 2 ** Math.min(failures-1,6)));
      dirty = false;
      await refresh();
    }
  }
  async function record(items, pending = true, key = scope()) {
    if (!key) return false;
    try {
      await store.append(key,items,pending);
      if (pending && online() && key === scope() && !timer) schedule(750);
      await refresh();
      return true;
    } catch {
      failedScopes.add(key);
      await refresh();
      return false;
    }
  }
  return {record, sync, refresh, store, scope};
}

export function mountCollector(options) {
  const node = document.createElement('div');
  node.setAttribute('role','status');
  node.setAttribute('aria-live','polite');
  node.style.cssText='padding:10px 12px;background:#102634;color:white;border-radius:8px;font:600 14px/1.5 system-ui;margin-bottom:12px;overflow-wrap:anywhere';
  node.hidden = true;
  document.querySelector('.content').prepend(node);
  const collector = createCollector({...options,report(text) {
    node.hidden = !text;
    node.textContent = text ? `Bipagens: ${text}` : '';
  }});
  window.addEventListener('online', collector.sync);
  window.addEventListener('offline', collector.refresh);
  window.addEventListener('pageshow', collector.sync);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void collector.sync(); });
  let last;
  function update() {
    const key = options.scope();
    if (key !== last) { last = key; node.hidden = true; void collector.sync(); }
  }
  new window.MutationObserver(update).observe(document.body,{attributes:true,attributeFilter:['class']});
  update();
  return {...collector,update};
}
