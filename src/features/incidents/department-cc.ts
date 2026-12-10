import type { IncidentDepartment } from "./schemas";

/**
 * 담당부서별 고정 참조 — 운영2팀 사고도 허승철 부장이 참조로 받는다(사용자 지시 2026-12-10).
 * 운영1팀은 허승철 부장이 받는 사람이라 없다. 메일(`cc.ts` 의 `withDepartmentCc`)과
 * 작성·보기 화면이 이 값 하나를 쓴다 — 화면은 클라이언트라 서버 모듈을 끌고 오지 않게 따로 둔다.
 */
const DEPARTMENT_CC: Partial<
  Record<IncidentDepartment, { email: string; name: string }>
> = {
  "운영부-운영2팀": { email: "alcure23@jinhakapply.com", name: "허승철" },
};

export function departmentCc(
  department: IncidentDepartment,
): { email: string; name: string } | null {
  return DEPARTMENT_CC[department] ?? null;
}
