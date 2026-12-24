import {
  renderReportMail,
  type ReportMail,
} from "@/features/automations/report-mail/layout";
import type { ReportSendResult } from "@/features/automations/report-send";

/**
 * 주간 브리핑 초안 알림 — 초안이 섰다는 것과 미리보기 링크를 본인 메일로 알린다.
 *
 * 그룹채팅 티저가 아니다. 사람이 미리보기로 확인하고 자동화 페이지에서 [발행] 해야
 * 팀에 나간다(`publishStagedDraft`). 섹션이 없는 메일이라 머리 아래 띠 하나로 끝난다.
 */

/** 초안 알림 메일의 고정 글 — 윤문은 여기만 고친다. */
export const BRIEFING_DRAFT_COPY = {
  /** 작은 줄 「운영부 상황실 · {kind} · 날짜」 */
  kind: "주간 브리핑",
  subject: (issueNo: number) => `주간 브리핑 초안 #${issueNo}호가 준비됐습니다`,
  title: (issueNo: number) => `초안 #${issueNo}호가 준비됐습니다`,
  /** 미리보기 글이자 안내 줄 */
  guide: "확인 후 자동화 페이지에서 발행하세요.",
  action: "미리보기 열기",
  /** 실행 기록(automation_runs) 꼬리 — 메일 밖 글. 알림을 못 보냈을 때만 붙는다 */
  run: {
    dryRun: "알림 메일 DRY RUN",
    failed: "알림 메일 실패",
  },
} as const;

const C = BRIEFING_DRAFT_COPY;

/** `url` 은 `briefingUrl(token)` 그대로 — 확인한 링크가 곧 팀에 나가는 링크다. */
export function briefingDraftMail(
  input: { issueNo: number; url: string },
  now: Date,
): ReportMail {
  return renderReportMail(
    {
      subject: C.subject(input.issueNo),
      preheader: C.guide,
      kind: C.kind,
      title: C.title(input.issueNo),
      notes: [C.guide],
      action: { href: input.url, label: C.action },
      sections: [],
    },
    now,
  );
}

/** 초안 실행 기록 꼬리 — 보냈으면 없고, DRY RUN·실패면 그 사정을 짧게 */
export function draftNoticeNote(notice: ReportSendResult): string {
  if (notice.sent) return "";
  if (notice.dryRun) return ` · ${C.run.dryRun}`;
  return ` · ${C.run.failed}${notice.error ? `: ${notice.error}` : ""}`;
}
