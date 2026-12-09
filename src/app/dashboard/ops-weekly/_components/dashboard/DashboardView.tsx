import type { ProjectKind } from "@/features/ops-weekly/constants";
import {
  dashboardKpis,
  nextWeekByDay,
  nextWeekPlan,
} from "@/features/ops-weekly/dashboard";
import {
  groupEntriesByProject,
  type AutoSnapshot,
} from "@/features/ops-weekly/merge";
import { dutyNameOf } from "@/features/ops-weekly/overview";
import type { ReportDetail } from "@/features/ops-weekly/report-queries";
import { shiftWeek } from "@/features/ops-weekly/week";
import { areaCounts } from "../../_area-counts";
import type { OpsWeeklyWeekView } from "../../_load";
import { manageHref } from "../../_params";
import { shownProjectKinds } from "../../_project-kinds";
import { ProjectOverview } from "../ProjectOverview";
import { ProjectTab } from "../ProjectTab";
import { SubmitBar } from "../SubmitBar";
import { DashKpiSection, DASH_PROJECTS_ID } from "./DashKpiSection";
import { DashNotesBoard } from "./DashNotesBoard";
import { DashPlanTable } from "./DashPlanTable";
import { DashDayChart, DashTeamProgress } from "./DashProgressCards";
import { DashStatusLine } from "./DashStatusLine";
import { DashWorkBoard } from "./DashWorkBoard";

type Props = {
  view: OpsWeeklyWeekView;
  snapshot: AutoSnapshot;
  detail: ReportDetail;
  path: string;
};

function statusLineOf(
  view: OpsWeeklyWeekView,
  counts: ReturnType<typeof areaCounts>,
) {
  const { viewed, actor, report } = view;
  const parts = Object.values(counts);
  return {
    mode: view.all !== null ? ("all" as const) : ("mine" as const),
    ownerName:
      viewed !== null && viewed.email !== actor.email ? viewed.name : null,
    reportStatus: report?.status ?? null,
    returnReason: report?.return_reason ?? null,
    autoCount: parts.reduce((n, c) => n + c.auto, 0),
    manualCount: parts.reduce((n, c) => n + c.direct, 0),
    submittedCount: view.submittedCount,
    writerCount: view.writers.length,
    dutyName: dutyNameOf(view.week.duty_email, view.writers),
    pendingNames: view.pendingNames,
  };
}

function ProjectsSection({
  view,
  detail,
  path,
  editable,
}: Props & { editable: boolean }) {
  const reportId = view.report?.id ?? null;
  const panel = (kind: ProjectKind) => (
    <ProjectTab
      key={kind}
      kind={kind}
      entries={detail.projects}
      reportId={reportId}
      editable={editable}
      settingsHref={
        view.actor.isAdmin
          ? manageHref(view.week.week_start, "projects", path)
          : undefined
      }
    />
  );
  return (
    <section
      id={DASH_PROJECTS_ID}
      className="flex scroll-mt-4 flex-col gap-4 border border-line-soft bg-situation-bg p-5"
    >
      <h2 className="text-sm font-bold text-ink">프로젝트·TF</h2>
      {view.all !== null ? (
        <ProjectOverview groups={groupEntriesByProject(detail.projects)} />
      ) : (
        <div className="flex flex-col gap-10">
          {shownProjectKinds(detail).map(panel)}
        </div>
      )}
    </section>
  );
}

/**
 * 주간업무보고(대시보드) 본문 — E안 배치: 상태 줄 → KPI 4장 → [이번 주 업무 | 팀별 제출]
 * → [차주 요일 | 특이사항 | 다음 주 계획] → 프로젝트·TF → 제출. lg 미만은 한 줄에 하나씩 쌓인다.
 * 숫자는 `dashboard.ts` 한 곳에서 나오고, 쓰기는 기존 부품(빼기·메모·직접 추가·특이사항·프로젝트·제출)을 그대로 쓴다.
 * 서버 컴포넌트라 클라이언트 부품에는 그 부품이 쓰는 값만 넘긴다(주 행·보고서 행 통째 금지).
 */
export function DashboardView(props: Props) {
  const { view, snapshot, detail } = props;
  const { viewed, actor, report } = view;
  const editable = view.canEdit && report !== null && view.all === null;
  const own =
    view.all === null &&
    report !== null &&
    viewed !== null &&
    viewed.email === actor.email;
  const reportId = report?.id ?? null;
  return (
    <div className="flex flex-col gap-3 px-5 py-4 lg:px-7">
      <DashStatusLine {...statusLineOf(view, areaCounts(snapshot, detail))} />
      <DashKpiSection kpis={dashboardKpis(snapshot, detail)} />
      {/* E안 `.row-mid`(2fr 1fr)·`.row-low`(0.95fr 1fr 1.3fr). 줄 높이를 고정하고 패널 안에서 스크롤해
          칸 하나의 내용이 길어져도 그리드가 깨지지 않는다. 일회성: 시안의 줄 비율·높이를 그대로 옮긴 값 */}
      <div
        data-dash-row="mid"
        className="grid grid-cols-1 gap-3 lg:h-[22rem] lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
      >
        <DashWorkBoard
          snapshot={snapshot}
          detail={detail}
          reportId={reportId}
          editable={editable}
          freezeNotice={view.freezeNotice}
          showOwners={view.all !== null}
        />
        <DashTeamProgress teams={view.teamProgress} />
      </div>
      <div
        data-dash-row="low"
        className="grid grid-cols-1 gap-3 lg:h-[20rem] lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1fr)_minmax(0,1.3fr)]"
      >
        <DashDayChart
          days={nextWeekByDay(
            snapshot,
            detail.overrides,
            shiftWeek(view.week.week_start, 1),
          )}
        />
        <DashNotesBoard
          reportId={reportId}
          detail={detail}
          editable={editable}
          allNotes={view.all?.notes ?? null}
        />
        <DashPlanTable
          rows={nextWeekPlan(snapshot, detail.overrides)}
          showOwners={view.all !== null}
        />
      </div>
      <ProjectsSection {...props} editable={editable} />
      {own ? (
        <SubmitBar reportId={reportId} canSubmit={view.canSubmit} />
      ) : null}
    </div>
  );
}
