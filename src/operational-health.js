export const MONITOR_RELEASE = "queue-authoritative-sync-2026-12-24";
export const HEARTBEAT_MS = 180000;

export function getMonitorDeviceId(storage, createId) {
  const key = "wms-operational-device-id-v1";
  const valid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value || "");
  try {
    const old = storage.getItem(key);
    if (valid(old)) return old;
    const id = createId();
    if (!valid(id)) return null;
    storage.setItem(key, id);
    return id;
  } catch { return null; }
}

export function monitorDeviceState(device) {
  if (device.contact === "absent") return { label: "Sem contato recente", level: "warning" };
  if (device.contact === "delayed") return { label: "Contato atrasado", level: "warning" };
  if (device.contact !== "recent") return { label: "Desconhecido", level: "muted" };
  if (device.queue_state === "confirmed") return { label: "Fila confirmada", level: "ok" };
  if (device.queue_state === "not_loaded") return { label: "Conectado · fila não consultada", level: "muted" };
  return { label: "Fila sem confirmação", level: "warning" };
}

export function createDeviceHeartbeat({send, context, now = Date.now, interval = HEARTBEAT_MS}) {
  let lastAttempt = -Infinity, lastScope = "", inFlight = false;
  return async function tick() {
    const data = context();
    if (!data || inFlight) return false;
    const scope = JSON.stringify([data.user_id,data.warehouse_code,data.device_id]);
    if (scope === lastScope && now() - lastAttempt < interval) return false;
    lastAttempt = now(); lastScope = scope; inFlight = true;
    try { await send(data); return true; }
    catch { return false; }
    finally { inFlight = false; }
  };
}
