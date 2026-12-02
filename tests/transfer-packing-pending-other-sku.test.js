import test from 'node:test';
import assert from 'node:assert/strict';
import {createPackingGateway} from '../src/transfer-packing-api.js';

test('pending SKU does not block another SKU and remains available for reconciliation',async()=>{
 const values=new Map();
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 let uuid=0;const writes=[];
 const client={rpc:async(name,payload)=>{
  assert.equal(name,'apply_wms_packing_action');writes.push(payload);
  return payload.p_item_id==='item-A'
   ? {status:504,error:{message:'Gateway Timeout'}}
   : {data:{event:{id:'evt-B'},item:{id:'item-B'}}};
 }};
 const gw=createPackingGateway({client,storage,scope:()=> 'user:VDCG:transfer-1',uuid:()=> 'id-'+(++uuid)});
 const action={operation:'QUANTIDADE_MANUAL',quantity:3};
 await assert.rejects(gw.perform({transferId:'transfer-1',itemId:'item-A',warehouse:'VDCG',revision:0,action}),/Gateway Timeout/);
 const pendingA=gw.pendingForItem('item-A');
 assert.equal(pendingA.p_action_id,'id-1');
 const result=await gw.perform({transferId:'transfer-1',itemId:'item-B',warehouse:'VDCG',revision:0,action});
 assert.equal(result.data.item.id,'item-B');
 assert.equal(gw.pendingForItem('item-B'),null);
 assert.equal(gw.pendingForItem('item-A').p_action_id,pendingA.p_action_id);
 assert.equal(gw.pending().p_action_id,pendingA.p_action_id);
 assert.equal(writes.length,2);
});
