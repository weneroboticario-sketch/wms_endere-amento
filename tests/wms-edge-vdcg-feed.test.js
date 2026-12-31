import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { createVdcgFeedHandler } from "../supabase/functions/wms-edge-vdcg-feed/handler.mjs";

test("VDCG feed publishes scoped changes and preserves sequence across pages", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create table public.wms_stock_positions (
        id text primary key, warehouse_code text, source_type text, active boolean,
        archived boolean not null default false,
        codigo_material text default 'SKU-FICTICIO', nome_material text default 'Teste',
        codigo_endereco text default 'R01', total_fisico numeric default 1,
        total_alocado numeric default 0, total_disponivel numeric default 1,
        updated_at timestamptz default now(), created_at timestamptz default now(),
        estacao text, rack text, linha text, coluna text, batch_id text,
        last_seen_batch_id text, is_sellable boolean default true
      );
      insert into public.wms_stock_positions(id, warehouse_code, source_type, active) values
        ('a','VDCG','CAPTACAO',true), ('b','VDCG','LOJA',true),
        ('c','OUTRA','CAPTACAO',true), ('d','VDCG','CAPTACAO',false);
    `);
    await db.exec(await readFile(new URL(
      "../supabase/migrations/20261231160000_wms_edge_vdcg_positions_feed.sql", import.meta.url), "utf8"));
    await db.exec("select private.wms_edge_vdcg_publish_positions()");
    await assert.rejects(db.exec("set role anon; select * from public.wms_edge_vdcg_positions_page(0, 10)"),
      /permission denied/);
    await db.exec("reset role");

    const token = "9".repeat(64);
    const handle = createVdcgFeedHandler({
      url: "https://bzqulgdtfpcmkyaldssy.supabase.co", serviceKey: "synthetic",
      tokenHash: createHash("sha256").update(token).digest("hex"),
      request: async (url) => {
        const { rows } = await db.query("select * from public.wms_edge_vdcg_positions_page($1, $2)",
          [url.searchParams.get("p_after"), url.searchParams.get("p_limit")]);
        return Response.json(rows.map((row) => ({ ...row, sequence: Number(row.sequence) })));
      }
    });
    const read = (after, warehouse = "VDCG", headers = { Authorization: "Bearer " + token }) =>
      handle(new Request(`https://example.test/?after=${after}&limit=1&warehouse=${warehouse}`, { headers }));
    assert.equal((await read(0, "VDCG", {})).status, 401);
    assert.equal((await read(0, "OUTRA")).status, 400);
    assert.deepEqual((await (await read(0)).json()).events.map(({ id }) => id), ["a"]);

    await db.exec(`
      update public.wms_stock_positions set updated_at = now() where id = 'a';
      update public.wms_stock_positions set total_fisico = 3 where id in ('a', 'b', 'c');
      update public.wms_stock_positions set active = true where id = 'd';
      select private.wms_edge_vdcg_publish_positions();
    `);
    const first = await (await read(1)).json();
    assert.equal(first.more, true);
    assert.deepEqual(first.events.map(({ id, sequence }) => [id, sequence]), [["a", 2]]);
    assert.equal(first.events[0].row.total_fisico, 3);
    const second = await (await read(2)).json();
    assert.deepEqual(second.events.map(({ id, sequence }) => [id, sequence]), [["d", 3]]);
    assert.equal(second.more, false);

    await db.exec("update public.wms_stock_positions set archived = true where id = 'd'");
    await db.exec("select private.wms_edge_vdcg_publish_positions()");
    assert.deepEqual((await (await read(3)).json()).events,
      [{ warehouse: "VDCG", id: "d", sequence: 4, operation: "delete", row: null }]);
  } finally {
    await db.close();
  }
});
