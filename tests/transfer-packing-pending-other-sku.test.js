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

test('a rejected SKU never discards the unresolved UUID of another SKU',async()=>{
 const values=new Map();
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 let uuid=0;const writes=[];
 const gw=createPackingGateway({storage,scope:()=> 'op:VDCG:t',uuid:()=> 'id-'+(++uuid),
  client:{rpc:async(_name,request)=>{
   writes.push(request);
   return request.p_item_id==='A'&&writes.length===1
    ? {status:504,error:{message:'Gateway Timeout'}}
    : request.p_item_id==='B'
      ? {error:{code:'40001',message:'Revision conflict'}}
      : {data:{item:{id:'A'}}};
  }}
 });
 const args={transferId:'t',warehouse:'VDCG',revision:0,action:{operation:'QUANTIDADE_MANUAL',quantity:2}};
 await assert.rejects(gw.perform({...args,itemId:'A'}),/Gateway Timeout/);
 await assert.rejects(gw.perform({...args,itemId:'B'}),/Revision conflict/);
 assert.equal(gw.pendingForItem('B'),null);
 assert.equal(gw.pendingForItem('A').p_action_id,'id-1');
 await gw.retry();
 assert.equal(writes[2].p_action_id,'id-1');
 assert.equal(gw.pending(),null);
});

test('a concurrent click does not create a phantom pending request',async()=>{
 const values=new Map();
 const storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 let finish,uuid=0;
 const gw=createPackingGateway({storage,scope:()=> 'op:VDCG:t',uuid:()=> 'id-'+(++uuid),
  client:{rpc:()=>new Promise(resolve=>{finish=resolve})}});
 const args={transferId:'t',warehouse:'VDCG',revision:0,action:{operation:'QUANTIDADE_MANUAL',quantity:2}};
 const first=gw.perform({...args,itemId:'A'});
 await assert.rejects(gw.perform({...args,itemId:'B'}),/Aguarde/);
 assert.equal(gw.pendingForItem('B'),null);
 finish({data:{item:{id:'A'}}});
 await first;
 assert.equal(gw.pending(),null);
});
