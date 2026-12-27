import {type Env,needDb,now,HttpError,categories,containsSensitive,makeChunks} from "./db";
import {type Principal} from "./auth";
import {publicTopics,suggestPublicMetadata} from "./model";
const isCategory=(v:unknown):v is typeof categories[number]=>categories.includes(v as typeof categories[number]);
type DraftRow={id:string;owner_subject:string;title:string;body:string;category:string;expires_at:string|null;effective_at:string|null;source:string|null;created_at:string;updated_at:string;state:string;document_id:string|null;replaces_document_id:string|null;replaces_updated_at:string|null};
function text(v:unknown,max:number){if(typeof v!=="string")throw new HttpError(400,"ข้อมูลข้อความไม่ถูกต้อง");const x=v.trim();if(!x||x.length>max)throw new HttpError(400,"ข้อความว่างหรือยาวเกินกำหนด");return x;}
function safePublic(v:string){if(containsSensitive(v))throw new HttpError(400,"พบข้อความที่อาจเป็นข้อมูลส่วนบุคคลหรือข้อมูลลับ กรุณาลบออกก่อน");return v;}
function effective(v:unknown){if(v===null||v===undefined||v==='')return null;if(typeof v!=='string'||!Number.isFinite(Date.parse(v)))throw new HttpError(400,'วันเริ่มใช้ไม่ถูกต้อง');return new Date(Date.parse(v)).toISOString();}
function validDates(a:string|null,b:string|null){if(a&&b&&a>=b)throw new HttpError(400,'วันหมดอายุต้องหลังวันเริ่มใช้');}
function sourceText(v:unknown){if(v===null||v===undefined||v==='')return null;return safePublic(text(v,500));}
function expiry(v:unknown){if(v===undefined||v===null||v==="")return null;if(typeof v!=="string")throw new HttpError(400,"วันหมดอายุไม่ถูกต้อง");const t=Date.parse(v);if(!Number.isFinite(t)||t<=Date.now())throw new HttpError(400,"วันหมดอายุต้องเป็นอนาคต");return new Date(t).toISOString();}
function publicDraft(d:DraftRow){return {id:d.id,title:d.title,text:d.body,category:d.category,expires_at:d.expires_at,effective_at:d.effective_at,source:d.source,revision:d.updated_at,state:d.state,document_id:d.document_id};}
const guessCategory=(value:string)=>{
 if(/ทุน|สวัสดิการ|กิจกรรม|ชมรม|ประกัน/.test(value))return "student_development";
 if(/ลงทะเบียน|รายวิชา|แผนการเรียน|ปฏิทิน|เกรด|สอบ/.test(value))return "academic";
 if(/อาจารย์|เจ้าหน้าที่|ห้องทำงาน/.test(value))return "academic_staff";
 if(/นโยบาย|ประกาศ|วิสัยทัศน์/.test(value))return "administration";
 return "branch";
};
function checkWrites(env:Env){if(env.KB_WRITE_ENABLED!=="1")throw new HttpError(503,"ฐานความรู้ยังปิดการแก้ไขระหว่างตรวจย้ายข้อมูล");}
export async function createDraft(env:Env,p:Principal,b:Record<string,unknown>){
 checkWrites(env); const body=safePublic(text(b.text,20000));
 let category=isCategory(b.category)?b.category:guessCategory(body);
 // Exact local fact preserved; optional title suggestion receives category and allowlisted topic labels, never draft text.
 const firstLine=body.replace(/^เพิ่มข้อมูล\s*[:：]?\s*/,"").split(/[\n。]/)[0].slice(0,90);
 const topic=publicTopics(body);const suggested=topic.length?await suggestPublicMetadata(env,category,topic):null;
 const title=safePublic(typeof b.title==="string"&&b.title.trim()?text(b.title,120):firstLine||suggested||"ข้อมูลใหม่");const id=crypto.randomUUID(),at=now();
 const replaceId=typeof b.replaceDocId==="string"?b.replaceDocId:null,old=replaceId?await getEditableDocument(env,p,replaceId):null;
 const ef=effective(b.effective_at),ex=expiry(b.expires_at),source=sourceText(b.source);validDates(ef,ex);
 await needDb(env).prepare("INSERT INTO ptech_knowledge_drafts(id,owner_subject,title,body,category,expires_at,effective_at,source,created_at,updated_at,replaces_document_id,replaces_updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").bind(id,p.subject,title,body,category,ex,ef,source,at,at,old?.id??null,old?.updated_at??null).run();
 return {id,title,text:body,category,expires_at:ex,effective_at:ef,source,revision:at,state:"draft",suggestedTitle:suggested};
}
export async function confirmDraft(env:Env,p:Principal,id:string,b:Record<string,unknown>){
 checkWrites(env);if(b.publicApproved!==true)throw new HttpError(400,"ต้องยืนยันว่าข้อมูลนี้เป็นข้อมูลสาธารณะและตรวจแล้ว");
 const db=needDb(env),d=await db.prepare("SELECT * FROM ptech_knowledge_drafts WHERE id=? AND owner_subject=?").bind(id,p.subject).first<DraftRow>();
 if(!d)throw new HttpError(404,"ไม่พบร่างของบัญชีนี้");
 if(d.state==="published")return {document_id:d.document_id,repeated:true};
 if(d.state!=="draft"||b.revision!==d.updated_at)throw new HttpError(409,"ร่างเปลี่ยนหรือถูกปิดแล้ว");
 const body=safePublic(text(b.text??d.body,20000)),title=safePublic(text(b.title??d.title,120)),category=isCategory(b.category??d.category)?String(b.category??d.category):null;
 if(!category)throw new HttpError(400,"หมวดข้อมูลไม่ถูกต้อง");const expires=expiry(b.expires_at===undefined?d.expires_at:b.expires_at),effectiveAt=effective(b.effective_at===undefined?d.effective_at:b.effective_at),source=sourceText(b.source===undefined?d.source:b.source),at=now(),documentId=id;validDates(effectiveAt,expires);
 const chunks=makeChunks(title+"\n"+body);if(!chunks.length)throw new HttpError(400,"ไม่พบข้อความ");
 const commands=[
 db.prepare("INSERT INTO ptech_knowledge_documents(id,title,source_type,mime_type,file_size,extracted_text,category,expires_at,effective_at,notes,created_at,updated_at,publication_state,published_by,published_at) SELECT ?,?,'text','text/plain',?,?,?,?,?,?,?,?,'published',?,? FROM ptech_knowledge_drafts WHERE id=? AND owner_subject=? AND state='draft' AND updated_at=? AND (replaces_document_id IS NULL OR EXISTS(SELECT 1 FROM ptech_knowledge_documents old WHERE old.id=replaces_document_id AND old.updated_at=replaces_updated_at AND old.publication_state IN ('published','pending_review') AND old.deleted_at IS NULL))").bind(documentId,title,new TextEncoder().encode(body).byteLength,body,category,expires,effectiveAt,source,at,at,p.subject,at,id,p.subject,d.updated_at),
 ...chunks.map((chunk,i)=>db.prepare("INSERT INTO ptech_knowledge_chunks(id,document_id,chunk_index,content,created_at) VALUES(?,?,?,?,?)").bind(crypto.randomUUID(),documentId,i,chunk,at)),
 ...(d.replaces_document_id?[db.prepare("UPDATE ptech_knowledge_documents SET publication_state='archived',updated_at=? WHERE id=? AND updated_at=?").bind(at,d.replaces_document_id,d.replaces_updated_at)]:[]),
 db.prepare("UPDATE ptech_knowledge_drafts SET state='published',document_id=?,title=?,body=?,category=?,expires_at=?,effective_at=?,source=?,updated_at=? WHERE id=? AND owner_subject=? AND state='draft' AND updated_at=?").bind(documentId,title,body,category,expires,effectiveAt,source,at,id,p.subject,d.updated_at),
 db.prepare("INSERT INTO ptech_knowledge_audit(id,actor_subject,action,document_id,draft_id,at) VALUES(?,?,'publish',?,?,?)").bind(crypto.randomUUID(),p.subject,documentId,id,at)
 ];
 // D1 batch atomic transaction. PK + unique chunk index prevent duplicate commit under concurrent requests.
 try{await db.batch(commands);}catch(e){const current=await db.prepare("SELECT state,document_id FROM ptech_knowledge_drafts WHERE id=? AND owner_subject=?").bind(id,p.subject).first<{state:string;document_id:string}>();if(current?.state==="published")return{document_id:current.document_id,repeated:true};throw new HttpError(409,"ร่างยังไม่เผยแพร่ กรุณาตรวจสอบแล้วลองใหม่");}
 return {document_id:documentId,repeated:false};
}
export async function cancelDraft(env:Env,p:Principal,id:string){checkWrites(env);await needDb(env).prepare("UPDATE ptech_knowledge_drafts SET state='cancelled',updated_at=? WHERE id=? AND owner_subject=? AND state='draft'").bind(now(),id,p.subject).run();return {ok:true};}
export async function listDocuments(env:Env,p:Principal){
 const db=needDb(env),admin=p.roles.includes("admin");
 const result=await db.prepare("SELECT id,title,source_type,category,file_size,expires_at,effective_at,created_at,publication_state,published_by FROM ptech_knowledge_documents WHERE deleted_at IS NULL AND (publication_state='published' OR (publication_state='pending_review' AND (?=1 OR published_by=?))) ORDER BY created_at DESC LIMIT 1000").bind(admin?1:0,p.subject).all<Record<string,unknown>>();
 return {documents:(result.results||[]).map(({published_by,...d})=>({...d,canArchive:admin||published_by===p.subject})),canWrite:env.KB_WRITE_ENABLED==="1"};
}
export async function archiveDocument(env:Env,p:Principal,id:string){
 checkWrites(env);let db=needDb(env),doc=await db.prepare("SELECT publication_state,published_by FROM ptech_knowledge_documents WHERE id=? AND deleted_at IS NULL").bind(id).first<{publication_state:string;published_by:string}>();
 if(!doc||doc.publication_state==="private"||(!p.roles.includes("admin")&&doc.published_by!==p.subject))throw new HttpError(404,"ไม่พบข้อมูลที่คุณมีสิทธิ์จัดการ");
 const at=now();await db.batch([db.prepare("UPDATE ptech_knowledge_documents SET publication_state='archived',updated_at=? WHERE id=?").bind(at,id),db.prepare("INSERT INTO ptech_knowledge_audit(id,actor_subject,action,document_id,at) VALUES(?,?,'archive',?,?)").bind(crypto.randomUUID(),p.subject,id,at)]);
 return {ok:true};
}

export async function getEditableDocument(env:Env,p:Principal,id:string){
 const row=await needDb(env).prepare("SELECT id,title,extracted_text,category,expires_at,effective_at,notes,publication_state,published_by,updated_at FROM ptech_knowledge_documents WHERE id=? AND deleted_at IS NULL AND publication_state IN ('published','pending_review')").bind(id).first<{id:string;title:string;extracted_text:string;category:string;expires_at:string|null;effective_at:string|null;notes:string|null;publication_state:string;published_by:string|null;updated_at:string}>();
 if(!row||(!p.roles.includes("admin")&&row.published_by!==p.subject))throw new HttpError(404,"ไม่พบข้อมูลที่คุณมีสิทธิ์จัดการ");
 return row;
}
