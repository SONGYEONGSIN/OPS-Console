import type { SubmissionStatus } from "@/features/sms-sender/submit/schemas";
import { BADGE_TONE } from "@/app/dashboard/_components/inspector/list-variants/badge-tone";
import { BADGE_BOX } from "./doc-mark";

/** 검증 상태 → 화면 글자. 큐에 쌓였든 판독 중이든 사람에게는 같은 '검증 중'이다. */
export const SUBMIT_STATUS_LABEL: Record<SubmissionStatus, string> = {
  unverified: "미검증",
  queued: "검증 중…",
  verifying: "검증 중…",
  passed: "통과",
  failed: "실패",
  sending: "발송 중…",
  sent: "발송완료",
};

const TONE: Record<SubmissionStatus, string> = {
  unverified: BADGE_TONE.idle,
  queued: BADGE_TONE.progress,
  verifying: BADGE_TONE.progress,
  passed: BADGE_TONE.done,
  failed: BADGE_TONE.attention,
  sending: BADGE_TONE.progress,
  sent: BADGE_TONE.done,
};

export function submitStatusBadge(status: SubmissionStatus): string {
  return `${BADGE_BOX} ${TONE[status]}`;
}

/**
 * 다시 검증을 걸 수 있는 상태. 통과한 파일도 포함한다 — 통과 뒤 파일이 바뀌면 발송이
 * '다시 검증하세요' 로 막히는데 버튼이 없으면 막다른 길이다.
 */
export function canRequestVerify(status: SubmissionStatus): boolean {
  return status === "unverified" || status === "failed" || status === "passed";
}

/** 목록 폴더 안 위치 — 빈 값은 `03. 학교별 제출 서류` 바로 아래다. */
export function folderLabel(folder: string): string {
  return folder === "" ? "최상위" : folder;
}
