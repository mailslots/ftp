PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS ptech_knowledge_documents (
 id TEXT PRIMARY KEY,title TEXT NOT NULL,source_type TEXT NOT NULL CHECK(source_type IN ('pdf','doc','image','text')),mime_type TEXT,file_path TEXT,file_size INTEGER,extracted_text TEXT,notes TEXT,
 category TEXT NOT NULL DEFAULT 'other' CHECK(category IN ('branch','academic','student_development','academic_staff','administration','other')),
 effective_at TEXT,expires_at TEXT,deleted_at TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 publication_state TEXT NOT NULL DEFAULT 'pending_review' CHECK(publication_state IN ('pending_review','published','private','archived')),
 published_by TEXT,published_at TEXT
);
CREATE TABLE IF NOT EXISTS ptech_knowledge_chunks (
 id TEXT PRIMARY KEY,document_id TEXT NOT NULL REFERENCES ptech_knowledge_documents(id) ON DELETE CASCADE,chunk_index INTEGER NOT NULL,content TEXT NOT NULL,created_at TEXT NOT NULL,
 UNIQUE(document_id,chunk_index)
);
CREATE INDEX IF NOT EXISTS ptech_doc_active ON ptech_knowledge_documents(publication_state,deleted_at,expires_at,category);
CREATE INDEX IF NOT EXISTS ptech_chunk_doc ON ptech_knowledge_chunks(document_id);
CREATE TABLE IF NOT EXISTS ptech_knowledge_drafts (
 id TEXT PRIMARY KEY,owner_subject TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL,category TEXT NOT NULL,
 effective_at TEXT,expires_at TEXT,source TEXT,source_type TEXT NOT NULL DEFAULT 'text',source_file_path TEXT,source_file_size INTEGER,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 replaces_document_id TEXT,replaces_updated_at TEXT,
 state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','published','cancelled')),document_id TEXT,
 CHECK(category IN ('branch','academic','student_development','academic_staff','administration','other'))
);
CREATE TABLE IF NOT EXISTS ptech_knowledge_audit(id TEXT PRIMARY KEY,actor_subject TEXT NOT NULL,action TEXT NOT NULL,document_id TEXT,draft_id TEXT,at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ptech_ai_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ptech_ai_usage(day TEXT NOT NULL,provider TEXT NOT NULL,count INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(day,provider));
CREATE TABLE IF NOT EXISTS ptech_chat_limits(bucket TEXT PRIMARY KEY,window INTEGER NOT NULL,hits INTEGER NOT NULL);
-- Archive only. No runtime routes read, write, or enumerate this sensitive table.
CREATE TABLE IF NOT EXISTS ptech_nineq_assessments (
 id TEXT PRIMARY KEY,client_id TEXT,total_score INTEGER NOT NULL,severity TEXT NOT NULL,severity_label TEXT NOT NULL,q9_score INTEGER NOT NULL,answers TEXT NOT NULL,is_at_risk INTEGER NOT NULL DEFAULT 0,
 voluntary_name TEXT,voluntary_year TEXT,voluntary_group TEXT,voluntary_phone TEXT,consent_contact INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
);
