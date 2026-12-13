/**
 * 주간업무보고(대시보드) 메뉴의 숫자·묶음 — 순수 모듈.
 *
 * KPI 카드와 '이번 주 업무' 목록이 같은 함수에서 나와 숫자가 갈리지 않는다.
 * 규칙은 기존 화면과 같다: 원서접수·합격자 발표는 뺀 건 제외 + 직접 추가,
 * 기타(휴가·외근)는 빼도 행이 남는 탭이라 뺀 건도 센다(`computeKpisV2.leave` 와 같은 수).
 */
import type { AutoItem } from "./auto-lists/application";
import type { LeaveItem } from "./auto-lists/leave";
import { WRITER_TEAMS } from "./constants";
import {
  applyOverrides,
  kept,
  manualCount,
  type AutoSnapshot,
  type ItemOverride,
  type ManualItem,
  type ViewItem,
} from "./merge";
import type { ReportDetail } from "./report-queries";
import type { WriterCandidate } from "./roster";
import type { ReportRow } from "./schemas";
import { normEmail } from "./email";
import { kstYmd } from "./week";

export type DashArea = "application" | "pims" | "leave";

export const DASH_SUBS = {
  application: ["running", "prep", "next", "other"],
  pims: ["thisWeek", "nextWeek"],
  leave: ["leave", "field", "score"],
} as const;

export type DashDetail = Pick<ReportDetail, "overrides" | "manual" | "projects">;

export type DashboardKpis = {
  application: {
    running: number;
    prep: number | null;
    dev: number | null;
    test: number | null;
    unknown: number;
    opening: number;
    closing: number;
    next: number;
    collected: boolean;
  };
  pims: { thisWeek: number; nextWeek: number };
  projects: { total: number; project: number; tf: number };
  etc: { leave: number; field: number; training: number; score: null };
};

export type DashRow =
  | { kind: "auto"; badge: string; groupKey: string; item: ViewItem }
  | { kind: "leave"; badge: string; item: ViewItem<LeaveItem> }
  | { kind: "manual"; badge: string; item: ManualItem };

export function dashboardKpis(
  snap: AutoSnapshot,
  detail: DashDetail,
): DashboardKpis {
  const { overrides, manual } = detail;
  const app = snap.application;
  const appCount = (list: readonly AutoItem[], key: string) =>
    kept(list, overrides) + manualCount(manual, "application", [key]);
  const collected = app.devStatusCollected;
  const dev = collected ? appCount(app.dev, "dev") : null;
  const test = collected ? appCount(app.test, "test") : null;
  const unknown = kept(app.unknown, overrides);
  const opening = appCount(app.opening, "opening");
  const closing = appCount(app.closing, "closing");
  const family = (f: LeaveItem["family"]) =>
    snap.leave.filter((i) => i.family === f).length;
  const project = detail.projects.filter((p) => p.kind === "project").length;
  const tf = detail.projects.filter((p) => p.kind === "tf").length;
  return {
    application: {
      running: appCount(app.running, "running"),
      prep: dev !== null && test !== null ? dev + test + unknown : null,
      dev,
      test,
      unknown,
      opening,
      closing,
      next: opening + closing,
      collected,
    },
    pims: {
      thisWeek:
        kept(snap.pims.thisWeek, overrides) +
        manualCount(manual, "pims", ["thisWeek"]),
      nextWeek:
        kept(snap.pims.nextWeek, overrides) +
        manualCount(manual, "pims", ["nextWeek"]),
    },
    projects: { total: project + tf, project, tf },
    etc: {
      leave: family("leave"),
      field:
        family("field") +
        family("training") +
        manual.filter((m) => m.area === "leave").length,
      training: family("training"),
      score: null,
    },
  };
}

type Group = { groupKey: string; badge: string; list: readonly AutoItem[] };

/** 하위 탭 하나가 묶는 원 묶음들 — 순서가 곧 행 순서다. */
function groupsOf(snap: AutoSnapshot, area: DashArea, sub: string): Group[] {
  const app = snap.application;
  if (area === "application") {
    if (sub === "running")
      return [{ groupKey: "running", badge: "", list: app.running }];
    if (sub === "prep")
      return [
        { groupKey: "dev", badge: "개발", list: app.dev },
        { groupKey: "test", badge: "테스트", list: app.test },
        { groupKey: "unknown", badge: "구분 미확인", list: app.unknown },
      ];
    if (sub === "next")
      return [
        { groupKey: "opening", badge: "오픈", list: app.opening },
        { groupKey: "closing", badge: "마감", list: app.closing },
      ];
    if (sub === "other") return [{ groupKey: "other", badge: "", list: [] }];
    return [];
  }
  if (area === "pims" && (sub === "thisWeek" || sub === "nextWeek"))
    return [{ groupKey: sub, badge: "", list: snap.pims[sub] }];
  return [];
}

function leaveRows(
  snap: AutoSnapshot,
  detail: DashDetail,
  sub: string,
): DashRow[] {
  const all = applyOverrides(snap.leave, detail.overrides);
  if (sub === "leave")
    return all
      .filter((i) => i.family === "leave")
      .map((item) => ({ kind: "leave", badge: "", item }));
  if (sub !== "field") return [];
  const auto: DashRow[] = all
    .filter((i) => i.family !== "leave")
    .map((item) => ({ kind: "leave", badge: item.kindLabel, item }));
  const extra: DashRow[] = detail.manual
    .filter((m) => m.area === "leave")
    .map((item) => ({ kind: "manual", badge: item.leave_kind ?? "직접", item }));
  return [...auto, ...extra];
}

export function dashboardRows(
  snap: AutoSnapshot,
  detail: DashDetail,
  area: DashArea,
  sub: string,
): DashRow[] {
  if (area === "leave") return leaveRows(snap, detail, sub);
  return groupsOf(snap, area, sub).flatMap(({ groupKey, badge, list }) => {
    const auto: DashRow[] = applyOverrides(list, detail.overrides).map(
      (item) => ({ kind: "auto", badge, groupKey, item }),
    );
    const extra: DashRow[] = detail.manual
      .filter((m) => m.area === area && m.group_key === groupKey)
      .map((item) => ({ kind: "manual", badge, item }));
    return [...auto, ...extra];
  });
}

export function defaultDashSub(area: DashArea): string {
  return DASH_SUBS[area][0];
}

function isDashArea(v: string | null): v is DashArea {
  return v === "application" || v === "pims" || v === "leave";
}

export function resolveDashSelection(
  tab: string | null,
  sub: string | null,
): { area: DashArea; sub: string } {
  const area = isDashArea(tab) ? tab : "application";
  const subs: readonly string[] = DASH_SUBS[area];
  return { area, sub: sub !== null && subs.includes(sub) ? sub : subs[0] };
}

export type DayCount = {
  ymd: string;
  label: string;
  opening: number;
  closing: number;
};

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

function addDaysYmd(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function dayLabel(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAYS[wd]} ${m}/${d}`;
}

function keptAtYmds(
  list: readonly AutoItem[],
  overrides: ReadonlyMap<string, ItemOverride>,
): string[] {
  return list.flatMap((i) =>
    i.at === null || overrides.get(i.key)?.excluded
      ? []
      : [kstYmd(new Date(i.at))],
  );
}

/** 다음 주 요일별 오픈·마감 수(KST). 직접 추가 건은 날짜가 없어 안 센다. 토·일은 둘 다 0 이면 뺀다. */
export function nextWeekByDay(
  snap: AutoSnapshot,
  overrides: ReadonlyMap<string, ItemOverride>,
  nextWeekStart: string,
): DayCount[] {
  const opens = keptAtYmds(snap.application.opening, overrides);
  const closes = keptAtYmds(snap.application.closing, overrides);
  const days = Array.from({ length: 7 }, (_, i) => {
    const ymd = addDaysYmd(nextWeekStart, i);
    return {
      ymd,
      label: dayLabel(ymd),
      opening: opens.filter((d) => d === ymd).length,
      closing: closes.filter((d) => d === ymd).length,
    };
  });
  const weekendEmpty = days
    .slice(5)
    .every((d) => d.opening === 0 && d.closing === 0);
  return weekendEmpty ? days.slice(0, 5) : days;
}

export type PlanRow = {
  key: string;
  badge: "오픈" | "마감" | "발표";
  title: string;
  subtitle: string;
  universityType: string | null;
  at: string | null;
  owners?: string[];
};

/** 다음 주 계획 표 — 원서 오픈·마감·합격자 차주 발표(뺀 건 제외), 일시순(일시 없는 건은 끝). */
export function nextWeekPlan(
  snap: AutoSnapshot,
  overrides: ReadonlyMap<string, ItemOverride>,
): PlanRow[] {
  const rowsOf = (list: readonly AutoItem[], badge: PlanRow["badge"]) =>
    list
      .filter((i) => !overrides.get(i.key)?.excluded)
      .map(
        (i): PlanRow => ({
          key: i.key,
          badge,
          title: i.title,
          subtitle: i.subtitle,
          universityType: i.universityType ?? null,
          at: i.at,
          ...(i.owners ? { owners: i.owners } : {}),
        }),
      );
  const rows = [
    ...rowsOf(snap.application.opening, "오픈"),
    ...rowsOf(snap.application.closing, "마감"),
    ...rowsOf(snap.pims.nextWeek, "발표"),
  ];
  const time = (r: PlanRow) =>
    r.at === null ? Number.POSITIVE_INFINITY : new Date(r.at).getTime();
  return [...rows].sort((a, b) => time(a) - time(b));
}

export type TeamProgress = { team: string; submitted: number; total: number };

/** 제출한 사람 — 보고서 이메일은 대소문자가 섞여 들어올 수 있어 명단 쪽(정규화된 값)에 맞춘다. */
function submittedEmails(reports: readonly ReportRow[]): Set<string> {
  return new Set(
    reports
      .filter((r) => r.status === "submitted")
      .map((r) => normEmail(r.operator_email)),
  );
}

export function teamProgress(
  writers: readonly WriterCandidate[],
  reports: readonly ReportRow[],
): TeamProgress[] {
  const done = submittedEmails(reports);
  return WRITER_TEAMS.map((team) => {
    const members = writers.filter((w) => w.team === team);
    return {
      team,
      submitted: members.filter((w) => done.has(normEmail(w.email))).length,
      total: members.length,
    };
  });
}

export function pendingNames(
  writers: readonly WriterCandidate[],
  reports: readonly ReportRow[],
): string[] {
  const done = submittedEmails(reports);
  return writers.filter((w) => !done.has(normEmail(w.email))).map((w) => w.name);
}
