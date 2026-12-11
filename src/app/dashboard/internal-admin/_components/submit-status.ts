import type { SubmissionStatus } from "@/features/sms-sender/submit/schemas";
import { BADGE_TONE } from "@/app/dashboard/_components/inspector/list-variants/badge-tone";
import { kstFormat } from "@/lib/kst-format";
import { BADGE_BOX } from "./doc-mark";

/**
 * 검증 상태 → 화면 글자. 대기와 판독을 갈라 적는다 — 하나로 '검증 중' 이라 적었더니
 * 회사 PC 가 안 가져가서 멈춘 것인지 판독 중인지 화면에서 알 수 없었다(2026-12-11).
 */
export const SUBMIT_STATUS_LABEL: Record<SubmissionStatus, string> = {
  unverified: "미검증",
  queued: "대기 중",
  verifying: "판독 중",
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

const HHMM = kstFormat({ hour: "2-digit", minute: "2-digit" });

type ProgressInput = {
  status: SubmissionStatus;
  requestedAt: string | null;
  claimedAt: string | null;
  stalled: boolean;
};

const minutesSince = (iso: string, now: number) =>
  Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000));

/** 검증이 지금 어디까지 왔는지 한 줄. 대기·판독 중이 아니면 null. */
export function verifyProgress(row: ProgressInput, now: number): string | null {
  if (row.status === "queued" && row.requestedAt) {
    const m = minutesSince(row.requestedAt, now);
    return row.stalled
      ? `회사 PC가 ${m}분째 가져가지 않습니다 — 판독 프로그램 등록과 PC 전원을 확인하세요`
      : `회사 PC가 가져가길 기다리는 중 (요청 ${HHMM.format(new Date(row.requestedAt))}, ${m}분째)`;
  }
  if (row.status === "verifying" && row.claimedAt) {
    const m = minutesSince(row.claimedAt, now);
    return row.stalled
      ? `판독이 ${m}분째 끝나지 않습니다 — 회사 PC를 확인하세요`
      : `회사 PC가 판독하는 중 (${HHMM.format(new Date(row.claimedAt))} 시작, ${m}분째)`;
  }
  return null;
}
