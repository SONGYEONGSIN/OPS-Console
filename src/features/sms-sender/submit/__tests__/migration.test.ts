import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * 학교 제출서류 발송 상태 표 — 쓰기는 서버(service_role)만.
 * 설계: docs/superpowers/specs/2026-12-10-sms-doc-submit-mail-design.md
 */
const FILE = join(
  process.cwd(),
  "supabase",
  "migrations",
  "20261210b_sms_doc_submissions.sql",
);

function sql(): string {
  return readFileSync(FILE, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/--[^\n]*/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

describe("20261210b sms_doc_submissions 마이그레이션", () => {
  it("한 트랜잭션이고 스키마를 다시 읽게 한다", () => {
    expect(sql()).toMatch(/\bbegin;.*\bcommit;/);
    expect(sql()).toContain("notify pgrst, 'reload schema'");
  });

  it("표를 만들고 파일 id 가 기본키다", () => {
    const s = sql();
    expect(s).toContain(
      "create table if not exists public.sms_doc_submissions",
    );
    expect(s).toMatch(/drive_item_id text primary key/);
  });

  it("상태 CHECK 는 일곱 값(발송 선점 sending 포함)", () => {
    expect(sql()).toMatch(
      /status in \( ?'unverified', ?'queued', ?'verifying', ?'passed', ?'failed', ?'sending', ?'sent' ?\)/,
    );
  });

  it("RLS 를 켜고 authenticated 는 읽기만", () => {
    const s = sql();
    expect(s).toContain(
      "alter table public.sms_doc_submissions enable row level security",
    );
    expect(s).toContain(
      "grant select on public.sms_doc_submissions to authenticated",
    );
    expect(s).not.toMatch(
      /grant [^;]*(insert|update|delete)[^;]*to authenticated/,
    );
    expect(s).toContain(
      "grant all on public.sms_doc_submissions to service_role",
    );
  });
});
