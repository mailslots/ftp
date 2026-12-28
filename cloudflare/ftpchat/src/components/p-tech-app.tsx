import {transmissibleMessages} from "../lib/types";
﻿"use client";

import type { ImgHTMLAttributes } from "react";
function Image({priority,...props}:ImgHTMLAttributes<HTMLImageElement>&{priority?:boolean}){return <img {...props} fetchPriority={priority?"high":undefined} />;}
import { CheckSquare, ChevronLeft, ChevronRight, Edit3, FileText, ImageIcon, Loader2, LogIn, LogOut, Plus, Save, Send, Trash2, Upload, X } from "lucide-react";
import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import type { AppSettings, ChatMessage, KnowledgeDocument, ResponseLanguage } from "@/lib/types";
import { KnowledgeAdmin, type Draft } from "./knowledge-admin";

type Source = { id: string; title: string; type: string };
type DocumentCategory = KnowledgeDocument["category"];
type EditState = { id: string; title: string; text: string; expiresAt: string; notes: string; category: DocumentCategory } | null;
type FaqItem = { label: string; action: "chat" | "assessment" | "link"; prompt?: string; href?: string };
type NineQAssessment = {
  id: string;
  total_score: number;
  severity: "minimal" | "mild" | "moderate" | "severe";
  severity_label: string;
  q9_score: number;
  voluntary_name: string | null;
  voluntary_year: string | null;
  voluntary_group: string | null;
  voluntary_phone: string | null;
  consent_contact: boolean;
  created_at: string;
};
type NineQMonthlySummary = { month: string; total: number; mild: number; moderate: number; severe: number; q9Risk: number };
type ProviderMode = "gemini" | "groq" | "openrouter" | "deepseek";
type AiUsagePeriod = "day" | "month" | "year" | "all";
type AiUsageRow = { id: string; order: number; provider: ProviderMode; model: string; count: number; used: boolean };
type FacultyRow = {
  curriculum: string;
  position: string;
  name: string;
  nickname: string;
  englishName: string;
  deskLocation: string;
  notes: string;
};

const documentCategories: { value: DocumentCategory; label: string }[] = [
  { value: "branch", label: "ฐานข้อมูลสาขา" },
  { value: "academic", label: "ฝ่ายวิชาการ" },
  { value: "student_development", label: "ฝ่ายพัฒนานักศึกษา" },
  { value: "academic_staff", label: "ฝ่ายนักวิชาการ" },
  { value: "administration", label: "ฝ่ายบริหาร" },
  { value: "other", label: "อื่นๆ" },
];

const documentsPerPage = 10;
const facultyRosterTitle = "AI READY academic staff MCT curriculum faculty roster";

const faqItems: FaqItem[] = [
  { label: "ปี 1 เทอม 1 เรียนอะไร?", action: "chat" },
  { label: "ซื้อกล้องรุ่นไหนดี?", action: "chat", prompt: "ซื้อกล้องรุ่นไหนดี" },
  { label: "ขอเงินรางวัล/คืนเงินค่าสอบภาษา", action: "chat", prompt: "การขอรับเงินรางวัลและการคืนเงินค่าสอบวัดระดับภาษา ทำอย่างไร?" },
  { label: "นโยบาย/วิสัยทัศน์ของคณะ", action: "chat", prompt: "นโยบาย วิสัยทัศน์ ยุทธศาสตร์ วัฒนธรรมองค์กร และค่านิยม MCT ของคณะคืออะไร?" },
  { label: "ประกันอุบัติเหตุคุ้มครองอะไรบ้าง?", action: "chat" },
  { label: "คลินิกกำลังใจติดต่อได้ที่ไหน?", action: "chat" },
  { label: "แบบประเมินโรคซึมเศร้า 9Q", action: "assessment" },
  { label: "GPA 1.4 หน่วยกิต 50 จะพ้นสภาพไหม?", action: "chat" },
];

const complaintFormUrl = "https://forms.gle/HpJtisPWZLK8chAV9";
const spamLockKey = "ptech-chat-spam-lock-until";
const spamAttemptsKey = "ptech-chat-spam-attempts";
const spamShortAttemptsKey = "ptech-chat-spam-short-attempts";
const deviceIdKey = "ptech-chat-device-id";
const languageKey = "ptech-chat-response-language";

const responseLanguages: { value: ResponseLanguage; label: string; shortLabel: string; mark: string }[] = [
  { value: "th", label: "ภาษาไทย", shortLabel: "TH", mark: "" },
  { value: "en", label: "English", shortLabel: "EN", mark: "" },
  { value: "zh", label: "中文", shortLabel: "ZH", mark: "" },
];

const nineQQuestions = [
  "ท่านรู้สึกเบื่อ ไม่สนใจอยากทำอะไร",
  "ท่านรู้สึกไม่สบายใจ ซึมเศร้า ท้อแท้",
  "ท่านมีอาการหลับยาก หรือหลับ ๆ ตื่น ๆ หรือหลับมากไป",
  "ท่านรู้สึกเหนื่อยง่ายหรือไม่ค่อยมีแรง",
  "ท่านรู้สึกเบื่ออาหารหรือมีพฤติกรรมการกินที่มากเกินไป",
  "ท่านรู้สึกไม่ดีกับตัวเอง คิดว่าตัวเองล้มเหลว หรือทำให้ครอบครัวผิดหวัง",
  "ท่านมีสมาธิไม่ดีเวลาทำอะไร เช่น ดูโทรทัศน์ ฟังวิทยุ หรือทำงานที่ต้องใช้ความตั้งใจ",
  "ท่านพูดช้า ทำอะไรช้าลง จนคนอื่นสังเกตเห็นได้ หรือกระสับกระส่ายไม่สามารถอยู่นิ่งได้เหมือนที่เคยเป็น",
  "ท่านมีความคิดทำร้ายตนเอง หรือคิดว่าถ้าตายไปคงจะดี",
];

const nineQOptions = [
  { label: "ไม่มีเลย", score: 0 },
  { label: "เป็นบางวัน (1 - 7 วัน)", score: 1 },
  { label: "เป็นบ่อย (มากกว่า 7 วัน)", score: 2 },
  { label: "เป็นทุกวัน", score: 3 },
];

const ptechAvatar = "/ptech-avatar.webp";

function formatDate(value: string | null) {
  if (!value) return "ถาวร";
  return new Date(value).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" });
}

function formatFileSize(size: number | null) {
  if (!size) return "-";
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

function sourceLabel(type: KnowledgeDocument["source_type"]) {
  if (type === "pdf") return "PDF";
  if (type === "doc") return "DOC";
  if (type === "image") return "รูปภาพ";
  return "ข้อความ";
}

function categoryLabel(category: DocumentCategory) {
  return documentCategories.find((item) => item.value === category)?.label ?? "ฐานข้อมูลสาขา";
}

function sortDocumentsByExpiry(documents: KnowledgeDocument[]) {
  return [...documents].sort((a, b) => {
    const aTime = a.expires_at ? new Date(a.expires_at).getTime() : Number.POSITIVE_INFINITY;
    const bTime = b.expires_at ? new Date(b.expires_at).getTime() : Number.POSITIVE_INFINITY;
    if (aTime !== bTime) return aTime - bTime;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
}

function isFacultyRosterDocument(document: Pick<KnowledgeDocument, "title"> | EditState) {
  return document?.title === facultyRosterTitle;
}

function parseFacultyRows(text: string): FacultyRow[] {
  const rows: FacultyRow[] = [];
  let currentCurriculum = "";
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith("หลักสูตร:")) {
      currentCurriculum = line.replace(/^หลักสูตร:\s*/, "").trim();
      continue;
    }
    if (!line.startsWith("- ")) continue;
    const content = line.slice(2).trim();
    if (/^(ชื่อเล่น|ชื่อภาษาอังกฤษ|อีเมล\/ช่องทางติดต่อ|หมายเหตุเพิ่มเติม):/.test(content)) continue;
    const match = content.match(/^(.+?)\s+(.+?)(?:\s+\((.+)\))?$/);
    const details = (match?.[3] || "").split(";").map((item) => item.trim()).filter(Boolean);
    const detailValue = (label: string) => details.find((item) => item.startsWith(`${label}:`))?.replace(`${label}:`, "").trim() || "";
    const notes = details.filter((item) => !/^ชื่อเล่น:|^ชื่ออังกฤษ:|^โต๊ะทำงาน:/.test(item)).join("; ");
    rows.push({
      curriculum: currentCurriculum,
      position: match?.[1]?.trim() || "",
      name: match?.[2]?.trim() || content,
      nickname: detailValue("ชื่อเล่น"),
      englishName: detailValue("ชื่ออังกฤษ"),
      deskLocation: detailValue("โต๊ะทำงาน"),
      notes,
    });
  }
  return rows;
}

function serializeFacultyRows(rows: FacultyRow[]) {
  const grouped = rows.reduce<Record<string, FacultyRow[]>>((acc, row) => {
    const curriculum = row.curriculum.trim() || "ไม่ระบุหลักสูตร";
    acc[curriculum] = acc[curriculum] || [];
    acc[curriculum].push(row);
    return acc;
  }, {});

  const lines = ["AI READY ฝ่ายบริหาร รายชื่อคณาจารย์แยกตามหลักสูตรคณะเทคโนโลยีสื่อสารมวลชน"];
  for (const [curriculum, items] of Object.entries(grouped)) {
    lines.push("", `หลักสูตร: ${curriculum}`);
    for (const item of items) {
      const details = [
        item.notes.trim(),
        item.nickname.trim() ? `ชื่อเล่น: ${item.nickname.trim()}` : "",
        item.englishName.trim() ? `ชื่ออังกฤษ: ${item.englishName.trim()}` : "",
        item.deskLocation.trim() ? `โต๊ะทำงาน: ${item.deskLocation.trim()}` : "",
      ].filter(Boolean);
      lines.push(`- ${item.position.trim()} ${item.name.trim()}${details.length ? ` (${details.join("; ")})` : ""}`);
    }
  }
  lines.push(
    "",
    "แนวทางตอบนักศึกษา: ถ้าถามว่าอาจารย์ในหลักสูตรมีใครบ้าง ใครเป็นประธานหลักสูตร รายชื่อคณาจารย์ ชื่อเล่น ชื่อภาษาอังกฤษ หรือโต๊ะทำงานของอาจารย์ ให้ตอบจากรายชื่อในเอกสารนี้แบบแยกหลักสูตร กระชับ และบอกเฉพาะข้อมูลที่มี",
  );
  return lines.join("\n");
}

function renderChatContent(content: string, isUser: boolean) {
  const parts = content.split(/(https?:\/\/[^\s<>"')]+)/g);
  return parts.map((part, index) => {
    if (!/^https?:\/\//i.test(part)) return part;
    return (
      <a
        key={`${part}-${index}`}
        href={part}
        target="_blank"
        rel="noopener noreferrer"
        className={isUser ? "underline decoration-white/70 underline-offset-4" : "font-semibold text-[#dc2626] underline underline-offset-4"}
      >
        {part}
      </a>
    );
  });
}

function FlagIcon({ language }: { language: ResponseLanguage }) {
  if (language === "th") {
    return (
      <span className="flex h-4 w-6 overflow-hidden rounded-[2px] shadow-[inset_0_0_0_1px_rgba(13,27,46,0.16)]" aria-hidden="true">
        <span className="flex flex-1 flex-col">
          <span className="h-[14%] bg-[#a51931]" />
          <span className="h-[14%] bg-white" />
          <span className="h-[44%] bg-[#2d2a4a]" />
          <span className="h-[14%] bg-white" />
          <span className="h-[14%] bg-[#a51931]" />
        </span>
      </span>
    );
  }

  if (language === "en") {
    return (
      <span className="relative h-4 w-6 overflow-hidden rounded-[2px] bg-[#012169] shadow-[inset_0_0_0_1px_rgba(13,27,46,0.16)]" aria-hidden="true">
        <span className="absolute left-[-3px] top-[7px] h-[2px] w-8 rotate-[34deg] bg-white" />
        <span className="absolute left-[-3px] top-[7px] h-[2px] w-8 -rotate-[34deg] bg-white" />
        <span className="absolute left-[-3px] top-[7px] h-[1px] w-8 rotate-[34deg] bg-[#c8102e]" />
        <span className="absolute left-[-3px] top-[7px] h-[1px] w-8 -rotate-[34deg] bg-[#c8102e]" />
        <span className="absolute left-0 top-[6px] h-1 w-full bg-white" />
        <span className="absolute left-[10px] top-0 h-full w-1 bg-white" />
        <span className="absolute left-0 top-[7px] h-[2px] w-full bg-[#c8102e]" />
        <span className="absolute left-[11px] top-0 h-full w-[2px] bg-[#c8102e]" />
      </span>
    );
  }

  return (
    <span className="relative h-4 w-6 overflow-hidden rounded-[2px] bg-[#de2910] shadow-[inset_0_0_0_1px_rgba(13,27,46,0.16)]" aria-hidden="true">
      <span className="absolute left-[4px] top-[2px] text-[8px] leading-none text-[#ffde00]">★</span>
      <span className="absolute left-[12px] top-[2px] h-[2px] w-[2px] rounded-full bg-[#ffde00]" />
      <span className="absolute left-[15px] top-[5px] h-[2px] w-[2px] rounded-full bg-[#ffde00]" />
      <span className="absolute left-[15px] top-[9px] h-[2px] w-[2px] rounded-full bg-[#ffde00]" />
      <span className="absolute left-[12px] top-[12px] h-[2px] w-[2px] rounded-full bg-[#ffde00]" />
    </span>
  );
}

function toDateTimeLocal(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function interpretNineQ(score: number) {
  if (score <= 6) return "ปกติ/เศร้าเล็กน้อย";
  if (score <= 12) return "ซึมเศร้าเล็กน้อย";
  if (score <= 18) return "ซึมเศร้าปานกลาง";
  return "ซึมเศร้ารุนแรง";
}

function isNineQAtRisk(score: number, q9Score: number) {
  return score >= 7 || q9Score > 0;
}

function formatMonth(value: string) {
  const [year, month] = value.split("-").map(Number);
  if (!year || !month) return value;
  return new Date(year, month - 1, 1).toLocaleDateString("th-TH", { month: "short", year: "numeric" });
}

function formatLockRemaining(lockedUntil: number, now: number) {
  const seconds = Math.max(1, Math.ceil((lockedUntil - now) / 1000));
  if (seconds < 60) return `${seconds} วินาที`;
  return `${Math.ceil(seconds / 60)} นาที`;
}

function thinkingClass(providerMode: ProviderMode, providerRank: number | null) {
  if (providerMode === "deepseek") return "border-purple-200 bg-purple-50 text-purple-700";
  if (providerMode === "openrouter") return "border-amber-200 bg-amber-50 text-amber-700";
  if (providerMode !== "groq") return "border-emerald-200 bg-emerald-50 text-emerald-700";
  const rank = Math.max(1, Math.min(12, providerRank || 1));
  const scale = [
    "border-red-100 bg-red-50 text-red-500",
    "border-red-100 bg-red-50 text-red-600",
    "border-red-200 bg-red-50 text-red-600",
    "border-red-200 bg-red-100 text-red-700",
    "border-red-300 bg-red-100 text-red-700",
    "border-red-300 bg-red-100 text-red-800",
    "border-red-400 bg-red-100 text-red-800",
    "border-red-400 bg-red-200 text-red-800",
    "border-red-500 bg-red-200 text-red-900",
    "border-red-500 bg-red-200 text-red-900",
    "border-red-600 bg-red-200 text-red-950",
    "border-red-700 bg-red-300 text-red-950",
  ];
  return scale[rank - 1];
}

function getDeviceId() {
  if (typeof window === "undefined") return "";
  const existing = localStorage.getItem(deviceIdKey);
  if (existing) return existing;
  const next = crypto.randomUUID();
  localStorage.setItem(deviceIdKey, next);
  return next;
}

function getStoredLanguage(): ResponseLanguage {
  if (typeof window === "undefined") return "th";
  const value = localStorage.getItem(languageKey);
  return value === "en" || value === "zh" || value === "th" ? value : "th";
}

function parseStoredTimes(key: string) {
  if (typeof window === "undefined") return [];
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value.filter((item) => typeof item === "number") : [];
  } catch {
    return [];
  }
}

function checkLocalSpam(message: string, now: number) {
  const storedLock = Number(localStorage.getItem(spamLockKey) || 0);
  if (storedLock > now) return { blocked: true, lockedUntil: storedLock };

  const attempts = parseStoredTimes(spamAttemptsKey).filter((time) => now - time < 10_000);
  const shortAttempts = parseStoredTimes(spamShortAttemptsKey).filter((time) => now - time < 20_000);
  const compact = message.replace(/\s+/g, "");
  const tooFast = attempts.length > 0 && now - attempts[attempts.length - 1] < 1_200;

  attempts.push(now);
  if (compact.length <= 2) shortAttempts.push(now);
  localStorage.setItem(spamAttemptsKey, JSON.stringify(attempts));
  localStorage.setItem(spamShortAttemptsKey, JSON.stringify(shortAttempts));

  const shouldLock = tooFast || attempts.length > 5 || shortAttempts.length >= 3;
  if (!shouldLock) return { blocked: false, lockedUntil: 0 };

  const previousViolationCount = Number(localStorage.getItem("ptech-chat-spam-violations") || 0) + 1;
  localStorage.setItem("ptech-chat-spam-violations", String(previousViolationCount));
  const duration = previousViolationCount <= 1 ? 30_000 : previousViolationCount === 2 ? 2 * 60_000 : 10 * 60_000;
  const lockedUntil = now + duration;
  localStorage.setItem(spamLockKey, String(lockedUntil));
  return { blocked: true, lockedUntil };
}

export function PTechApp() {
  const [messages, setMessages] = useState<ChatMessage[]>([
    { role: "assistant", content: "สวัสดีค่ะ นี่พี่เทคนะ ถามมาได้เลย พี่จะตอบสั้น ๆ ให้เข้าใจง่ายค่ะ" },
  ]);
  const [input, setInput] = useState("");
  const [loadingChat, setLoadingChat] = useState(false);
  const [, setSources] = useState<Source[]>([]);
  const [adminEmail, setAdminEmail] = useState<string | null>(null);
  const [identity,setIdentity]=useState<{name:string;avatar:string|null}|null>(null);
  const [showLogin, setShowLogin] = useState(false);
  const [teachMode,setTeachMode]=useState(false);
  const [draft,setDraft]=useState<Draft|null>(null);
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editing, setEditing] = useState<EditState>(null);
  const [showDocumentModal, setShowDocumentModal] = useState(false);
  const [activeCategory, setActiveCategory] = useState<DocumentCategory>("branch");
  const [documentPage, setDocumentPage] = useState(1);
  const [adminError, setAdminError] = useState("");
  const [saving, setSaving] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [facultyRows, setFacultyRows] = useState<FacultyRow[]>([]);
  const [showNineQ, setShowNineQ] = useState(false);
  const [nineQStep, setNineQStep] = useState(0);
  const [nineQAnswers, setNineQAnswers] = useState<number[]>(Array(nineQQuestions.length).fill(-1));
  const [pendingNineQ, setPendingNineQ] = useState<NineQAssessment | null>(null);
  const [showNineQContact, setShowNineQContact] = useState(false);
  const [savingNineQContact, setSavingNineQContact] = useState(false);
  const [nineqAssessments, setNineqAssessments] = useState<NineQAssessment[]>([]);
  const [nineqMonthly, setNineqMonthly] = useState<NineQMonthlySummary[]>([]);
  const [appSettings, setAppSettings] = useState<AppSettings>({ deepseekCooldownEnabled: false, deepseekCooldownLimit: 1, groqEnabled: false, aiForceEnabled: false, aiForceStartOrder: null });
  const [savingSettings, setSavingSettings] = useState(false);
  const [providerMode, setProviderMode] = useState<ProviderMode>("gemini");
  const [providerRank, setProviderRank] = useState<number | null>(null);
  const [showAiUsage, setShowAiUsage] = useState(false);
  const [aiUsagePeriod, setAiUsagePeriod] = useState<AiUsagePeriod>("day");
  const [aiUsageRows, setAiUsageRows] = useState<AiUsageRow[]>([]);
  const [aiUsageTotal, setAiUsageTotal] = useState(0);
  const [loadingAiUsage, setLoadingAiUsage] = useState(false);
  const [deviceId] = useState(() => getDeviceId());
  const [responseLanguage, setResponseLanguage] = useState<ResponseLanguage>(() => getStoredLanguage());
  const [spamLockedUntil, setSpamLockedUntil] = useState(() => (typeof window === "undefined" ? 0 : Number(localStorage.getItem(spamLockKey) || 0)));
  const [nowMs, setNowMs] = useState(() => Date.now());
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeDocuments = useMemo(() => documents.filter((document) => !document.expires_at || new Date(document.expires_at) > new Date()), [documents]);
  const visibleDocuments = useMemo(
    () => sortDocumentsByExpiry(activeDocuments.filter((document) => document.category === activeCategory)),
    [activeDocuments, activeCategory],
  );
  const totalDocumentPages = Math.max(1, Math.ceil(visibleDocuments.length / documentsPerPage));
  const currentDocumentPage = Math.min(documentPage, totalDocumentPages);
  const pagedDocuments = visibleDocuments.slice((currentDocumentPage - 1) * documentsPerPage, currentDocumentPage * documentsPerPage);
  const selectedVisibleIds = selectedIds.filter((id) => visibleDocuments.some((document) => document.id === id));
  const isSpamLocked = spamLockedUntil > nowMs;
  const lockRemainingText = isSpamLocked ? formatLockRemaining(spamLockedUntil, nowMs) : "";

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    fetch("/api/admin/session")
      .then((response) => response.json())
      .then((data) => {
        if(data.authenticated){setIdentity({name:String(data.displayName||"ผู้ใช้ FTPHub"),avatar:data.avatar==="/api/profile/avatar"?data.avatar:null});if(data.canEdit===true)setAdminEmail(String(data.displayName||"ผู้ใช้ FTPHub"));}
      })
      .catch(() => null);
  }, []);

  function chooseResponseLanguage(language: ResponseLanguage) {
    setResponseLanguage(language);
    localStorage.setItem(languageKey, language);
  }

  async function updateAppSettings(nextSettings: AppSettings) {
    setSavingSettings(true);
    setAdminError("");
    try {
      const response = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(nextSettings),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Save settings failed");
      setAppSettings(data.settings);
      if (showAiUsage) void loadAiUsage(aiUsagePeriod);
    } catch (error) {
      setAdminError(error instanceof Error ? error.message : "Save settings failed");
    } finally {
      setSavingSettings(false);
    }
  }

  async function loadAiUsage(period: AiUsagePeriod = aiUsagePeriod) {
    setLoadingAiUsage(true);
    setAdminError("");
    try {
      const response = await fetch(`/api/admin/ai-usage?period=${period}`);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Load AI usage failed");
      setAiUsageRows(data.models ?? []);
      setAiUsageTotal(Number(data.total || 0));
      if (data.settings) setAppSettings(data.settings);
      setAiUsagePeriod(data.period ?? period);
    } catch (error) {
      setAdminError(error instanceof Error ? error.message : "Load AI usage failed");
    } finally {
      setLoadingAiUsage(false);
    }
  }

  function openAiUsage() {
    setShowAiUsage(true);
    void loadAiUsage("day");
  }

  async function submitChat(event?: FormEvent, preset?: string) {
    event?.preventDefault();
    const question = (preset || input).trim();
    if (!question || loadingChat) return;

    if (adminEmail && teachMode) {
      if(draft) return;
      setMessages(current=>[...current,{role:"user",content:question}]);setInput("");setLoadingChat(true);
      try{
        const response=await fetch("/api/admin/drafts",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({text:question})});
        const data=await response.json();
        if(!response.ok)throw new Error(data.error||"ไม่สามารถสร้างร่างได้");
        setDraft(data.draft);
        setMessages(current=>[...current,{role:"assistant",content:"พี่เทคเตรียมร่างข้อมูลแล้วค่ะ กรุณาตรวจชื่อ หมวด เนื้อหา และยืนยันในกล่องร่างด้านล่าง ขณะนี้ยังไม่ได้เผยแพร่"}]);
      }catch(error){setMessages(current=>[...current,{role:"assistant",content:error instanceof Error?error.message:"ไม่สามารถสร้างร่างได้"}]);}
      finally{setLoadingChat(false);}
      return;
    }

    const localBlock = checkLocalSpam(question, nowMs);
    if (localBlock.blocked) {
      setSpamLockedUntil(localBlock.lockedUntil);
      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          content: `ระบบล็อกการส่งข้อความชั่วคราว เพราะตรวจพบการส่งถี่เกินไปหรือข้อความสั้นรัว ๆ กรุณารอ ${formatLockRemaining(localBlock.lockedUntil, nowMs)} แล้วค่อยส่งใหม่นะคะ`,
        },
      ]);
      return;
    }

    const nextMessages: ChatMessage[] = [...messages, { role: "user", content: question }];
    setMessages(nextMessages);
    setInput("");
    setLoadingChat(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json", "x-client-id": deviceId || getDeviceId() },
        body: JSON.stringify({ messages: transmissibleMessages(nextMessages), clientId: deviceId || getDeviceId(), responseLanguage }),
      });
      const data = await response.json();
      if (response.status === 429 && data.lockedUntil) {
        const lockedUntil = Number(data.lockedUntil);
        localStorage.setItem(spamLockKey, String(lockedUntil));
        setSpamLockedUntil(lockedUntil);
        if (data.providerStatus === "deepseek" || data.providerStatus === "groq" || data.providerStatus === "openrouter") setProviderMode(data.providerStatus);
        if (typeof data.providerRank === "number") setProviderRank(data.providerRank);
        setMessages((current) => [
          ...current,
          {
            role: "assistant",
            content:
              data.reason === "deepseek-cooldown"
                ? `พี่เทคกำลังคุยกับน้องอีกคนอยู่ ขอให้รอคิวแปปนึงนะคะ อีกประมาณ ${formatLockRemaining(lockedUntil, nowMs)} ค่อยส่งใหม่นะ`
                : `ระบบล็อกการส่งข้อความชั่วคราว เพราะตรวจพบการส่งถี่เกินไป กรุณารอ ${formatLockRemaining(lockedUntil, nowMs)} แล้วค่อยส่งใหม่นะคะ`,
          },
        ]);
        return;
      }
      if (!response.ok) throw new Error(data.error || "Chat failed");
      if (data.providerStatus === "gemini" || data.providerStatus === "groq" || data.providerStatus === "openrouter" || data.providerStatus === "deepseek") setProviderMode(data.providerStatus);
      setProviderRank(typeof data.providerRank === "number" ? data.providerRank : null);
      if (data.cooldownLockedUntil) {
        localStorage.setItem(spamLockKey, String(data.cooldownLockedUntil));
        setSpamLockedUntil(Number(data.cooldownLockedUntil));
      }
      setSources(data.sources ?? []);
      setMessages((current) => [...current, { role: "assistant", content: data.answer }]);
    } catch {
      setMessages((current) => [...current, { role: "assistant", content: "ตอนนี้พี่ตอบไม่ได้ ลองถามใหม่อีกครั้งนะ" }]);
    } finally {
      setLoadingChat(false);
    }
  }

  function submitOnEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    void submitChat();
  }

  async function logout() {
    await fetch("/api/admin/logout", { method: "POST" });
    setAdminEmail(null);setIdentity(null);
    setTeachMode(false);setDraft(null);
    setDocuments([]);
    setNineqAssessments([]);
    setNineqMonthly([]);
    setSelectedIds([]);
    setEditing(null);
    setShowDocumentModal(false);
    setShowLogin(false);
  }

  async function submitCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setAdminError("");
    try {
      const response = await fetch("/api/admin/documents", { method: "POST", body: new FormData(event.currentTarget) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Save failed");
      event.currentTarget.reset();
      setShowDocumentModal(false);
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setAdminError(error instanceof Error ? error.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function submitEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    setSaving(true);
    setAdminError("");
    const form = new FormData(event.currentTarget);
    try {
      const text = editing && isFacultyRosterDocument(editing) ? serializeFacultyRows(facultyRows) : String(form.get("text") || "");
      const response = await fetch(`/api/admin/documents/${editing.id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: form.get("title"),
          text,
          expiresAt: String(form.get("expiresAt") || "") || null,
          notes: form.get("notes"),
          category: form.get("category"),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Update failed");
      setEditing(null);
      setFacultyRows([]);
      setShowDocumentModal(false);
      setRefreshKey((key) => key + 1);
    } catch (error) {
      setAdminError(error instanceof Error ? error.message : "Update failed");
    } finally {
      setSaving(false);
    }
  }

  async function deleteDocuments(ids: string[]) {
    if (!ids.length) return;
    setAdminError("");
    for (const id of ids) {
      const response = await fetch(`/api/admin/documents/${id}`, { method: "DELETE" });
      if (!response.ok) {
        const data = await response.json();
        setAdminError(data.error || "Delete failed");
        return;
      }
    }
    setDocuments((current) => current.filter((document) => !ids.includes(document.id)));
    setSelectedIds([]);
  }

  function toggleSelected(id: string) {
    setSelectedIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  }

  function openNineQ() {
    setNineQStep(0);
    setNineQAnswers(Array(nineQQuestions.length).fill(-1));
    setShowNineQ(true);
  }

  function handleFaqClick(item: FaqItem) {
    if (item.action === "assessment") {
      openNineQ();
      return;
    }
    if (item.action === "link" && item.href) {
      window.open(item.href, "_blank", "noopener,noreferrer");
      return;
    }
    void submitChat(undefined, item.prompt ?? item.label);
  }

  function setNineQAnswer(score: number) {
    setNineQAnswers((current) => current.map((value, index) => (index === nineQStep ? score : value)));
  }

  async function submitNineQ() {
    if(nineQAnswers.some(answer=>answer<0)) return;
    const total=nineQAnswers.reduce((sum,answer)=>sum+answer,0);
    const q9=nineQAnswers[8]??0;
    const level=interpretNineQ(total);
    setShowNineQ(false);
    const note=isNineQAtRisk(total,q9)?"แนะนำให้ติดต่อผู้เชี่ยวชาญหรือคลินิกกำลังใจเพื่อประเมินเพิ่มเติมนะคะ":"ดูแลตัวเองและติดตามอาการ หากยังไม่สบายใจควรติดต่อคลินิกกำลังใจนะคะ";
    const urgent=q9>0?" หากรู้สึกไม่ปลอดภัย กรุณาติดต่อคนที่ไว้ใจได้ทันที โทร 1323 หรือ 1669 กรณีฉุกเฉินค่ะ":"";
    setMessages(current=>[...current,{role:"user",localOnly:true,content:"แบบประเมินโรคซึมเศร้า 9Q"},{role:"assistant",localOnly:true,content:`คะแนนรวม ${total} · ${level}\nผลนี้เป็นการคัดกรอง ไม่ใช่การวินิจฉัยโรค ${note}${urgent}\nผลคำนวณบนอุปกรณ์นี้เท่านั้น ไม่ได้ส่งคำตอบไปยัง AI หรือฐานข้อมูล`}]);
  }

  return (
    <main className="min-h-screen bg-[linear-gradient(180deg,#f8fafc_0%,#eef3f8_52%,#ffffff_100%)] text-[#0d1b2e]">
      <div className="mx-auto flex min-h-screen w-full max-w-[1240px] flex-col px-4 py-4 sm:px-6">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#0d1b2e]/10 pb-4">
          <div className="flex items-center gap-3">
            <Image src={ptechAvatar} alt="พี่เทค" width={48} height={48} priority className="h-12 w-12 rounded-full border-2 border-white object-cover object-[50%_34%] shadow-md shadow-[#0d1b2e]/18" />
            <div>
              <h1 className="text-2xl font-semibold leading-tight tracking-normal">พี่เทค <span className="text-base font-medium text-[#42526a]">(Take Care)</span></h1>
            </div>
          </div>
          <div className="flex items-center gap-1 rounded-lg border border-white/80 bg-white/64 p-1 shadow-sm backdrop-blur-xl" aria-label="เลือกภาษาคำตอบ">
            {responseLanguages.map((language) => {
              const active = responseLanguage === language.value;
              return (
                <button
                  key={language.value}
                  type="button"
                  onClick={() => chooseResponseLanguage(language.value)}
                  className={`inline-flex h-9 items-center gap-1 rounded-md px-2.5 text-sm font-semibold transition ${
                    active ? "bg-[#0d1b2e] text-white shadow-sm" : "text-[#42526a] hover:bg-white/80 hover:text-[#0d1b2e]"
                  }`}
                  aria-pressed={active}
                  aria-label={language.label}
                  title={language.label}
                >
                  <FlagIcon language={language.value} />
                  <span className="hidden sm:inline">{language.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </header>

        <section className="py-4">
          <section className="flex min-h-[680px] flex-col overflow-hidden rounded-lg border border-white/70 bg-white/58 shadow-[0_22px_70px_rgba(13,27,46,0.12)] backdrop-blur-2xl">
            <div className="border-b border-[#0d1b2e]/10 bg-white/45 px-5 py-4 backdrop-blur-xl">
              <h2 className="text-lg font-semibold text-[#0d1b2e]">ห้องคุยกับพี่เทค</h2>
              <p className="text-sm font-medium text-[#0d1b2e]">สาขาวิชาเทคโนโลยีการผลิตภาพยนตร์และวิทยุโทรทัศน์</p>
              {isSpamLocked && (
                <div className="mt-3 rounded-md border border-[#dc2626]/20 bg-red-50 px-3 py-2 text-sm leading-6 text-[#7f1d1d]">
                  เครื่องนี้ถูกล็อกการส่งข้อความชั่วคราว กรุณารอ {lockRemainingText} เพื่อป้องกัน spam หรือการกดส่งรัว ๆ
                </div>
              )}
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
              {messages.map((message, index) => (
                <div key={`${message.role}-${index}`} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                  {message.role === "assistant" && (
                    <Image src={ptechAvatar} alt="พี่เทค" width={36} height={36} className="mr-2 mt-1 h-9 w-9 shrink-0 rounded-full border border-white object-cover object-[50%_34%] shadow-sm" />
                  )}
                  <div className={`max-w-[82%] whitespace-pre-wrap rounded-lg px-4 py-3 text-sm leading-7 shadow-sm ${message.role === "user" ? "bg-[#0d1b2e] text-white" : "border border-white/80 bg-white/72 text-[#0d1b2e] backdrop-blur-xl"}`}>
                    {message.role==="user"&&identity&&<div className="personalized-user"><span>{identity.name}</span>{identity.avatar?<img alt="" src={identity.avatar} onError={()=>setIdentity(current=>current?{...current,avatar:null}:null)}/>:<span className="personalized-avatar">{identity.name.trim().slice(0,1)||"F"}</span>}</div>}{renderChatContent(message.content, message.role === "user")}
                  </div>
                </div>
              ))}
              {loadingChat && (
                <div className={`inline-flex items-center gap-2 rounded-full border px-3 py-2 text-sm font-medium ${thinkingClass(providerMode, providerRank)}`}>
                  <Loader2 className="animate-spin" size={16} />
                  พี่เทคกำลังคิดคำตอบ
                </div>
              )}
              <div ref={bottomRef} />
            </div>

            {adminEmail && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#0d1b2e]/10 bg-white/45 px-4 py-3">
              <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={teachMode} onChange={e=>setTeachMode(e.target.checked)}/> เพิ่มความรู้ผ่านแชท</label><span className="text-xs text-[#42526a]">{teachMode?"สร้างร่างเท่านั้น ต้องตรวจและยืนยันก่อนเผยแพร่ · ห้ามข้อมูลส่วนบุคคล":"คุยกับพี่เทคตามปกติ"}</span></div>}
            <form onSubmit={submitChat} className="flex gap-2 border-t border-[#0d1b2e]/10 bg-white/45 p-4 backdrop-blur-xl">
              <textarea value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={submitOnEnter} rows={2} disabled={isSpamLocked} placeholder={teachMode?"พิมพ์ข้อมูลสาธารณะที่ต้องการเพิ่ม (สร้างร่างก่อน)":isSpamLocked ? `รออีก ${lockRemainingText} ก่อนส่งข้อความใหม่` : "พิมพ์คำถาม แล้วกด Enter เพื่อส่ง หรือ Shift+Enter เพื่อขึ้นบรรทัดใหม่"} className="min-h-12 flex-1 resize-none rounded-md border border-white/80 bg-white/75 px-3 py-3 text-sm leading-6 text-[#0d1b2e] outline-none backdrop-blur focus:border-[#dc2626] focus:ring-2 focus:ring-[#dc2626]/15 disabled:cursor-not-allowed disabled:opacity-60" />
              <button type="submit" disabled={loadingChat || isSpamLocked || Boolean(teachMode&&draft)} className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-[#dc2626] text-white shadow-sm shadow-[#dc2626]/25 transition hover:bg-[#b91c1c] disabled:opacity-50" aria-label="ส่งคำถาม">
                <Send size={18} />
              </button>
            </form>
          </section>

          <div className="mt-3 rounded-lg border border-white/70 bg-white/62 px-4 py-3 shadow-sm backdrop-blur-xl">
            <div className="mb-2 text-xs font-semibold uppercase text-[#42526a]">FAQ</div>
            <div className="flex flex-wrap gap-2">
              {faqItems.map((item) => (
                <button key={item.label} onClick={() => handleFaqClick(item)} className="rounded-md border border-[#0d1b2e]/10 bg-white/70 px-3 py-1.5 text-xs text-[#0d1b2e] transition hover:border-[#dc2626]/35 hover:bg-white">
                  {item.label}
                </button>
              ))}
            </div>
            <button
              onClick={() => window.open(complaintFormUrl, "_blank", "noopener,noreferrer")}
              className="mt-3 inline-flex w-full items-center justify-center rounded-md bg-[#dc2626] px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-[#dc2626]/20 transition hover:bg-[#b91c1c] sm:w-auto"
            >
              แบบฟอร์มรับเรื่องร้องเรียนและข้อเสนอแนะ
            </button>
          </div>
        </section>

        {adminEmail && <KnowledgeAdmin email={adminEmail} draft={draft} onDraftClose={()=>setDraft(null)} />}

        {showLogin && !identity && (
          <section className="mb-4 rounded-lg border border-[#0d1b2e]/10 bg-white/80 p-4 shadow-sm backdrop-blur-xl">
            <p className="text-sm leading-6">เข้าสู่ระบบด้วยบัญชี FTPHub เพื่อใช้ชื่อและรูปโปรไฟล์ของคุณ</p>
            <a href="/api/admin/sso/login" className="mt-3 inline-flex items-center justify-center gap-2 rounded-md bg-[#0d1b2e] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#162b48]"><LogIn size={16}/> Login ด้วย FTPHub</a>
            {adminError && <div className="mt-3 rounded-md bg-red-50 p-3 text-sm leading-6 text-red-700">{adminError}</div>}
          </section>
        )}

        {showNineQ && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0d1b2e]/45 p-4 backdrop-blur-sm">
            <section className="max-h-[92vh] w-full max-w-[720px] overflow-hidden rounded-lg border border-white/70 bg-white/92 shadow-[0_24px_80px_rgba(13,27,46,0.24)] backdrop-blur-xl">
              <div className="flex items-start justify-between gap-4 border-b border-[#0d1b2e]/10 px-5 py-4">
                <div>
                  <h2 className="text-lg font-semibold text-[#0d1b2e]">แบบประเมินโรคซึมเศร้า 9Q</h2>
                  <p className="mt-1 text-sm leading-6 text-[#42526a]">
                    ใช้เพื่อคัดกรองและติดตามความรุนแรงของอาการ ไม่สามารถแทนการประเมินและวินิจฉัยทางคลินิกได้ กรุณาเลือกตอบจากความรู้สึกในช่วงสองสัปดาห์ที่ผ่านมา
                  </p>
                </div>
                <button onClick={() => setShowNineQ(false)} className="rounded-md border border-[#0d1b2e]/10 p-2 text-[#42526a] hover:bg-[#eef3f8]" aria-label="ปิดแบบประเมิน">
                  <X size={16} />
                </button>
              </div>

              <div className="overflow-y-auto px-5 py-5">
                <div className="mb-4 flex items-center justify-between text-sm text-[#42526a]">
                  <span>คำถามที่ {nineQStep + 1} จาก {nineQQuestions.length}</span>
                  <span>ตอบแล้ว {nineQAnswers.filter((answer) => answer >= 0).length}/{nineQQuestions.length}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-[#eef3f8]">
                  <div className="h-full rounded-full bg-[#0d1b2e]" style={{ width: `${((nineQStep + 1) / nineQQuestions.length) * 100}%` }} />
                </div>

                <h3 className="mt-6 text-xl font-semibold leading-8 text-[#0d1b2e]">{nineQQuestions[nineQStep]}</h3>
                <div className="mt-5 grid gap-3">
                  {nineQOptions.map((option) => (
                    <button
                      key={option.score}
                      onClick={() => setNineQAnswer(option.score)}
                      className={`rounded-lg border px-4 py-3 text-left text-sm leading-6 transition ${
                        nineQAnswers[nineQStep] === option.score
                          ? "border-[#0d1b2e] bg-[#0d1b2e] text-white"
                          : "border-[#0d1b2e]/12 bg-white/75 text-[#0d1b2e] hover:border-[#dc2626]/40 hover:bg-white"
                      }`}
                    >
                      <span className="font-medium">{option.label}</span>
                      <span className="ml-2 text-xs opacity-75">{option.score} คะแนน</span>
                    </button>
                  ))}
                </div>

                {nineQStep === 8 && nineQAnswers[8] > 0 && (
                  <div className="mt-4 rounded-lg border border-[#dc2626]/20 bg-red-50 px-4 py-3 text-sm leading-6 text-[#7f1d1d]">
                    ถ้าข้อนี้มีคำตอบมากกว่า “ไม่มีเลย” และตอนนี้รู้สึกไม่ปลอดภัย กรุณาติดต่อคนใกล้ตัวทันที หรือโทร 1323 สายด่วนสุขภาพจิต / 1669 ฉุกเฉิน
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#0d1b2e]/10 px-5 py-4">
                <button
                  onClick={() => setNineQStep((step) => Math.max(0, step - 1))}
                  disabled={nineQStep === 0}
                  className="rounded-md border border-[#0d1b2e]/15 bg-white/80 px-4 py-2 text-sm font-medium text-[#0d1b2e] disabled:opacity-40"
                >
                  ย้อนกลับ
                </button>
                {nineQStep < nineQQuestions.length - 1 ? (
                  <button
                    onClick={() => setNineQStep((step) => Math.min(nineQQuestions.length - 1, step + 1))}
                    disabled={nineQAnswers[nineQStep] < 0}
                    className="rounded-md bg-[#0d1b2e] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
                  >
                    ไปคำถามถัดไป
                  </button>
                ) : (
                  <button
                    onClick={submitNineQ}
                    disabled={nineQAnswers.some((answer) => answer < 0)}
                    className="rounded-md bg-[#dc2626] px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
                  >
                    ส่งคำตอบและให้พี่เทคแนะนำ
                  </button>
                )}
              </div>
            </section>
          </div>
        )}

        <footer className="flex flex-col items-center gap-3 border-t border-[#0d1b2e]/10 py-4 text-center text-sm text-[#42526a]">
          {identity ? (
            <button onClick={logout} className="inline-flex items-center gap-2 rounded-md border border-[#0d1b2e]/15 bg-white/75 px-3 py-2 text-sm text-[#0d1b2e] shadow-sm backdrop-blur hover:bg-white">
              <LogOut size={16} /> ออกจากระบบ FTPHub
            </button>
          ) : (
            <button onClick={() => setShowLogin((value) => !value)} className="inline-flex items-center gap-2 rounded-md border border-[#0d1b2e]/15 bg-white/75 px-3 py-2 text-sm text-[#0d1b2e] shadow-sm backdrop-blur hover:bg-white">
              <LogIn size={16} /> Login FTPHub
            </button>
          )}
          <div>Developed by Phubet Chitapanya</div>
        </footer>
      </div>
    </main>
  );
}


