"use client";

import { useState, type ReactNode } from "react";
import {
  DASH_SUBS,
  dashboardKpis,
  dashboardRows,
  type DashArea,
  type DashboardKpis,
} from "@/features/ops-weekly/dashboard";
import type { AutoSnapshot } from "@/features/ops-weekly/merge";
import { manualCount } from "@/features/ops-weekly/merge";
import type { ReportDetail } from "@/features/ops-weekly/report-queries";
import { appSubStateOf, directAddGroups } from "../../_groups";
import { AutoFreezeNotice } from "../AutoFreezeNotice";
import { DirectAddPanel } from "../DirectAddPanel";
import { BTN_CLASS } from "../styles";
import { GroupedAutoTable } from "./GroupedAutoTable";
import { DASH_PANEL_CLASS, DashPanelHead, DashScroll } from "./dash-panel";
import { DASH_WORK_ID } from "./DashKpiSection";
import { useDashSelection } from "./use-dash-selection";

type Props = {
  snapshot: AutoSnapshot;
  detail: ReportDetail;
  reportId: string | null;
  editable: boolean;
  freezeNotice: boolean;
  showOwners: boolean;
};

const AREAS: readonly DashArea[] = ["application", "pims", "leave"];

const AREA_LABEL: Record<DashArea, string> = {
  application: "원서접수",
  pims: "합격자 발표",
  leave: "기타",
};

const SUB_LABEL: Record<string, string> = {
  running: "접수 중",
  prep: "준비 중",
  next: "차주 일정",
  other: "원서접수 외",
  thisWeek: "금주 발표",
  nextWeek: "차주 발표",
  leave: "휴가",
  field: "외근·미팅",
  score: "성적산출",
};

/** 일시 칸 이름 — 차주 일정은 오픈·마감이 섞여 `일시`, 합격자는 발표일. */
function atLabelOf(area: DashArea, sub: string): string {
  if (area === "pims") return "발표";
  return sub === "next" ? "일시" : "오픈";
}

/** 하위 탭 숫자 — KPI 카드와 같은 값(`dashboardKpis`). 수집 전 준비 중·성적산출은 숫자가 없다. */
function subCount(
  k: DashboardKpis,
  otherCount: number,
  area: DashArea,
  sub: string,
): number | null {
  if (area === "application") {
    if (sub === "running") return k.application.running;
    if (sub === "prep") return k.application.prep;
    if (sub === "next") return k.application.next;
    return otherCount;
  }
  if (area === "pims")
    return sub === "thisWeek" ? k.pims.thisWeek : k.pims.nextWeek;
  if (sub === "leave") return k.etc.leave;
  if (sub === "field") return k.etc.field;
  return null;
}

function areaCount(
  k: DashboardKpis,
  otherCount: number,
  area: DashArea,
): number {
  if (area === "application")
    return (
      k.application.running +
      (k.application.prep ?? 0) +
      k.application.next +
      otherCount
    );
  if (area === "pims") return k.pims.thisWeek + k.pims.nextWeek;
  return k.etc.leave + k.etc.field;
}

const SEG_ON = "border-ink bg-ink text-cream";
const SEG_OFF =
  "border-line-soft text-ink hover:border-ink hover:bg-ink hover:text-cream";

function SubTabs(props: {
  area: DashArea;
  current: string;
  showOther: boolean;
  countOf: (sub: string) => number | null;
  onPick: (sub: string) => void;
}) {
  const subs: readonly string[] = DASH_SUBS[props.area];
  return (
    <div
      role="tablist"
      aria-label={`${AREA_LABEL[props.area]} 하위 칸`}
      className="flex flex-wrap gap-1 border-b border-line-soft"
    >
      {subs
        .filter((s) => s !== "other" || props.showOther)
        .map((s) => {
          const disabled = s === "score";
          const on = s === props.current;
          const n = props.countOf(s);
          return (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={on}
              aria-disabled={disabled || undefined}
              onClick={disabled ? undefined : () => props.onPick(s)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm ${
                on
                  ? "border-vermilion font-bold text-vermilion"
                  : "border-transparent text-ink-soft"
              } ${disabled ? "cursor-not-allowed text-muted" : "hover:bg-line-soft"}`}
            >
              {SUB_LABEL[s]}
              {disabled ? (
                <span className="ml-1 text-xs text-muted">연결 전</span>
              ) : (
                <span className="ml-1 tabular-nums text-muted">{n ?? "—"}</span>
              )}
            </button>
          );
        })}
    </div>
  );
}

function Panel(props: Props & { area: DashArea; sub: string; shown: boolean }) {
  const { snapshot, detail, area, sub } = props;
  const label = `${AREA_LABEL[area]} ${SUB_LABEL[sub]}`;
  let body: ReactNode;
  if (area === "leave" && sub === "score") {
    body = (
      <p className="py-2 text-sm text-muted">
        성적산출 데이터는 아직 연결 전입니다
      </p>
    );
  } else {
    const rows = dashboardRows(snapshot, detail, area, sub);
    const uncollectedPrep =
      sub === "prep" && !snapshot.application.devStatusCollected;
    const shownRows = uncollectedPrep
      ? rows.filter((r) => r.kind === "manual")
      : rows;
    const unknown = snapshot.application.unknown.filter(
      (i) => !detail.overrides.get(i.key)?.excluded,
    ).length;
    body = (
      <>
        {uncollectedPrep ? (
          <p className="py-2 text-sm text-muted">
            {`개발/테스트 구분이 아직 수집되지 않았습니다 (시작 전 서비스 ${unknown}건)`}
          </p>
        ) : null}
        {uncollectedPrep && shownRows.length === 0 ? null : (
          <GroupedAutoTable
            rows={shownRows}
            area={area}
            reportId={props.reportId}
            editable={props.editable}
            showOwners={props.showOwners}
            atLabel={atLabelOf(area, sub)}
            emptyText={`${SUB_LABEL[sub]} 건이 없습니다`}
          />
        )}
      </>
    );
  }
  return (
    <div role="tabpanel" aria-label={label} hidden={!props.shown}>
      {body}
    </div>
  );
}

/**
 * 이번 주 업무 — 구분 셋(원서접수·합격자 발표·기타) × 묶은 하위 탭. 대시보드의 쓰는 자리다.
 * 모든 패널을 마운트한 채 `hidden` 으로 숨긴다 — 입력 중인 메모·직접 추가 폼이 탭을 바꿔도 남는다(기존 화면 규칙).
 */
export function DashWorkBoard(props: Props) {
  const { snapshot, detail, reportId, editable } = props;
  const { area, sub, select } = useDashSelection();
  const [adding, setAdding] = useState(false);
  const k = dashboardKpis(snapshot, detail);
  const otherCount = manualCount(detail.manual, "application", ["other"]);
  const canAdd = editable && reportId !== null;
  return (
    <section
      id={DASH_WORK_ID}
      aria-label="이번 주 업무"
      className={`${DASH_PANEL_CLASS} scroll-mt-4`}
    >
      <DashPanelHead title="이번 주 업무">
        <span className="flex gap-1">
          {AREAS.map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={a === area}
              onClick={() => select(a, DASH_SUBS[a][0])}
              className={`border px-3 py-1 text-sm ${a === area ? SEG_ON : SEG_OFF}`}
            >
              {AREA_LABEL[a]}
              <span className="ml-1 tabular-nums">
                {areaCount(k, otherCount, a)}
              </span>
            </button>
          ))}
        </span>
        {canAdd ? (
          <button
            type="button"
            className={BTN_CLASS}
            onClick={() => setAdding((v) => !v)}
          >
            {adding ? "직접 추가 닫기" : "+ 직접 추가"}
          </button>
        ) : null}
      </DashPanelHead>
      {props.freezeNotice ? <AutoFreezeNotice /> : null}
      <SubTabs
        area={area}
        current={sub}
        showOther={otherCount > 0}
        countOf={(s) => subCount(k, otherCount, area, s)}
        onPick={(s) => select(area, s)}
      />
      {/* 표는 패널 안에서만 스크롤한다 — 행이 많아도 옆 팀별 제출 칸과 줄 높이가 같다(E안). */}
      <DashScroll className="pt-2">
        {canAdd && adding ? (
          <div className="mb-3 border border-line-soft bg-paper p-4">
            <DirectAddPanel
              key={area}
              area={area}
              reportId={reportId}
              groups={directAddGroups(
                area,
                snapshot.application.devStatusCollected,
              )}
              appSubState={appSubStateOf(snapshot.application)}
            />
          </div>
        ) : null}
        {AREAS.flatMap((a) =>
          DASH_SUBS[a].map((s) => (
            <Panel
              key={`${a}:${s}`}
              {...props}
              area={a}
              sub={s}
              shown={a === area && s === sub}
            />
          )),
        )}
      </DashScroll>
    </section>
  );
}
