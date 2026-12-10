import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * 부장 승인 단계 마이그레이션 원문 대조 — 상태 CHECK·부장 메일 칼럼·backfill.
 * director_email 은 결재 칸이라 authenticated 에 grant 하면 안 된다(쓰기 잠금 원칙).
 * 설계: docs/superpowers/specs/2026-12-10-incident-report-director-approval-design.md
 */
const FILE = join(
  process.cwd(),
  "supabase",
  "migrations",
  "20261210_incident_reports_director_approval.sql",
);

function sql(): string {
  return readFileSync(FILE, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/--[^\n]*/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

describe("20261210 경위서 부장 승인 마이그레이션", () => {
  it("한 트랜잭션이다", () => {
    expect(sql()).toMatch(/\bbegin;.*\bcommit;/);
  });

  it("상태 CHECK 를 다시 만들어 pending_director 를 더한다", () => {
    const s = sql();
    expect(s).toContain(
      "drop constraint if exists incident_reports_status_check",
    );
    expect(s).toMatch(
      /add constraint incident_reports_status_check check \( ?status in \( ?'draft', ?'pending_approval', ?'pending_director', ?'approved', ?'rejected', ?'sent' ?\) ?\)/,
    );
  });

  it("director_email 칼럼을 더하고 authenticated 에 grant 하지 않는다", () => {
    const s = sql();
    expect(s).toContain("add column if not exists director_email text");
    expect(s).not.toMatch(/grant[^;]*director_email/);
  });

  it("아직 결재가 끝나지 않은 행만 부장 메일을 이름으로 채운다(영업팀 부장 제외)", () => {
    expect(sql()).toMatch(
      /update public\.incident_reports r set director_email = o\.email from public\.operators o where o\.name = r\.director_name and o\.role = '부장' and coalesce\(o\.team, ?''\) <> '영업팀' and r\.director_email is null and r\.status in \( ?'draft', ?'pending_approval', ?'rejected' ?\)/,
    );
  });

  it("팀장 승인 시각 칼럼을 더하고 authenticated 에 grant 하지 않는다", () => {
    const s = sql();
    expect(s).toContain("add column if not exists team_approved_at timestamptz");
    expect(s).not.toMatch(/grant[^;]*team_approved_at/);
  });

  it("스키마 캐시를 다시 읽힌다", () => {
    expect(sql()).toContain("notify pgrst, 'reload schema'");
  });
});
