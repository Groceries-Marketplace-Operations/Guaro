import { once } from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { createPromoServer } from '../src/server.mjs';
import { prepareDestinations, resolveTokens } from '../src/store-access.mjs';

const accountId = 'Shared';
const brands = [{ brandId: '100', brandName: 'A' }, { brandId: '101', brandName: 'B' }];
const csv = code => Buffer.from('shopid|activityid|activityname|startdate|enddate|activitttype|skuid|discountamount|discountpercentage|mxn_n|mxn_m|bxgy_x|bxgy_y|activityaction\n'
  + code + '|12345|Oferta|2026-12-01 00:00:00|2026-12-31 23:59:59|2|7500000000001||20|||||1\n');
const shops = ['86','12','75','76','77','152'].map((code, i) => ({
  ...brands[0], appShopId: code, name: 'Tienda ' + code, shopId: '576460800000000000' + i,
}));
const token = shop => 'token-test-' + shop.appShopId;
const authError = 'DiDi no encontró autorización (errno=10101).';

async function setup(t, failed, count = shops.length) {
  const auditRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'promo-isolation-'));
  const stores = [...shops.slice(0,count), { ...brands[1], appShopId:'99', shopId:'5764608000000000999', name:'Ajena' }];
  const files = stores.map(s => ({
    sourceShopId: s.appShopId, name:'promocionesdidi_' + s.appShopId + '_20261217120000.csv',
    modifiedAt:'2026-12-17T12:00:00Z', size:csv(s.appShopId).length, loadable:true,
  }));
  const auth = [], sent = [], queries = [];
  const provider = {
    configured: true, authConfigured: true,
    async listPromotionAccounts() { return [{id:accountId,name:accountId,brands,stores}]; },
    async listFiles() { return files; },
    async download(fileName) {
      const file = files.find(f => f.name === fileName);
      return {fileName, buffer:csv(file.sourceShopId)};
    },
    async getAuthTokenResults(selection) {
      const tokens = new Map(), errors = new Map();
      for (const s of selection) {
        auth.push(s.appShopId);
        if (failed.includes(s.appShopId)) errors.set(s.id, authError);
        else tokens.set(s.id,token(s));
      }
      await sleep(12);
      return { tokens, errors };
    },
  };
  const server = createPromoServer({ auditRoot, sorianaSftp:provider, apiUrl:'https://example.test/promos',
    async fetchImpl(url, options) {
      const body = JSON.parse(options.body);
      const code = body.auth_token.slice('token-test-'.length);
      if (url.endsWith('getGroceryPromoTaskInfo')) {
        queries.push(code);
        return Response.json({errno:0, data:{details:[]}});
      }
      sent.push(code);
      if (code === '75') return Response.json({errno:2222});
      if (code === '76') throw new Error('connection lost');
      return new Response('{"errno":0,"data":{"taskID":5764700000000000001}}');
    },
  });
  server.listen(0, '127.0.0.1');
  await once(server,'listening');
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await fs.rm(auditRoot, {recursive:true,force:true});
  });
  const api = async (route, body) => {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + route,
      body && { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body) });
    const data = await response.json();
    return { data, status:response.status };
  };
  const { data } = await api('config');
  async function preview() {
    const {data:file} = await api('sftp-files/load', {accountId, brandIds:['100'], fileName:files[0].name});
    const p = await api('preview', {sessionId:file.sessionId, sftpAccountId:accountId, brandIds:['100'],
      destinationMode:'all',activityIds:['12345'],types:[2]});
    assert.equal(p.status, 200, p.data.error);
    assert.equal(p.data.destinationCount,count);
    return p.data;
  }
  return {api, auth, sent, queries, preview, stores:data.stores.filter(s=>s.brandId==='100')};
}

test('mixed send skips multiple 10101s, continues after rejection and lost response, no duplicates', async t => {
  const {api,auth,sent,preview} = await setup(t,['86','12']);
  const {previewId,auditDirectory} = await preview();
  const responses = await Promise.all([api('send',{previewId}), api('send',{previewId})]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,400]);
  const result = responses.find(r=>r.status===200).data;
  assert.deepEqual(auth.sort(),shops.map(s=>s.appShopId).sort());
  assert.deepEqual(sent.sort(),['152','75','76','77']);
  assert.equal(result.skippedStores,2);
  assert.equal(result.skippedBatches,2);
  assert.equal(result.skippedAuthentication,2);
  assert.equal(result.acceptedBatches,2);
  assert.equal(result.rejectedBatches,1);
  assert.equal(result.unknownBatches,1);
  assert.equal(result.stopped,false);
  assert.deepEqual(result.authenticationFailures.map(e=>e.errno),[10101,10101]);
  assert.equal(result.results.find(r=>r.status==='accepted').response.data.taskID,'5764700000000000001');
  const logs = await Promise.all(['manifest.json','eventos.jsonl','result.json'].map(f=>fs.readFile(path.join(auditDirectory,f),'utf8')));
  assert.equal(JSON.parse(logs[0]).status,'send_completed_with_incidents');
  assert.equal(logs.join('').includes('token-test-'),false);
  assert.match(logs[1],/10101/);
  assert.equal((await api('send',{previewId})).status,400);
  assert.equal(sent.length,4);
});

test('all destinations fail auth: no POST, no phantom task, failure recorded for every store', async t => {
  const {api,sent,preview} = await setup(t,['86','12'],2);
  const {previewId,auditDirectory} = await preview();
  const {data:result,status} = await api('send',{previewId});
  assert.equal(status,200);
  assert.deepEqual(result.results,[]);
  assert.equal(result.skippedBatches,2);
  assert.equal(result.storeFailures.length,2);
  assert.equal(result.acceptedBatches,0);
  assert.deepEqual(sent,[]);
  const manifest = JSON.parse(await fs.readFile(path.join(auditDirectory,'manifest.json'),'utf8'));
  assert.equal(manifest.status,'send_not_sent');
  assert.equal(manifest.sendStartedAt,undefined);
});

test('per-store SFTP operation isolates auth failures too, without crossing brand boundaries', async t => {
  const {api,auth,sent} = await setup(t,['86','12']);
  const {data:p} = await api('sftp-automation/preview', {accountId,brandIds:['100'],fileMode:'latest',types:[2],
    newActivityId:'67890',updateDates:false,writeSftp:false,sendApi:true});
  assert.ok(p.previewId,p.error);
  const {data,status} = await api('sftp-automation/execute',{previewId:p.previewId,confirmed:true});
  assert.equal(status,200,data.error);
  assert.equal(data.api.skippedStores,2);
  assert.equal(data.api.skippedAuthentication,2);
  assert.equal(data.api.unknownBatches,1);
  assert.equal(data.api.rejectedBatches,1);
  assert.equal(data.api.acceptedBatches,2);
  assert.equal(auth.length,6);
  assert.deepEqual(sent.sort(),['152','75','76','77']);
});

test('both task query paths finish even if multiple stores cannot authenticate', async t => {
  const {api,stores,queries} = await setup(t,['12','86'],3);
  const tasks = stores.map((s,i)=>({storeId:s.id,taskId:'576470000000000000'+i}));
  const {data:direct} = await api('query-tasks',{tasks});
  assert.equal(direct.errors,2);
  assert.equal(direct.queried,1);
  assert.equal(direct.results.filter(r=>r.queryStatus==='authentication_error').length,2);
  const {data:job}=await api('query-tasks/jobs',{tasks});
  let snapshot=job;
  for (let i=0;i<50 && snapshot.status==='running';i++) {
    await sleep(10);
    snapshot=(await api('query-tasks/jobs/'+job.jobId)).data;
  }
  assert.equal(snapshot.status,'complete');
  assert.equal(snapshot.pending,0);
  assert.equal(snapshot.errors,2);
  assert.equal(snapshot.queried,1);
  assert.equal(snapshot.updates.filter(u=>u.queryStatus==='authentication_error').length,2);
  assert.deepEqual(queries,['75','75']);
});

test('malformed, duplicate or missing destinations only fail the affected Task ID lookups', async t => {
  const {api,stores,queries,auth} = await setup(t,[],3);
  const ok = {storeId:stores[0].id,taskId:'5764700000000000001'};
  const {data, status} = await api('query-tasks',{tasks:[
    {storeId:'missing',taskId:'1234'}, {storeId:stores[1].id,taskId:'oops'}, ok, ok,
    {storeId:stores[2].id,taskId:Number.MAX_SAFE_INTEGER + 1},
  ]});
  assert.equal(status,200);
  assert.equal(data.errors,4);
  assert.equal(data.queried,1);
  assert.equal(data.results.filter(r=>r.queryStatus==='validation_error').length,4);
  assert.deepEqual(queries,[stores[0].appShopId]);
  assert.deepEqual(auth,queries);
});

test('28 stores, 10101 on the last store: all 27 valid jobs are delivered once', async () => {
  const stores=Array.from({length:28},(_,index)=>({
    id:String(index),name:'Store '+index,appShopId:index===27?'86':String(index),
    shopId:'57647000000000000'+String(index).padStart(2,'0'),sharedAccount:true,
    authTokenEnv:'TOKEN_'+index,appItemIdType:1,
  }));
  const jobs=stores.map(store=>({store,batchNumber:1,payload:{app_item_id_type:1,promo_list:[{action:2,activity_id:'123'}]}}));
  const prepared=await prepareDestinations(stores,jobs,'',{authConfigured:true,async getAuthTokenResults(group){
    return {tokens:new Map(group.slice(0,-1).map(store=>[store.id,token(store)])),
      errors:new Map([['27',authError]])};
  }});
  assert.equal(prepared.report.skippedStores,1);
  assert.equal(prepared.report.storeFailures[0].appShopId,'86');
  assert.equal(prepared.report.storeFailures[0].errno,10101);
  const {uploadJobs}=await import('../src/uploader.mjs');
  const calls=[];
  const outcome=await uploadJobs(prepared.jobs,{env:prepared.env,apiUrl:'https://example.test/promos',delayMs:0,
    log(){},fetchImpl:async (_url,options)=>{
      calls.push(JSON.parse(options.body).auth_token);
      return Response.json({errno:0});
    }});
  assert.equal(outcome.acceptedBatches,27);
  assert.deepEqual(calls,stores.slice(0,-1).map(token));
});

test('cross-batch duplicate credentials omit both owners, missing or invalid tokens never leak into an upload', async () => {
  const stores = Array.from({length:104},(_,i)=>({id:String(i)}));
  const batches=[];
  const {tokens,errors}=await resolveTokens(stores,'',{authConfigured:true,async getAuthTokenResults(batch){
    batches.push(batch.length);
    return {tokens:new Map(batch.map(s=>[s.id, s.id==='100'?'valid-0':s.id==='101'?'':s.id==='102'?'{{token}}':'valid-'+s.id])),errors:new Map()};
  }});
  assert.deepEqual(batches,[100,4]);
  assert.equal(tokens.size,100);
  assert.deepEqual([...errors.keys()].sort(),['0','100','101','102']);
});

test('a malformed store batch omits all of its batches before upload and preserves other stores', async () => {
  const stores = shops.slice(0,2).map(s=>({...s,id:s.appShopId,appItemIdType:1,authTokenEnv:'TOKEN_'+s.appShopId}));
  const payload={app_item_id_type:1,promo_list:[{action:2,activity_id:'1234'}]};
  const jobs = [{store:stores[0],batchNumber:1,payload}, {store:stores[0],batchNumber:2,payload:{}},
    {store:stores[1],batchNumber:1,payload}];
  const result = await prepareDestinations(stores,jobs,'',{authConfigured:true,async getAuthTokens(group){
    return new Map(group.map(s=>[s.id,token(s)]));
  }});
  assert.deepEqual(result.jobs,[jobs[2]]);
  assert.equal(result.report.skippedBatches,2);
  assert.equal(result.report.skippedStores,1);
  assert.equal(result.report.storeFailures[0].phase,'validation');
  assert.equal(result.report.skippedAuthentication,0);
  assert.equal(result.env.TOKEN_86,undefined);
});

test('a legacy provider can fail for multiple stores without suppressing healthy destinations', async () => {
  const stores=shops.map(s=>({...s,id:s.appShopId}));
  const {tokens,errors}=await resolveTokens(stores,'',{authConfigured:true,async getAuthTokens(group){
    if(group.some(s=>['86','12'].includes(s.id)))throw new Error('token=secret (errno=10101)');
    return new Map(group.map(s=>[s.id,token(s)]));
  }});
  assert.equal(tokens.size,4);
  assert.deepEqual([...errors.keys()].sort(),['12','86']);
  assert.equal([...errors.values()].join('').includes('secret'),false);
});
