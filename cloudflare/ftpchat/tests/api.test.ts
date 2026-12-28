import {test} from "node:test";import assert from "node:assert/strict";import {DatabaseSync} from "node:sqlite";import {readFileSync} from "node:fs";import {onRequest} from "../server/router";import {askPublicModel} from "../server/model";import {searchKnowledge} from "../server/db";
const origin="https://chat.ftphub.in.th",cookie="__Host-ftpchat_session="+ "a".repeat(43),token="a".repeat(43);
function dbFixture(){
 const db=new DatabaseSync(":memory:");db.exec(readFileSync("migrations/0001.sql","utf8"));
 const query=(sql:string,params:unknown[]=[])=>({bind:(...args:unknown[])=>query(sql,args),first:async()=>db.prepare(sql).get(...params as any)||null,all:async()=>({results:db.prepare(sql).all(...params as any)}),run:async()=>db.prepare(sql).run(...params as any),sql,params});
 return {db,adapter:{prepare:query,batch:async(commands:any[])=>{db.exec("BEGIN");try{const arr=commands.map(c=>db.prepare(c.sql).run(...c.params));db.exec("COMMIT");return arr;}catch(e){db.exec("ROLLBACK");throw e;}}}};
}
const principal={active:true,subject:"verified-staff-A",roles:["advisor"],capabilities:["knowledge:edit","chat:personalize"],displayName:"Synthetic Staff",expiresAt:Date.now()+3600000};
function broker(override:Record<string,unknown>={}){return {fetch:async(_url:string,req:RequestInit)=>{const b=JSON.parse(String(req.body));if(b.sessionToken!==token)return Response.json({active:false},{status:401});return Response.json({...principal,...override});}};}
function call(path:string,method="GET",data?:unknown,env:any={},auth=false,customOrigin=origin){const headers=new Headers({Origin:customOrigin});if(auth)headers.set("cookie",cookie);if(data!==undefined)headers.set("content-type","application/json");return onRequest({request:new Request(origin+path,{method,headers,body:data===undefined?undefined:JSON.stringify(data)}),env,waitUntil:()=>{}} as any);}
test("no broker or legacy login cannot grant writes",async()=>{assert.equal((await call("/api/admin/login","POST",{})).status,410);assert.equal((await call("/api/admin/drafts","POST",{text:"ข้อมูลสาธารณะ"})).status,401);assert.equal((await call("/api/admin/sso/login")).status,503);assert.deepEqual(await (await call("/api/admin/session")).json(),{authenticated:false,ssoAvailable:false});});
test("9Q records inaccessible",async()=>{assert.equal((await call("/api/nineq","POST",{answers:Array(9).fill(3)})).status,403);assert.equal((await call("/api/admin/nineq")).status,403);});
test("broker role/capability and cross origin are verified",async()=>{const f=dbFixture();const env={DB:f.adapter,AUTH_ENABLED:"1",KB_WRITE_ENABLED:"1",FTPHUB_AUTH:broker({roles:["student"]})};assert.equal((await call("/api/admin/drafts","POST",{text:"ข้อมูล"},env,true)).status,401);env.FTPHUB_AUTH=broker({capabilities:[]});assert.equal((await call("/api/admin/drafts","POST",{text:"ข้อมูล"},env,true)).status,401);env.FTPHUB_AUTH=broker();assert.equal((await call("/api/admin/drafts","POST",{text:"ข้อมูล"},env,true,"https://evil.example")).status,403);});
test("authoritative draft requires confirmation, publication is atomic, cannot double award",async()=>{const f=dbFixture(),env={DB:f.adapter,AUTH_ENABLED:"1",KB_WRITE_ENABLED:"1",FTPHUB_AUTH:broker()};const r=await call("/api/admin/drafts","POST",{title:"การถ่ายภาพ",text:"ฝึกถ่ายภาพด้วยกล้อง",category:"branch"},env,true);assert.equal(r.status,201);const {draft}=await r.json() as any;assert.equal((await searchKnowledge(env as any,"กล้อง")).length,0);assert.equal((await call("/api/admin/drafts/"+draft.id+"/confirm","POST",{revision:draft.revision,publicApproved:false},env,true)).status,400);assert.equal((await call("/api/admin/drafts/"+draft.id+"/confirm","POST",{revision:draft.revision,publicApproved:true},{...env,FTPHUB_AUTH:broker({subject:"other-staff"})},true)).status,404);assert.equal((await call("/api/admin/drafts/"+draft.id+"/confirm","POST",{revision:"stale",publicApproved:true},env,true)).status,409);const ok=await call("/api/admin/drafts/"+draft.id+"/confirm","POST",{revision:draft.revision,publicApproved:true},env,true);assert.equal(ok.status,200);assert.equal((await searchKnowledge(env as any,"กล้อง")).length,1);const again=await call("/api/admin/drafts/"+draft.id+"/confirm","POST",{revision:draft.revision,publicApproved:true},env,true);assert.equal((await again.json() as any).repeated,true);assert.equal(f.db.prepare("SELECT count(*) n FROM ptech_knowledge_documents").get()?.n,1);assert.equal(f.db.prepare("SELECT count(*) n FROM ptech_knowledge_audit").get()?.n,1);});
test("write gate and sensitive text rejection",async()=>{const f=dbFixture(),env={DB:f.adapter,AUTH_ENABLED:"1",KB_WRITE_ENABLED:"0",FTPHUB_AUTH:broker()};assert.equal((await call("/api/admin/drafts","POST",{text:"สวัสดี"},env,true)).status,503);env.KB_WRITE_ENABLED="1";assert.equal((await call("/api/admin/drafts","POST",{text:"รหัสนักศึกษา 1234567890123"},env,true)).status,400);assert.equal(f.db.prepare("SELECT count(*) n FROM ptech_knowledge_drafts").get()?.n,0);});
test("public answer uses direct old knowledge; no public mutation route",async()=>{const f=dbFixture();const r=await call("/api/chat","POST",{messages:[{role:"user",content:"พี่เทคคืออะไร"}],responseLanguage:"th"},{DB:f.adapter});assert.equal(r.status,200);const data=await r.json() as any;assert.equal(typeof data.answer,"string");assert.equal((await call("/api/admin/documents","POST",{text:"malicious"},{DB:f.adapter})).status,401);});
test("model receives only fixed public topic and not raw user text or health",async()=>{const f=dbFixture(),orig=globalThis.fetch;const captures:string[]=[];globalThis.fetch=async(_url,init)=>{captures.push(String(init?.body));return Response.json({candidates:[{content:{parts:[{text:"คำตอบสาธารณะ"}]}}]});};try{const env={DB:f.adapter,GEMINI_ENABLED:"1",GEMINI_API_KEY:"synthetic-test-key",RATE_LIMIT_SECRET:"synthetic-test-secret",GEMINI_DAILY_LIMIT:"4"};const out=await askPublicModel(env as any,{messages:[{role:"user",content:"กล้อง ชื่อสมมุติเป็นข้อมูลส่วนตัวที่ห้ามส่ง"}],chunks:[],language:"th",intent:"camera_purchase",privacyBlocked:false});assert.equal(out.provider,"gemini-helium");assert.equal(captures.length,1);assert.ok(!captures[0].includes("ชื่อสมมุติ"));await askPublicModel(env as any,{messages:[{role:"user",content:"ผลประเมิน 9Q คะแนน 27"}],chunks:[],language:"th",intent:"nine_q",privacyBlocked:true});assert.equal(captures.length,1);}finally{globalThis.fetch=orig;}});

test("verified student can personalize but cannot edit",async()=>{const f=dbFixture(),env={DB:f.adapter,AUTH_ENABLED:"1",KB_WRITE_ENABLED:"1",FTPHUB_AUTH:broker({roles:["student"],capabilities:["chat:personalize"],displayName:"Synthetic Student",avatarRef:"opaque"})};const session=await (await call("/api/admin/session","GET",undefined,env,true)).json() as any;assert.equal(session.displayName,"Synthetic Student");assert.equal(session.avatar,"/api/profile/avatar");assert.equal(session.canEdit,false);assert.equal((await call("/api/admin/drafts","POST",{text:"public fact"},env,true)).status,401);});
test("effective future and expired entries not retrieved",async()=>{const f=dbFixture();const stmt=f.db.prepare("INSERT INTO ptech_knowledge_documents(id,title,source_type,category,created_at,updated_at,publication_state,effective_at,expires_at) VALUES(?,?,\'text\',\'branch\',?,?,\'published\',?,?)"),chunk=f.db.prepare("INSERT INTO ptech_knowledge_chunks(id,document_id,chunk_index,content,created_at) VALUES(?,?,0,?,?)");const now=new Date().toISOString();for(const [id,ef,ex] of [["future",new Date(Date.now()+86400000).toISOString(),null],["expired",null,new Date(Date.now()-86400000).toISOString()],["current",null,null]]){stmt.run(id,"กล้อง",now,now,ef,ex);chunk.run(id+"-c",id,"กล้อง",now);}const results=await searchKnowledge({DB:f.adapter} as any,"กล้อง");assert.deepEqual(results.map(r=>r.document_id),["current"]);});

test("free model rotation skips cooled-down models and charges every attempt against shared quota",async()=>{
 const f=dbFixture(),orig=globalThis.fetch,seen:string[]=[];
 const env={DB:f.adapter,GEMINI_ENABLED:"1",GEMINI_API_KEY:"synthetic-key",RATE_LIMIT_SECRET:"synthetic-secret",GEMINI_DAILY_LIMIT:"4"};
 const input={messages:[{role:"user",content:"รูรับแสง"}],chunks:[],language:"th",intent:"general",privacyBlocked:false} as const;
 globalThis.fetch=async(url)=>{const model=String(url).split("/models/")[1].split(":")[0];seen.push(model);if(model==="gemini-helium")return Response.json({error:{details:[{violations:[{quotaId:"GenerateRequestsPerDayPerProjectPerModel"}]}]}},{status:429}); if(model==="gemini-4-hydrogen")return Response.json({error:{}},{status:429,headers:{"Retry-After":"120"}});return Response.json({candidates:[{content:{parts:[{text:"รูรับแสง"}]}}]});};
 try{
  assert.equal((await askPublicModel(env as any,input as any)).provider,"gemini-3.5-flash-lite");
  assert.deepEqual(seen,["gemini-helium","gemini-4-hydrogen","gemini-3.5-flash-lite"]);
  assert.equal((await askPublicModel(env as any,input as any)).provider,"gemini-3.5-flash-lite");
  assert.equal(seen.length,4);assert.equal((await askPublicModel(env as any,input as any)).provider,"local-fallback");
  assert.equal(seen.length,4);
  assert.ok(Number(f.db.prepare("SELECT window FROM ptech_chat_limits WHERE bucket='model:cooldown:gemini-helium'").get()?.window)>Date.now()+5*3600000);
 }finally{globalThis.fetch=orig;}
});
test("model never calls provider if quota store missing or billing/auth denied",async()=>{
 const f=dbFixture(),orig=globalThis.fetch;let calls=0;
 const env={DB:f.adapter,GEMINI_ENABLED:"1",GEMINI_API_KEY:"synthetic-key",RATE_LIMIT_SECRET:"synthetic-secret",GEMINI_DAILY_LIMIT:"9"};
 const input={messages:[{role:"user",content:"ISO"}],chunks:[],language:"th",intent:"general",privacyBlocked:false};
 globalThis.fetch=async()=>{calls++;return Response.json({error:{}},{status:403});};
 try{
  assert.equal((await askPublicModel({...env,DB:undefined} as any,input as any)).provider,"local-fallback");
  assert.equal((await askPublicModel({...env,RATE_LIMIT_SECRET:undefined} as any,input as any)).provider,"local-fallback"); assert.equal(calls,0);
  assert.equal((await askPublicModel(env as any,input as any)).provider,"local-fallback"); assert.equal(calls,1);
 }finally{globalThis.fetch=orig;}
});


import {transmissibleMessages} from "../src/lib/types";
test("student and guest routes never invoke Gemini, even when environment is enabled",async()=>{
 const f=dbFixture(),orig=globalThis.fetch;let calls=0;
 globalThis.fetch=async()=>{calls++;return Response.json({});};
 try{
 const env={DB:f.adapter,GEMINI_ENABLED:"1",GEMINI_API_KEY:"synthetic-secret",RATE_LIMIT_SECRET:"synthetic-rate"};
 assert.equal((await (await call("/api/health","GET",undefined,env)).json() as any).publicModelEnabled,false);
 const items=[
  ["รูรับแสงคืออะไร","รูรับแสง"],
  ["ประกันอุบัติเหตุคุ้มครองเท่าไร","ยังไม่มีข้อมูลกรมธรรม์"],
  ["ภาค 2/2569 สอบกลางภาควันไหน","ยังไม่มีปฏิทิน"],
  ["นโยบาย วิสัยทัศน์ MCT คืออะไร","ยังไม่มีนโยบาย"],
  ["แบบประเมินโรคซึมเศร้า 9Q คะแนนรวม: 27","อุปกรณ์"]
 ];
 for(const [question,want] of items){
 const r=await call("/api/chat","POST",{messages:[{role:"user",content:question}],clientId:crypto.randomUUID()},env);
 assert.equal(r.status,200);const data=await r.json() as any;assert.ok(data.answer.includes(want),question+":"+data.answer);
 assert.ok(!data.answer.includes("120,000"));assert.ok(!data.answer.includes("16-24 มกราคม"));assert.ok(!data.answer.includes("27 คะแนน"));
 }
 assert.equal(calls,0);
 await call("/api/admin/drafts","POST",{text:"การถ่ายภาพ: ข้อมูลตัวอย่างสำหรับตรวจสอบ"},{...env,AUTH_ENABLED:"1",KB_WRITE_ENABLED:"1",FTPHUB_AUTH:broker()},true);
 assert.equal(calls,0);
 }finally{globalThis.fetch=orig;}
});
test("browser-only assessment content is excluded from later API payload",()=>{
 const output=transmissibleMessages([{role:"user",content:"แบบประเมิน",localOnly:true},{role:"assistant",content:"คะแนนรวม 27",localOnly:true},{role:"user",content:"รูรับแสงคืออะไร"}]);
 assert.deepEqual(output,[{role:"user",content:"รูรับแสงคืออะไร"}]);
});

test("staff approved plain text is found by precise title; pending and expired rows stay hidden",async()=>{
 const f=dbFixture(),env={DB:f.adapter,AUTH_ENABLED:"1",KB_WRITE_ENABLED:"1",FTPHUB_AUTH:broker()};
 const data=await (await call("/api/admin/drafts","POST",{title:"เวลาใช้ห้องตัดต่อ",text:"ห้องตัดต่อตามตัวอย่างทดสอบเปิด 09:00",category:"academic"},env,true)).json() as any;
 let r=await call("/api/chat","POST",{messages:[{role:"user",content:"เวลาใช้ห้องตัดต่อ"}],clientId:crypto.randomUUID()},env);
 assert.ok(!(await r.json() as any).answer.includes("09:00"));
 assert.equal((await call("/api/admin/drafts/"+data.draft.id+"/confirm","POST",{revision:data.draft.revision,publicApproved:true},env,true)).status,200);
 r=await call("/api/chat","POST",{messages:[{role:"user",content:"เวลาใช้ห้องตัดต่อ"}],clientId:crypto.randomUUID()},env);
 const shown=await r.json() as any;assert.ok(shown.answer.includes("09:00"));assert.equal(shown.sources[0].title,"เวลาใช้ห้องตัดต่อ");
 f.db.prepare("UPDATE ptech_knowledge_documents SET expires_at=? WHERE id=?").run(new Date(Date.now()-1000).toISOString(),data.draft.id);
 r=await call("/api/chat","POST",{messages:[{role:"user",content:"เวลาใช้ห้องตัดต่อ"}],clientId:crypto.randomUUID()},env);
 assert.ok(!(await r.json() as any).answer.includes("09:00"));
});
