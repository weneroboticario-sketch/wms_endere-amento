import test from "node:test";
import assert from "node:assert/strict";
import {buildWarehouseMap} from "../src/warehouse-map.js";

test("map retains empty template slots and multiple distinct SKUs at the same position", () => {
  const parse = code => {
    const parts = /^R(\d+)-RK(\d+)-L(\d+)-([A-Z]+)$/.exec(code);
    return parts ? {valid:true, code, rua:+parts[1], rack:+parts[2], linha:+parts[3], letra:parts[4]} : {valid:false};
  };
  const empty = "R01-RK02-L01-A";
  const occupied = "R01-RK10-L01-A";
  const result = buildWarehouseMap([{locationCode: empty}, {locationCode: "inválido"}], [
    {locationCode: occupied, sku:"00178"},
    {locationCode: occupied, sku:"00178"},
    {locationCode: occupied, sku:"88694"}
  ], parse, row => row.locationCode, sku => "Produto " + sku);
  assert.deepEqual(result.map(slot => slot.code), [empty, occupied]);
  assert.equal(result[0].products.size, 0);
  assert.deepEqual([...result[1].products.keys()], ["00178", "88694"]);
});
