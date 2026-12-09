import type { ReportStatus } from "@/features/ops-weekly/constants";

type Props = {
  mode: "mine" | "all";
  /** 남의 보고서를 보는 중이면 그 사람 이름 — 줄 앞에 붙는다 */
  ownerName: string | null;
  reportStatus: ReportStatus | null;
  returnReason: string | null;
  autoCount: number;
  manualCount: number;
  submittedCount: number;
  writerCount: number;
  dutyName: string | null;
  /** 미제출자 이름 — 남의 보고서를 볼 권한이 없으면 서버가 null 로 보낸다 */
  pendingNames: string[] | null;
};

function statusLabel(status: ReportStatus, reason: string | null): string {
  if (status === "draft") return "작성 중";
  if (status === "submitted") return "제출완료";
  return reason ? `다시 작성 요청 — ${reason}` : "다시 작성 요청";
}

/** 줄에 놓을 문구들 — 순서가 곧 화면 순서다. */
function segmentsOf(p: Props): string[] {
  const owner = p.ownerName ? [`${p.ownerName}님의 보고서`] : [];
  const status =
    p.mode === "mine" && p.reportStatus
      ? [statusLabel(p.reportStatus, p.returnReason)]
      : [];
  const counts =
    p.mode === "mine"
      ? [`자동 ${p.autoCount}건 · 직접 ${p.manualCount}건`]
      : [];
  const duty = p.dutyName ? [`당번 ${p.dutyName}`] : [];
  // 0명을 지우면 '다 냈다' 와 '안 보여 준다' 가 화면에서 같아진다 — 0명이면 그렇다고 적는다.
  const pending =
    p.mode === "all" && p.pendingNames !== null
      ? [
          p.pendingNames.length === 0
            ? "미제출 없음"
            : `미제출: ${p.pendingNames.join(", ")}`,
        ]
      : [];
  return [
    ...owner,
    ...status,
    ...counts,
    `제출 ${p.submittedCount}/${p.writerCount}`,
    ...duty,
    ...pending,
  ];
}

/**
 * 대시보드 맨 위 한 줄 요약(E안의 요약 자리). 문구마다 한 텍스트 노드에 담는다 —
 * 쪼개면 읽는 문장은 같아 보여도 그 문장을 텍스트로 집을 수 없다.
 */
export function DashStatusLine(props: Props) {
  const segments = segmentsOf(props);
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink tabular-nums">
      {segments.map((text, i) => (
        <span key={text} className="flex items-center gap-x-2">
          {i > 0 ? (
            <span aria-hidden="true" className="text-faint">
              ·
            </span>
          ) : null}
          <span
            className={i === 0 && props.ownerName ? "font-bold" : undefined}
          >
            {text}
          </span>
        </span>
      ))}
    </p>
  );
}
