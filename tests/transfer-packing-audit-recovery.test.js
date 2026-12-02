import test from 'node:test';
import assert from 'node:assert/strict';
import {createPackingGateway} from '../src/transfer-packing-api.js';
const memory=()=>{const map=new Map();return {getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};};
function chain(table,row){
 let conditions={};
 const q={select(){return q},eq(k,v){conditions[k]=v;return q},async maybeSingle(){return {data:table==='wms_transfer_events'&&row?.event?row.event:table==='wms_transfers'?row?.transfer:table==='wms_transfer_items'?row?.item:null,error:null}}};
 return q;
}
const req={transferId:'trf-vdar',itemId:'sku-85308',warehouse:'VDCG',revision:1,action:{operation:'QUANTIDADE_MANUAL',quantity:5,code_method:'MANUAL'}};
test('a committed operation is recovered from audit history after a 504 without a second write',async()=>{
 const saved=memory();let writes=0;let row=null;
 const client={rpc:async(_name,payload)=>{
  writes++;
  row={event:{id:'pack-1',payload:{request:payload.p_action,requested_item_id:payload.p_item_id},action_id:payload.p_action_id},transfer:{id:'trf-vdar'},item:{id:'sku-85308',quantidade_lacrada:5}};
  return {status:504,error:{message:'Gateway timeout'}};
 },from:table=>chain(table,row)};
 const gateway=createPackingGateway({client,storage:saved,scope:()=> 'user:VDCG:trf-vdar',uuid:()=> 'uuid-1'});
 const result=await gateway.perform(req);
 assert.equal(result.recoveredFromHistory,true);
 assert.equal(result.data.item.quantidade_lacrada,5);
 assert.equal(gateway.pending(),null);
 assert.equal(writes,1);
});
test('a retry verifies existing event without calling the RPC',async()=>{
 const saved=memory();let writes=0;let lookup=null;
 const client={rpc:async(_name,payload)=>{writes++;return {status:504,error:{message:'Gateway timeout'}};},from:table=>chain(table,lookup)};
 const gateway=createPackingGateway({client,storage:saved,scope:()=> 'user:VDCG:trf-vdar',uuid:()=> 'uuid-2'});
 await assert.rejects(gateway.perform(req),/Gateway timeout/);
 assert.equal(writes,1);
 const pending=gateway.pending();
 lookup={event:{payload:{request:pending.p_action,requested_item_id:pending.p_item_id}},transfer:{id:'trf-vdar'},item:{id:'sku-85308',quantidade_lacrada:5}};
 const recovered=await gateway.retry();
 assert.equal(recovered.recoveredFromHistory,true);
 assert.equal(writes,1);
 assert.equal(gateway.pending(),null);
});
test('mismatched audit request cannot clear pending quantity',async()=>{
 const saved=memory();let row=null;
 const client={rpc:async()=>({status:504,error:{message:'Gateway timeout'}}),from:table=>chain(table,row)};
 const gateway=createPackingGateway({client,storage:saved,scope:()=> 'user:VDCG:trf-vdar',uuid:()=> 'uuid-3'});
 await assert.rejects(gateway.perform(req),/Gateway timeout/);
 row={event:{payload:{request:{operation:'QUANTIDADE_MANUAL',quantity:50},requested_item_id:'sku-85308'}},transfer:{id:'trf-vdar'},item:{id:'sku-85308'}};
 await assert.rejects(gateway.retry(),/não corresponde/);
 assert.ok(gateway.pending());
});

test('mobile resume reconciles an acknowledged write without submitting another one',async()=>{
 const saved=memory();let writes=0;let row=null;
 const client={rpc:async()=>{writes++;return {status:504,error:{message:'Gateway timeout'}};},from:table=>chain(table,row)};
 const gw=createPackingGateway({client,storage:saved,scope:()=> 'operator:VDCG:t',uuid:()=> 'resume'});
 await assert.rejects(gw.perform(req),/Gateway timeout/);
 assert.equal(await gw.reconcile(),null);
 assert.equal(writes,1);
 const p=gw.pending();
 row={event:{payload:{request:p.p_action,requested_item_id:p.p_item_id}},transfer:{id:req.transferId},item:{id:req.itemId,quantidade_lacrada:5}};
 assert.equal((await gw.reconcile()).data.item.quantidade_lacrada,5);
 assert.equal(writes,1);assert.equal(gw.pending(),null);
});

test('retry reconciliation serializes taps and cancellation until the history check finishes',async()=>{
 const saved=memory();let writes=0,finish;
 const client={rpc:async()=>{writes++;return {status:504,error:{message:'Gateway timeout'}};},from:()=>({select(){return this},eq(){return this},maybeSingle(){return finish===undefined?Promise.resolve({data:null}):new Promise(resolve=>{finish=resolve;});}})};
 const gw=createPackingGateway({client,storage:saved,scope:()=> 'operator:VDCG:t',uuid:()=> 'double-tap'});
 await assert.rejects(gw.perform(req),/Gateway timeout/);
 finish=null;
 const reconciliation=gw.reconcile();
 assert.equal(gw.isBusy(),true);
 await assert.rejects(gw.perform(req),/Aguarde/);
 await assert.rejects(gw.retry(),/Aguarde/);
 await assert.rejects(gw.cancelPending(),/Aguarde/);
 finish({data:null});
 await reconciliation;
 assert.equal(gw.isBusy(),false);
 assert.equal(writes,1);assert.equal(gw.pending().p_action_id,'double-tap');
});

test('confirming the same SKU recovers committed history before issuing a retry',async()=>{
 const saved=memory();let writes=0,row=null;
 const client={rpc:async()=>{writes++;return {status:504,error:{message:'Gateway timeout'}};},from:table=>chain(table,row)};
 const gw=createPackingGateway({client,storage:saved,scope:()=> 'operator:VDCG:t',uuid:()=> 'same-sku'});
 await assert.rejects(gw.perform(req),/Gateway timeout/);
 const p=gw.pending();
 row={event:{payload:{request:p.p_action,requested_item_id:p.p_item_id}},transfer:{id:req.transferId},item:{id:req.itemId,quantidade_lacrada:5}};
 const result=await gw.perform({...req,action:{...req.action,quantity:10}});
 assert.equal(result.recoveredPending,true);assert.equal(result.data.item.quantidade_lacrada,5);
 assert.equal(writes,1);assert.equal(gw.pending(),null);
});
