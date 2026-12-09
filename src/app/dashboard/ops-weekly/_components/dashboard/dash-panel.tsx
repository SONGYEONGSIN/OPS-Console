import type { ReactNode } from "react";

/**
 * 대시보드 패널 껍데기 — E안의 `.panel` 하나를 모든 칸이 같이 쓴다(테두리·안쪽 여백·세로 흐름).
 * 같은 줄 패널은 줄 높이를 꽉 채우고(h-full), 넘치는 내용은 `DashScroll` 안에서만 스크롤한다 —
 * 그래야 칸 하나의 내용이 길어져도 줄 전체 그리드가 들쭉날쭉하지 않는다.
 */
export const DASH_PANEL_CLASS =
  "flex h-full min-h-0 min-w-0 flex-col border border-line-soft bg-situation-bg p-5";

/** 패널 머리줄 — 왼쪽 제목, 오른쪽 보조(건수·범례·토글). E안 `.panel-head`. */
export function DashPanelHead(props: {
  title: string;
  /** 카드(KPI)는 줄 안 제목이라 h3 */
  level?: 2 | 3;
  children?: ReactNode;
}) {
  const H = props.level === 3 ? "h3" : "h2";
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3.5 gap-y-1">
      {/* 일회성: E안 패널 제목 15px — text-sm(14)·text-base(16) 사이 */}
      <H className="text-[15px] font-bold text-ink">{props.title}</H>
      {props.children ? (
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-muted">
          {props.children}
        </div>
      ) : null}
    </div>
  );
}

/** 패널 본문 — 남은 높이를 채우고 넘치면 이 안에서만 스크롤한다. */
export function DashScroll(props: { children: ReactNode; className?: string }) {
  return (
    <div
      data-dash-scroll
      className={`min-h-0 flex-1 overflow-auto ${props.className ?? ""}`}
    >
      {props.children}
    </div>
  );
}
