import test from "node:test";
import assert from "node:assert/strict";
import { formatIntelligenceQuantity, normalizedIntelligenceSku } from "../src/product-intelligence.js";
test("unknown balance never becomes zero",()=>{assert.equal(formatIntelligenceQuantity(null),"Não confirmado");assert.equal(formatIntelligenceQuantity(""),"Não confirmado");assert.equal(formatIntelligenceQuantity(0),"0");assert.equal(formatIntelligenceQuantity("10.73"),"10,73");});
test("numeric SKU padding preserves long codes and leading zero",()=>{assert.equal(normalizedIntelligenceSku("9593"),"09593");assert.equal(normalizedIntelligenceSku("09593"),"09593");assert.equal(normalizedIntelligenceSku("10000722"),"10000722");assert.equal(normalizedIntelligenceSku("ABC"),"ABC");});
