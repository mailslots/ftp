import {type Env,HttpError} from "./db";
const ORIGIN="https://chat.ftphub.in.th";
const CALLBACK=ORIGIN+"/api/admin/sso/callback";
const AUTH="https://ftphub-auth.internal/v1/ftpchat/";
const COOKIE="__Host-ftpchat_session", TEMP="__Host-ftpchat_login";
const COOKIE_FLAGS="; Path=/; Secure; HttpOnly; SameSite=Lax";
const toB64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const random=()=>toB64(crypto.getRandomValues(new Uint8Array(32)));
const getCookie=(r:Request,n:string)=>r.headers.get("cookie")?.split(";").map(x=>x.trim()).find(x=>x.startsWith(n+"="))?.slice(n.length+1)||"";
const clear=(name:string)=>name+"="+COOKIE_FLAGS+"; Max-Age=0";
export const json=(body:unknown,status=200,extra:HeadersInit={})=>Response.json(body,{status,headers:{"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff",...extra}});
const fixed=(r:Request,env:Env)=>env.AUTH_ENABLED==="1"&&!!env.FTPHUB_AUTH&&new URL(r.url).origin===ORIGIN;
function requireBinding(r:Request,env:Env){if(!fixed(r,env))throw new HttpError(503,"ระบบ FTPHub SSO ยังไม่เปิดใช้งาน");return env.FTPHUB_AUTH!;}
export function sameOrigin(r:Request){if(r.headers.get("Origin")!==new URL(r.url).origin)throw new HttpError(403,"Origin ไม่ถูกต้อง");}
const checkToken=(token:unknown):token is string=>typeof token==="string"&&/^[A-Za-z0-9_-]{32,512}$/.test(token);
const timeValid=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>Date.now()&&Number(v)<Date.now()+86400000;
async function broker(r:Request,env:Env,endpoint:string,payload:unknown){return requireBinding(r,env).fetch(AUTH+endpoint,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(8000)});}
export interface Principal {subject:string;roles:string[];capabilities:string[];expiresAt:number;email?:string;careerScopes?:string[];displayName?:string;hasAvatar?:boolean;}
export async function principal(r:Request,env:Env):Promise<Principal|null>{
 if(!fixed(r,env))return null;const token=getCookie(r,COOKIE);if(!checkToken(token))return null;
 try{const res=await broker(r,env,"session",{sessionToken:token});if(!res.ok)return null;
 const p=await res.json() as Record<string,unknown>;
 if(p.active!==true||typeof p.subject!=="string"||!p.subject||p.subject.length>150||!timeValid(p.expiresAt)||!Array.isArray(p.roles)||!Array.isArray(p.capabilities)||!p.roles.every(x=>typeof x==="string")||!p.capabilities.every(x=>typeof x==="string"))return null;
 // Staff is only authorized by the canonical broker after explicit assignment. No email matching.
 if(!p.roles.some(x=>["admin","advisor","staff","student"].includes(x)))return null;
 const canEdit=p.roles.some(x=>["admin","advisor","staff"].includes(x))&&p.capabilities.includes("knowledge:edit");
 const canPersonalize=p.capabilities.includes("chat:personalize");if(!canEdit&&!canPersonalize)return null;
 return {subject:p.subject,roles:p.roles,capabilities:p.capabilities,expiresAt:p.expiresAt,displayName:canPersonalize&&typeof p.displayName==='string'?p.displayName.trim().slice(0,100):undefined,hasAvatar:canPersonalize&&typeof p.avatarRef==='string'&&p.avatarRef.length>0&&p.avatarRef.length<512,careerScopes:Array.isArray(p.careerScopes)?p.careerScopes.filter(x=>typeof x==="string"):undefined};
 }catch{return null;}
}
export async function requirePrincipal(r:Request,env:Env){const p=await principal(r,env);if(!p||!p.roles.some(x=>["admin","advisor","staff"].includes(x))||!p.capabilities.includes("knowledge:edit"))throw new HttpError(401,"กรุณาเข้าสู่ระบบ FTPHub ที่มีสิทธิ์จัดการฐานความรู้");return p;}
export async function login(r:Request,env:Env){
 requireBinding(r,env);const state=random(),verifier=random(),challenge=toB64(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
 const u=new URL("https://www.ftphub.in.th/sso/ftpchat");u.searchParams.set("state",state);u.searchParams.set("code_challenge",challenge);u.searchParams.set("code_challenge_method","S256");
 return new Response(null,{status:302,headers:{Location:u.toString(),"Set-Cookie":TEMP+"="+state+"."+verifier+COOKIE_FLAGS+"; Max-Age=300","Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
}
export async function callback(r:Request,env:Env){
 requireBinding(r,env);const u=new URL(r.url),state=u.searchParams.get("state"),code=u.searchParams.get("code"),[expected,verifier]=getCookie(r,TEMP).split(".");
 if(!checkToken(state)||!checkToken(code)||!checkToken(verifier)||state!==expected)return json({error:"ลิงก์เข้าสู่ระบบไม่ถูกต้องหรือหมดอายุ"},400,{"Set-Cookie":clear(TEMP)});
 try{const res=await broker(r,env,"exchange",{code,codeVerifier:verifier,redirectUri:CALLBACK});if(!res.ok)return json({error:"ไม่สามารถยืนยันสิทธิ์ FTPHub"},401,{"Set-Cookie":clear(TEMP)});
 const p=await res.json() as Record<string,unknown>;if(!checkToken(p.sessionToken)||!timeValid(p.expiresAt))throw new Error("invalid broker");
 const headers=new Headers({Location:ORIGIN+"/","Cache-Control":"no-store","Referrer-Policy":"no-referrer"});
 headers.append("Set-Cookie",clear(TEMP));headers.append("Set-Cookie",COOKIE+"="+p.sessionToken+COOKIE_FLAGS+"; Max-Age="+Math.max(1,Math.floor((p.expiresAt-Date.now())/1000)));
 return new Response(null,{status:303,headers});
 }catch{return json({error:"ระบบยืนยันตัวตนยังไม่พร้อม"},503,{"Set-Cookie":clear(TEMP)});}
}
export async function logout(r:Request,env:Env){sameOrigin(r);const token=getCookie(r,COOKIE);let revoked=false;if(checkToken(token)&&fixed(r,env)){try{revoked=(await broker(r,env,"logout",{sessionToken:token})).status===204;}catch{}}
 return json({ok:true,revoked},200,{"Set-Cookie":clear(COOKIE)});
}

export async function avatar(r:Request,env:Env){const p=await principal(r,env);if(!p?.hasAvatar)return json({error:"ไม่มีรูปที่ยืนยัน"},404);const token=getCookie(r,COOKIE);try{const res=await broker(r,env,"avatar",{sessionToken:token});const mime=res.headers.get("content-type")?.split(";")[0]||"";if(!res.ok||res.redirected||Number(res.headers.get("content-length")||"0")>2097152||!["image/png","image/jpeg","image/webp"].includes(mime))return json({error:"ไม่มีรูป"},404);const bytes=await res.arrayBuffer();if(bytes.byteLength>2097152)return json({error:"รูปใหญ่เกินกำหนด"},413);return new Response(bytes,{headers:{"Content-Type":mime,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"}});}catch{return json({error:"อ่านรูปไม่ได้"},404);}}
