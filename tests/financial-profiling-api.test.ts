import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

const base = process.env.TEST_URL || 'http://127.0.0.1:3000';
const password = process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123';
async function call(token:string,method:string,path:string,body?:unknown) {
  const r=await fetch(base+path,{method,headers:{Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:r.status,data:await r.json().catch(()=>null)};
}
async function login(email:string):Promise<string> {
  const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});
  assert.equal(r.status,200);
  const d=await r.json();assert.equal(typeof d.token,'string');return d.token;
}
test('DP-CRM-002-B02: scoped draft profile, protected enquiry writes and optimistic version checks',async()=>{
  const owner=await login('rahul@telecrm.in');
  const caller=await login('amit@telecrm.in');
  const it=await login('karan@telecrm.in');
  const tl=await login('priya@telecrm.in');
  const otherCaller=await login('sneha@telecrm.in');
  const foreign=await login('sameer@zenithedtech.in');
  const createdLead=await call(owner,'POST','/api/leads',{name:'Synthetic B02 '+randomUUID().slice(0,8),phone:'+9198'+String(Date.now()).slice(-8),assignedRepId:'usr-3'});
  assert.equal(createdLead.status,200);
  const leadId=createdLead.data.id;
  const path='/api/leads/'+leadId+'/financial-profile';
  const enquiries='/api/leads/'+leadId+'/loan-enquiries';
  assert.equal((await call(it,'GET',path)).status,403);
  assert.equal((await call(otherCaller,'GET',path)).status,403);
  assert.equal((await call(foreign,'GET',path)).status,404);
  assert.equal((await call(caller,'POST',path,{customerCategory:'salaried',monthlyNetIncomeMinor:123})).status,400);
  const profile=await call(caller,'POST',path,{customerCategory:'salaried',city:'Mumbai',ageYears:30});
  assert.equal(profile.status,201);
  assert.equal(profile.data.canEditFinancial,false);
  assert.equal(profile.data.informationSource,'not_recorded');
  assert.equal(profile.data.verificationStatus,'unverified');
  assert.equal(profile.data.monthlyNetIncomeMinor,undefined);
  assert.equal((await call(owner,'POST',path,{customerCategory:'salaried'})).status,409);
  assert.equal((await call(owner,'PUT',path,{version:1,ageYears:17})).status,400);
  const races=await Promise.all([call(owner,'PUT',path,{version:1,city:'Pune'}),call(owner,'PUT',path,{version:1,city:'Mumbai'})]);
  assert.deepEqual(races.map(x=>x.status).sort(),[200,409]);
  assert.equal((await call(caller,'PUT',path,{version:2,informationSource:'invalid'})).status,400);
  assert.equal((await call(owner,'PUT',path,{version:2,verificationStatus:'invalid'})).status,400);
  assert.equal((await call(caller,'PUT',path,{version:2,informationSource:'customer_reported',verificationStatus:'customer_confirmed'})).status,403);
  const recorded=await call(caller,'PUT',path,{version:2,informationSource:'customer_reported'});
  assert.equal(recorded.status,200);
  assert.equal(recorded.data.verificationStatus,'unverified');
  const confirmed=await call(owner,'PUT',path,{version:3,verificationStatus:'customer_confirmed'});
  assert.equal(confirmed.status,200);
  assert.equal(confirmed.data.verificationStatus,'customer_confirmed');
  const reread=await call(owner,'GET',path);
  assert.equal(reread.data.informationSource,'customer_reported');
  assert.equal(reread.data.verificationStatus,'customer_confirmed');
  const edited=await call(caller,'PUT',path,{version:4,city:'Thane'});
  assert.equal(edited.status,200);
  assert.equal(edited.data.verificationStatus,'unverified');
  assert.equal((await call(foreign,'PUT',path,{version:5,informationSource:'staff_entered'})).status,404);
  assert.equal((await call(caller,'POST',enquiries,{})).status,403);
  assert.equal((await call(tl,'POST',enquiries,{})).status,403);
  const create=await call(owner,'POST','/api/loan-products',{code:'B02_'+randomUUID().slice(0,8).toUpperCase(),name:'Synthetic B02 product',category:'car_loan',minAmountMinor:100,maxAmountMinor:100000000,minTenureMonths:1,maxTenureMonths:84});
  assert.equal(create.status,201);
  const product=create.data.product ?? create.data;
  const active=await call(owner,'POST','/api/loan-products/'+product.id+'/activate',{version:product.version});
  assert.equal(active.status,200);
  const current=active.data.product ?? active.data;
  const payload={loanProductId:product.id,policyRevisionId:current.currentRevisionId,requestedAmountMinor:10000001,requestedTenureMonths:24,purposeNotes:'Synthetic customer request'};
  assert.equal((await call(owner,'POST',enquiries,{...payload,policyRevisionId:'nonexistent'})).status,404);
  assert.equal((await call(owner,'POST',enquiries,{...payload,requestedAmountMinor:1.5})).status,400);
  const one=await call(owner,'POST',enquiries,payload);
  assert.equal(one.status,201);
  const two=await call(owner,'POST',enquiries,payload);
  assert.equal(two.status,201);
  assert.notEqual(one.data.id,two.data.id);
  const detail=enquiries+'/'+one.data.id;
  assert.equal((await call(caller,'PUT',detail,{version:1,requestedAmountMinor:1})).status,403);
  assert.equal((await call(owner,'PUT',detail,{version:1,policyRevisionId:'other'})).status,400);
  const updated=await call(owner,'PUT',detail,{version:1,requestedAmountMinor:10000002});
  assert.equal(updated.status,200);assert.equal(updated.data.requestedAmountMinor,10000002);
  assert.equal(updated.data.policyRevisionId,payload.policyRevisionId);
  assert.equal((await call(owner,'PUT',detail,{version:1,requestedAmountMinor:10000003})).status,409);
  assert.equal((await call(owner,'GET',enquiries)).data.enquiries.length,2);
  assert.equal((await call(otherCaller,'GET',detail)).status,403);
  assert.equal((await call(foreign,'GET',detail)).status,404);
  const settings=await call(owner,'GET','/api/settings');
  assert.equal(settings.status,200);
  const original=settings.data.rolePermissions;
  try {
    const granted=original.map((r: {role:string;actions:string[]})=>r.role==='tl'?{...r,actions:[...new Set([...r.actions,'financial:edit'])]}:r);
    assert.equal((await call(owner,'PUT','/api/settings/roles',{rolePermissions:granted})).status,200);
    const delegated=await call(tl,'PUT',detail,{version:2,requestedAmountMinor:10000004});
    assert.equal(delegated.status,200);
    assert.equal(delegated.data.version,3);
  } finally {
    assert.equal((await call(owner,'PUT','/api/settings/roles',{rolePermissions:original})).status,200);
  }
  assert.equal((await call(tl,'PUT',detail,{version:3,requestedAmountMinor:10000005})).status,403);
});
