import type {KnowledgeChunk,KnowledgeDocument,AppSettings} from "../src/lib/types";
export interface Env{DB?:D1Database;FTPHUB_AUTH?:Fetcher;GEMINI_API_KEY?:string;GEMINI_ENABLED?:string;GEMINI_MODEL?:string;GEMINI_FALLBACK?:string;GEMINI_DAILY_LIMIT?:string;RATE_LIMIT_SECRET?:string;KB_WRITE_ENABLED?:string;AUTH_ENABLED?:string;}
export interface WaitContext{waitUntil(p:Promise<unknown>):void;}
export const DEFAULT_SETTINGS:AppSettings={deepseekCooldownEnabled:false,deepseekCooldownLimit:1,groqEnabled:false,aiForceEnabled:false,aiForceStartOrder:null};
export const now=()=>new Date().toISOString();
export const categories=["branch","academic","student_development","academic_staff","administration","other"] as const;
export const getSettings=async(_env:Env)=>DEFAULT_SETTINGS;
export function needDb(env:Env){if(!env.DB)throw new HttpError(503,"ฐานข้อมูลใหม่ยังไม่พร้อม");return env.DB;}
export class HttpError extends Error {constructor(public status:number,message:string){super(message);}}
export async function recordAiUsage(env:Env,provider:string){if(!env.DB||!/^gemini-/.test(provider))return;await env.DB.prepare("INSERT INTO ptech_ai_usage(day,provider,count) VALUES(?,?,1) ON CONFLICT(day,provider) DO UPDATE SET count=count+1").bind(now().slice(0,10),provider).run();}
async function budget(env:Env,key:string,window:number,limit:number):Promise<boolean>{
 const result=await needDb(env).prepare("INSERT INTO ptech_chat_limits(bucket,window,hits) VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN window=excluded.window THEN hits+1 ELSE 1 END,window=excluded.window RETURNING hits").bind(key,window).first<{hits:number}>();
 return typeof result?.hits==="number"&&result.hits<=limit;
}
export async function allowChatRequest(env:Env,request:Request){
 if(!env.DB)return env.GEMINI_ENABLED==="1"?Date.now()+60000:0;
 const ip=request.headers.get("CF-Connecting-IP");if(!ip||!env.RATE_LIMIT_SECRET)return env.GEMINI_ENABLED==="1"?Date.now()+60000:0;
 const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(env.RATE_LIMIT_SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const hash=Array.from(new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(ip))),b=>b.toString(16).padStart(2,"0")).join("");
 const win=Math.floor(Date.now()/10000);return await budget(env,"chat:"+hash,win,5)?0:(win+1)*10000;
}
export async function allowModelRequest(env:Env){if(!env.DB||!env.RATE_LIMIT_SECRET||env.GEMINI_ENABLED!=="1")return false;const limit=Math.min(500,Math.max(1,Number(env.GEMINI_DAILY_LIMIT)||50));return budget(env,"model:global",Math.floor(Date.now()/86400000),limit);}
// Store cooldowns centrally so new Worker isolates do not retry an exhausted model.
export async function modelAvailable(env:Env,model:string){
 const row=await needDb(env).prepare("SELECT window FROM ptech_chat_limits WHERE bucket=?").bind("model:cooldown:"+model).first<{window:number}>();
 return !row||row.window<=Date.now();
}
export async function deferModel(env:Env,model:string,ms:number){
 const until=Date.now()+Math.max(30000,Math.min(86400000,ms));
 await needDb(env).prepare("INSERT INTO ptech_chat_limits(bucket,window,hits) VALUES(?,?,0) ON CONFLICT(bucket) DO UPDATE SET window=max(window,excluded.window),hits=0").bind("model:cooldown:"+model,until).run();
}
type Row={id:string,document_id:string,chunk_index:number,content:string,created_at:string,title:string,source_type:KnowledgeDocument["source_type"],expires_at:string|null}
const ACTIVE="d.publication_state='published' AND d.deleted_at IS NULL AND (d.expires_at IS NULL OR d.expires_at>?) AND (d.effective_at IS NULL OR d.effective_at<=?)";
const SELECT="SELECT c.id,c.document_id,c.chunk_index,c.content,c.created_at,d.title,d.source_type,d.expires_at FROM ptech_knowledge_chunks c JOIN ptech_knowledge_documents d ON d.id=c.document_id WHERE ";
function mapRows(rows:Row[]):KnowledgeChunk[]{return rows.map(r=>({id:r.id,document_id:r.document_id,chunk_index:r.chunk_index,content:r.content,created_at:r.created_at,knowledge_documents:{id:r.document_id,title:r.title,source_type:r.source_type,expires_at:r.expires_at}}));}
export async function searchKnowledge(env:Env,query:string){
 if(!env.DB)return [];
 const rows=await env.DB.prepare(SELECT+ACTIVE+" ORDER BY c.created_at DESC LIMIT 300").bind(now(),now()).all<Row>();const data=mapRows(rows.results||[]);
  const normalizedQuery = query.toLowerCase().replace(/\s+/g, " ").trim();
  const terms = normalizedQuery
    .split(/[\s,.;:!?()[\]{}"'????]+/)
    .map((term) => term.trim())
    .filter((term) => term.length >= 2);

  const yearMatches = [...normalizedQuery.matchAll(/(?:\u0e1b\u0e35|\u0e1b\u0e35\u0e17\u0e35\u0e48|\u0e0a\u0e31\u0e49\u0e19\u0e1b\u0e35|\u0e0a\u0e31\u0e49\u0e19\u0e1b\u0e35\u0e17\u0e35\u0e48)\s*(\d)/g)].map((match) => match[1]);
  for (const year of yearMatches) {
    terms.push("\u0e1b\u0e35 " + year, "\u0e1b\u0e35\u0e17\u0e35\u0e48 " + year, "\u0e0a\u0e31\u0e49\u0e19\u0e1b\u0e35\u0e17\u0e35\u0e48 " + year, "\u0e0a\u0e31\u0e49\u0e19\u0e1b\u0e35 " + year);
  }

  const termMatches = [...normalizedQuery.matchAll(/(?:\u0e40\u0e17\u0e2d\u0e21|\u0e20\u0e32\u0e04|\u0e20\u0e32\u0e04\u0e01\u0e32\u0e23\u0e28\u0e36\u0e01\u0e29\u0e32\u0e17\u0e35\u0e48)\s*(\d)/g)].map((match) => match[1]);
  for (const term of termMatches) {
    terms.push("\u0e40\u0e17\u0e2d\u0e21 " + term, "\u0e20\u0e32\u0e04\u0e01\u0e32\u0e23\u0e28\u0e36\u0e01\u0e29\u0e32\u0e17\u0e35\u0e48 " + term, "\u0e20\u0e32\u0e04 " + term);
  }

  if (normalizedQuery.includes("\u0e40\u0e23\u0e35\u0e22\u0e19\u0e2d\u0e30\u0e44\u0e23") || normalizedQuery.includes("\u0e40\u0e23\u0e35\u0e22\u0e19\u0e2d\u0e30\u0e44\u0e23\u0e1a\u0e49\u0e32\u0e07")) {
    terms.push("\u0e41\u0e1c\u0e19\u0e01\u0e32\u0e23\u0e40\u0e23\u0e35\u0e22\u0e19", "\u0e23\u0e32\u0e22\u0e27\u0e34\u0e0a\u0e32", "\u0e40\u0e23\u0e35\u0e22\u0e19\u0e2d\u0e30\u0e44\u0e23\u0e1a\u0e49\u0e32\u0e07");
  }

  const faqKeywords = [
    "\u0e2b\u0e25\u0e31\u0e01\u0e2a\u0e39\u0e15\u0e23",
    "\u0e2b\u0e19\u0e48\u0e27\u0e22\u0e01\u0e34\u0e15",
    "\u0e2d\u0e32\u0e0a\u0e35\u0e1e",
    "\u0e08\u0e1a",
    "\u0e1d\u0e36\u0e01\u0e07\u0e32\u0e19",
    "\u0e2a\u0e2b\u0e01\u0e34\u0e08",
    "\u0e2a\u0e21\u0e31\u0e04\u0e23",
    "\u0e2d\u0e32\u0e08\u0e32\u0e23\u0e22\u0e4c",
    "\u0e1b\u0e23\u0e30\u0e01\u0e31\u0e19",
    "\u0e40\u0e04\u0e23\u0e35\u0e22\u0e14",
    "\u0e40\u0e28\u0e23\u0e49\u0e32",
    "\u0e23\u0e35\u0e44\u0e17\u0e23\u0e4c",
    "\u0e1e\u0e49\u0e19\u0e2a\u0e20\u0e32\u0e1e",
    "ปฏิทิน",
    "ปฏิทินการศึกษา",
    "เปิดเทอม",
    "เปิดภาคเรียน",
    "ปิดเทอม",
    "วันสุดท้ายของภาค",
    "สอบกลางภาค",
    "สอบปลายภาค",
    "ขอจบ",
    "ขอสำเร็จ",
    "สำเร็จการศึกษา",
    "ขึ้นทะเบียนบัณฑิต",
    "english exit",
    "ลงทะเบียน",
    "เพิ่มถอน",
    "ชำระเงิน",
    "วันหยุด",
    "สงกรานต์",
    "เงินรางวัล",
    "คืนเงินค่าสอบ",
    "ค่าสอบวัดระดับภาษา",
    "วัดระดับภาษา",
    "toeic",
    "ielts",
    "toefl",
    "jlpt",
    "hsk",
    "hskk",
    "นโยบาย",
    "วิสัยทัศน์",
    "ยุทธศาสตร์",
    "วัฒนธรรมองค์กร",
    "ค่านิยม",
    "mct",
    "moral",
    "creativity",
    "innovative management",
    "learning to be innovator",
    "คณบดี",
    "รองคณบดี",
    "ผู้ช่วยคณบดี",
    "หัวหน้าสาขา",
    "ประธานหลักสูตร",
    "คณาจารย์",
    "รายชื่ออาจารย์",
    "ชื่อเล่น",
    "โต๊ะทำงาน",
    "ห้องทำงาน",
    "แอ๋ม",
    "ผึ้ง",
    "ประภาภร",
    "อรสุชา",
    "เทคโนโลยีการผลิตภาพยนตร์และวิทยุโทรทัศน์",
    "ซื้อกล้อง",
    "กล้อง",
    "mirrorless",
    "dslr",
    "เลนส์",
    "24-70",
    "มือสอง",
    "เซนเซอร์",
  ];
  for (const keyword of faqKeywords) {
    if (normalizedQuery.includes(keyword)) terms.push(keyword);
  }
  if (normalizedQuery.includes("retire")) terms.push("retire");
  if (normalizedQuery.includes("gpa")) terms.push("gpa");
  if (normalizedQuery.includes("\u0e01\u0e35\u0e48\u0e2b\u0e19\u0e48\u0e27\u0e22\u0e01\u0e34\u0e15")) {
    terms.push("\u0e15\u0e49\u0e2d\u0e07\u0e40\u0e23\u0e35\u0e22\u0e19\u0e17\u0e31\u0e49\u0e07\u0e2b\u0e21\u0e14\u0e01\u0e35\u0e48\u0e2b\u0e19\u0e48\u0e27\u0e22\u0e01\u0e34\u0e15", "124");
  }
  if (normalizedQuery.includes("\u0e2d\u0e32\u0e0a\u0e35\u0e1e")) {
    terms.push("\u0e1b\u0e23\u0e30\u0e01\u0e2d\u0e1a\u0e2d\u0e32\u0e0a\u0e35\u0e1e", "\u0e0a\u0e48\u0e32\u0e07\u0e20\u0e32\u0e1e", "photographer", "editor");
  }
  if (normalizedQuery.includes("\u0e40\u0e04\u0e23\u0e35\u0e22\u0e14") || normalizedQuery.includes("\u0e40\u0e28\u0e23\u0e49\u0e32")) {
    terms.push("\u0e1a\u0e23\u0e34\u0e01\u0e32\u0e23\u0e43\u0e2b\u0e49\u0e04\u0e33\u0e1b\u0e23\u0e36\u0e01\u0e29\u0e32", "0 2549 3024");
  }

  const currentTime = Date.now();

  return (data as KnowledgeChunk[])
    .filter((chunk) => {
      const expiresAt = chunk.knowledge_documents?.expires_at;
      return !expiresAt || new Date(expiresAt).getTime() > currentTime;
    })
    .map((chunk) => {
      const title = chunk.knowledge_documents?.title?.toLowerCase() || "";
      const content = `${title}\n${chunk.content}`.toLowerCase();
      const compactContent = content.replace(/\s+/g, "");
      const score = [...new Set(terms)].reduce((sum, term) => {
        const compactTerm = term.replace(/\s+/g, "");
        return sum + (content.includes(term) || compactContent.includes(compactTerm) ? 2 : 0);
      }, 0);
      return { ...chunk, score };
    })
    .filter((chunk) => chunk.score > 0)
    .sort((a, b) => b.score - a.score || a.chunk_index - b.chunk_index)
    .slice(0, 6);
}

export async function studyPlan(env:Env,year:string,term:string){if(!env.DB||!/^\d{1,2}$/.test(year)||term&&!/^\d{1,2}$/.test(term))return [];const rows=await env.DB.prepare(SELECT+ACTIVE+" AND d.title LIKE ? AND d.title LIKE 'FTP study plan%'"+(term?" AND d.title LIKE ?":"")+" ORDER BY c.created_at ASC LIMIT 12").bind(now(),now(),"%year "+year+"%",...(term?["%term "+term+"%"]:[])).all<Row>();return mapRows(rows.results||[]);}
export function makeChunks(text:string){const cleaned=text.replace(/\s+/g," ").trim().slice(0,180000);const out:string[]=[];let cursor=0;while(cursor<cleaned.length){const end=Math.min(cursor+1200,cleaned.length);out.push(cleaned.slice(cursor,end).trim());if(end===cleaned.length)break;cursor=end-160;}return out.filter(Boolean);}
export function containsSensitive(text:string){return /(?:\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|\b(?:\d[\s-]?){10,13}\b|\b(?:password|secret|api[ _-]?key|authorization|private[ _-]?key)\b|รหัสนักศึกษา|เลขบัตรประชาชน|รหัสผ่าน|เบอร์โทรส่วนตัว|ผู้ป่วย|ชื่อผู้ป่วย|ผลการตรวจ|ข้อมูลสุขภาพ|ผลแบบประเมิน|ความคิดทำร้ายตนเอง|เกรดของ|บัญชีธนาคาร|ชื่อ-นามสกุลนักศึกษา)/i.test(text);}
