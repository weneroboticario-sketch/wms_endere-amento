import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const migration=()=>readFile(new URL("../supabase/proposals/wms_anon_task_rpc_guard.sql",import.meta.url),"utf8");
test("security patch is confined to named public task RPCs",async()=>{
 const sql=await migration();
 assert.match(sql,/FROM PUBLIC, anon/);
 assert.match(sql,/TO authenticated/);
 assert.match(sql,/prosecdef/);
 assert.match(sql,/wms_perfil/);
 assert.doesNotMatch(sql,/DELETE FROM|TRUNCATE|DROP TABLE|GRANT EXECUTE ON FUNCTION .* TO anon/i);
 assert.doesNotMatch(sql,/\'wms_resolve_login_email\'/);
});
