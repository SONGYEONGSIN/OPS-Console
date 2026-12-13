"use client";

import type { DashboardKpis } from "@/features/ops-weekly/dashboard";
import { DashKpiCards } from "./DashKpiCards";
import { useDashSelection } from "./use-dash-selection";

/** 스크롤 목적지 — '이번 주 업무' 카드와 프로젝트·TF 절. */
export const DASH_WORK_ID = "ops-dash-work";
export const DASH_PROJECTS_ID = "ops-dash-projects";

// 기존 KPI 카드(WeeklyKpiRowV2)와 같은 방식 — 목적지는 다른 부품이 그려서 ref 를 넘길 길이 없다.
function scrollTo(id: string) {
  document.getElementById(id)?.scrollIntoView?.({ block: "start" });
}

/** KPI 카드를 누르면 '이번 주 업무' 를 그 구분·하위 탭으로 바꾸고 그 자리로 간다. 서버 화면에 핸들러를 넘길 수 없어 따로 둔다. */
export function DashKpiSection({ kpis }: { kpis: DashboardKpis }) {
  const { select } = useDashSelection();
  return (
    <DashKpiCards
      kpis={kpis}
      onSelect={(area, sub) => {
        select(area, sub);
        scrollTo(DASH_WORK_ID);
      }}
      onProjects={() => scrollTo(DASH_PROJECTS_ID)}
    />
  );
}
