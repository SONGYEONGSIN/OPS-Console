import { kstFormat } from "@/lib/kst-format";
import { renderReportMail, type ReportMail } from "./report-mail/layout";
import type { AutomationRunEntry } from "./types";

/**
 * 자동화 실패 즉시 알림 — 판정과 렌더 (순수). 발송은 report-send.ts.
 *
 * 소음 억제가 핵심이다. 입금 매칭은 매시간 돌아서, 장애가 하루 이어지면 같은 실패로
 * 24통이 온다. 그래서 **직전 실행도 실패였으면 다시 보내지 않는다** — 첫 실패만 알리고,
 * 지속 중인 장애는 일일 보고가 매일 상기시킨다.
 */

/** 실패 알림 메일의 고정 글 — 윤문은 여기만 고친다. */
export const FAILURE_COPY = {
  subject: (job: string) => `${job} 실패`,
  /** 받은편지함 목록에서 제목 다음에 보이는 글 */
  preheader: (job: string, reason: string) => `${job} 실패 · ${reason}`,
  /** 작은 줄 「운영부 상황실 · {kind} · 날짜」 */
  kind: "자동화 실패 알림",
  title: (job: string) => `${job} 실패`,
  notes: [
    "자동화가 실패하면 바로 알려드립니다.",
    "같은 실패가 이어지면 처음 한 번만 보냅니다.",
  ],
  section: "실패 내용",
  reasonLabel: "사유",
  timeLabel: "시각",
  noReason: "사유 없음",
} as const;

/**
 * `recent`는 해당 잡의 최신순 실행 기록(첫 원소 = 방금 기록한 이번 실행).
 * skipped(자동 실행 OFF로 건너뛴 호출)는 실행으로 치지 않는다 — 사이에 끼었다고
 * '직전 실패' 판정이 흐려지면 억제가 무력해진다.
 */
export function shouldNotifyFailure(recent: AutomationRunEntry[]): boolean {
  const [current, previous] = recent.filter((r) => !r.skipped);
  if (!current || current.ok) return false;
  return !previous || previous.ok;
}

const KST = "Asia/Seoul";

function formatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return kstFormat({
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

/** 글은 escape 하지 않고 넘긴다 — 틀(layout)이 전부 escape 한다 */
export function renderFailureMail(
  label: string,
  entry: AutomationRunEntry,
  now: Date,
): ReportMail {
  const reason = entry.message || FAILURE_COPY.noReason;
  return renderReportMail(
    {
      subject: FAILURE_COPY.subject(label),
      preheader: FAILURE_COPY.preheader(label, reason),
      kind: FAILURE_COPY.kind,
      title: FAILURE_COPY.title(label),
      notes: [...FAILURE_COPY.notes],
      sections: [
        {
          title: FAILURE_COPY.section,
          rows: [
            { label: FAILURE_COPY.reasonLabel, values: [reason] },
            {
              label: FAILURE_COPY.timeLabel,
              values: [formatTime(entry.ranAt)],
            },
          ],
        },
      ],
    },
    now,
  );
}
