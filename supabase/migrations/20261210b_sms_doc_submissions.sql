-- 내부관리자 '학교 제출서류 발송' — Teams `03. 학교별 제출 서류` 통합 PDF 한 개당 한 줄.
-- 검증(회사 PC 판독 → 서버 판정)과 세종 발송 상태를 담는다.
-- 쓰기는 서버(service_role)만. 화면은 읽기만 한다.
-- sending: 발송을 한 사람이 선점한 상태 — 두 사람이 동시에 눌러 세종에 두 통 가지 않게.
-- 설계: docs/superpowers/specs/2026-12-10-sms-doc-submit-mail-design.md
begin;

create table if not exists public.sms_doc_submissions (
  drive_item_id text primary key,
  school text not null,
  file_name text not null,
  status text not null default 'unverified'
    check (status in ('unverified', 'queued', 'verifying', 'passed', 'failed', 'sending', 'sent')),
  verified_etag text,
  verify_result jsonb,
  claimed_at timestamptz,
  verified_at timestamptz,
  sent_at timestamptz,
  sent_by text,
  sent_message_id text,
  sent_to text[],
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists sms_doc_submissions_status_idx
  on public.sms_doc_submissions (status);

alter table public.sms_doc_submissions enable row level security;

drop policy if exists sms_doc_submissions_read on public.sms_doc_submissions;
create policy sms_doc_submissions_read on public.sms_doc_submissions
  for select to authenticated using (true);

grant select on public.sms_doc_submissions to authenticated;
grant all on public.sms_doc_submissions to service_role;

notify pgrst, 'reload schema';

commit;
