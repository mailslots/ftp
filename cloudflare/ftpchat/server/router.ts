import {type Env,HttpError} from "./db";
import {json,login,callback,logout,principal,requirePrincipal,sameOrigin,avatar} from "./auth";
import {createChatHandler} from "./chat";
import {createDraft,confirmDraft,cancelDraft,listDocuments,archiveDocument,getEditableDocument} from "./knowledge";
const validId=(id:string)=>/^[0-9a-f-]{36}$/i.test(id);
async function body(r:Request){
 const size=Number(r.headers.get("content-length")||"0");if(size>100000)throw new HttpError(413,"ข้อมูลยาวเกินกำหนด");
 if(!r.headers.get("content-type")?.startsWith("application/json"))throw new HttpError(415,"ต้องส่ง JSON");
 const raw=await r.text();if(raw.length>100000)throw new HttpError(413,"ข้อมูลยาวเกินกำหนด");
 try{const data=JSON.parse(raw);if(!data||typeof data!=="object"||Array.isArray(data))throw new Error();return data as Record<string,unknown>;}catch{throw new HttpError(400,"รูปแบบข้อมูลไม่ถูกต้อง");}
}
export const onRequest=async(ctx:{request:Request;env:Env;waitUntil(p:Promise<unknown>):void})=>{
 const r=ctx.request,url=new URL(r.url),path=url.pathname,m=r.method.toUpperCase(),env=ctx.env;
 try{
  if(path==="/api/health"&&m==="GET")return json({ok:true,databaseConfigured:!!env.DB,ssoConfigured:!!env.FTPHUB_AUTH&&env.AUTH_ENABLED==="1",publicModelEnabled:false,knowledgeWritesEnabled:env.KB_WRITE_ENABLED==="1"});
  if(path==="/api/chat"&&m==="GET")return Response.redirect(url.origin+"/",302);
  if(path==="/api/chat"&&m==="POST"){
   sameOrigin(r);const input=await body(r);
   const checked=new Request(r.url,{method:"POST",headers:r.headers,body:JSON.stringify(input)});
   return await createChatHandler({...env,GEMINI_ENABLED:"0"},ctx)(checked);
  }
  // No sensitive 9Q persistence. Archive is not reachable via this API.
  if(path==="/api/nineq"||path==="/api/admin/nineq")return json({error:"แบบประเมินคำนวณบนอุปกรณ์เท่านั้น ไม่เปิดบันทึกหรือเข้าถึงข้อมูลสุขภาพ"},403);
  if(path==="/api/admin/sso/login"&&m==="GET")return await login(r,env);
  if(path==="/api/admin/sso/callback"&&m==="GET")return await callback(r,env);
  if(path==="/api/admin/session"&&m==="GET"){
   const p=await principal(r,env);return json(p?{authenticated:true,displayName:p.displayName??"ผู้ใช้ FTPHub",avatar:p.hasAvatar?"/api/profile/avatar":null,roles:p.roles,canEdit:p.roles.some(x=>["admin","advisor","staff"].includes(x))&&p.capabilities.includes("knowledge:edit")}:{authenticated:false,ssoAvailable:env.AUTH_ENABLED==="1"&&!!env.FTPHUB_AUTH});
  }
  if(path==="/api/profile/avatar"&&m==="GET")return await avatar(r,env);
  if(path==="/api/admin/logout"&&m==="POST")return await logout(r,env);
  // No legacy password route.
  if(path==="/api/admin/login")return json({error:"เข้าสู่ระบบผ่าน FTPHub เท่านั้น"},410);
  if(!path.startsWith("/api/admin/"))return json({error:"ไม่พบหน้า"},404);
  if(m!=="GET")sameOrigin(r);
  const p=await requirePrincipal(r,env);
  if(path==="/api/admin/documents"&&m==="GET")return json(await listDocuments(env,p));
  if(path==="/api/admin/drafts"&&m==="POST")return json({draft:await createDraft({...env,GEMINI_ENABLED:"0"},p,await body(r))},201);
  const draftMatch=path.match(/^\/api\/admin\/drafts\/([^/]+)\/(confirm|cancel)$/);
  if(draftMatch&&validId(draftMatch[1])&&m==="POST"){
   return json(draftMatch[2]==="confirm"?await confirmDraft(env,p,draftMatch[1],await body(r)):await cancelDraft(env,p,draftMatch[1]));
  }
  const doc=path.match(/^\/api\/admin\/documents\/([^/]+)$/);
  if(doc&&validId(doc[1])&&m==="GET")return json({document:await getEditableDocument(env,p,doc[1])});
  if(doc&&validId(doc[1])&&m==="DELETE")return json(await archiveDocument(env,p,doc[1]));
  return json({error:"ไม่พบหน้าที่ขอ"},404);
 }catch(e){return e instanceof HttpError?json({error:e.message},e.status):json({error:"ระบบขัดข้องชั่วคราว กรุณาลองอีกครั้ง"},503);}
};
