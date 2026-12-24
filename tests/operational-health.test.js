import test from "node:test";
import assert from "node:assert/strict";
import { getMonitorDeviceId, monitorDeviceState, createDeviceHeartbeat, HEARTBEAT_MS } from "../src/operational-health.js";
import { readFileSync } from "node:fs";
const id="12345678-1234-1234-1234-123456789abc";
test("device identity stable per browser and remains off if storage is unavailable",()=>{
  const map=new Map(), storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
  assert.equal(getMonitorDeviceId(storage,()=>id),id);
  assert.equal(getMonitorDeviceId(storage,()=>{throw Error("should reuse")}),id);
  assert.equal(getMonitorDeviceId({getItem(){throw Error("disabled")}},()=>id),null);
});
test("recent communication is distinct from confirmed queue and inactive contact",()=>{
  assert.equal(monitorDeviceState({contact:"recent",queue_state:"confirmed"}).level,"ok");
  assert.equal(monitorDeviceState({contact:"recent",queue_state:"not_loaded"}).level,"muted");
  assert.equal(monitorDeviceState({contact:"recent",queue_state:"reconnecting"}).level,"warning");
  assert.equal(monitorDeviceState({contact:"absent",queue_state:"confirmed"}).label,"Sem contato recente");
});
test("heartbeats are throttled, scoped and do not retry failures rapidly",async()=>{
  let clock=0, sent=0, context={user_id:"a",warehouse_code:"X",device_id:id};
  const tick=createDeviceHeartbeat({now:()=>clock,context:()=>context,send:async()=>{sent++; if(sent===2)throw Error("network") }});
  assert.equal(await tick(),true);
  assert.equal(await tick(),false);
  clock+=HEARTBEAT_MS;
  assert.equal(await tick(),false);
  assert.equal(await tick(),false);
  context={...context,warehouse_code:"Y"};
  assert.equal(await tick(),true);
  context=null; clock+=HEARTBEAT_MS;
  assert.equal(await tick(),false);
  assert.equal(sent,3);
});
test("audit is read only, RPC invoker, monitor only administrator and isolates warehouses",()=>{
  const sql=readFileSync(new URL("../supabase/migrations/20261224134742_wms_operational_health_monitor.sql",import.meta.url),"utf8");
  assert.match(sql,/returns jsonb language plpgsql stable security invoker/);
  assert.match(sql,/private.current_wms_role\(\) is distinct from 'ADMINISTRADOR'/);
  assert.match(sql,/export_batch_id is null and exported_at is null/);
  assert.match(sql,/alter table public.wms_device_health enable row level security/);
  assert.match(sql,/user_id=\(select private.current_wms_profile_id\(\)\)/);
  assert.doesNotMatch(sql,/update public\.wms_replenishment_requests|delete from public\.wms_stock_positions/i);
});