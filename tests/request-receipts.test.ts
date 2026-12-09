import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
test('same actor/key/payload creates only one lead; different payload conflicts', async () => {
  const base = process.env.TEST_URL || 'http://127.0.0.1:3000';
  const login = await fetch(base + '/api/auth/login', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email:'rahul@telecrm.in',password:process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123'}) });
  assert.equal(login.status,200);
  const {token}=await login.json();
  const key=randomUUID(), payload={name:'Synthetic deduplication',phone:'9999999999',source:'Test'};
  const send=(body:object)=>fetch(base+'/api/leads',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(body)});
  const [a,b]=await Promise.all([send(payload),send(payload)]);
  assert.equal(a.status,200); assert.equal(b.status,200);
  const [first,second]=await Promise.all([a.json(),b.json()]);
  assert.equal(first.id,second.id); assert.ok(first.replayed || second.replayed);
  assert.equal((await send({...payload,name:'Different'})).status,409);
  const list=await fetch(base+'/api/leads',{headers:{Authorization:'Bearer '+token}});
  assert.equal(list.status,200);
  assert.equal((await list.json()).filter((row:any)=>row.id===first.id).length,1);
});
