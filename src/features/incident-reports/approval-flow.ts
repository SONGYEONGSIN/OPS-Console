import type { ReportStatus } from "./schemas";

/**
 * 경위서 결재 단계 판정 — 팀장 → 부장 2단계(같은 사람이면 한 번).
 * 액션(승인·반려 권한), 결재 큐, 인스펙터 버튼이 모두 이 함수를 쓴다 — 갈리면 버튼은 보이는데
 * 누르면 '권한 없음' 이 된다.
 * 설계: docs/superpowers/specs/2026-12-10-incident-report-director-approval-design.md
 */
type Stage = {
  status: ReportStatus;
  approver_email: string | null;
  director_email: string | null;
};

/** 지금 단계에서 승인·반려할 사람. 승인 대기가 아니면 null. */
export function currentApproverEmail(r: Stage): string | null {
  if (r.status === "pending_approval") return r.approver_email;
  if (r.status === "pending_director") return r.director_email;
  return null;
}

/**
 * 팀장 승인 뒤 다음 상태. 부장이 따로 있으면 부장 승인 대기, 팀장이 부장을 겸하거나
 * 부장 메일이 없으면 바로 승인 — 아무도 승인할 수 없는 대기를 만들지 않는다.
 */
export function statusAfterTeamApproval(
  r: Pick<Stage, "approver_email" | "director_email">,
): "pending_director" | "approved" {
  if (!r.director_email || r.director_email === r.approver_email) {
    return "approved";
  }
  return "pending_director";
}
