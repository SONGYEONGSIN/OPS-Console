import type { DashArea, DashboardKpis } from "@/features/ops-weekly/dashboard";
import { DASH_PANEL_CLASS, DashPanelHead } from "./dash-panel";

/** 카드 안의 칸 하나. value 가 null 이면 숫자 대신 `—` 다(구분 수집 전). onClick 이 없으면 누를 수 없는 칸이다. */
type Cell = {
  label: string;
  value: number | null;
  /** 숫자 자리에 숫자 대신 적는 말(성적산출 `연결 전`) */
  text?: string;
  onClick?: () => void;
};

type CardSpec = {
  title: string;
  /** 큰 숫자 하나(E안 `.figure`) */
  main: Cell;
  /** 오른쪽 작은 칸들(E안 미니 차트 자리) */
  side: Cell[];
  /** 카드 맨 아래 설명 한 줄 — 조각마다 한 텍스트 노드 */
  caption: string[];
};

// 카드 안 칸은 면(面)이라 버튼 검정 호버 대신 목록 행 호버를 쓴다 — 칸이 통째로 검게 변하면 번쩍인다.
const CELL_HOVER =
  "transition-colors hover:bg-line-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink";

function Figure({ cell, big }: { cell: Cell; big: boolean }) {
  if (cell.text)
    return <span className="text-sm font-medium text-muted">{cell.text}</span>;
  return (
    <span className="flex items-baseline gap-1">
      {/* 일회성: E안 큰 숫자 44px — text-4xl(36)·text-5xl(48) 사이 */}
      <span
        className={`${big ? "text-[44px] leading-none tracking-tight" : "text-xl leading-tight"} font-bold tabular-nums text-ink`}
      >
        {cell.value === null ? "—" : cell.value.toLocaleString("ko-KR")}
      </span>
      {cell.value === null ? null : (
        <span
          className={`${big ? "text-[15px]" : "text-xs"} font-bold text-muted`}
        >
          건
        </span>
      )}
    </span>
  );
}

function CellButton({
  cell,
  big,
  className,
}: {
  cell: Cell;
  big: boolean;
  className: string;
}) {
  const body = (
    <>
      <span className="text-xs text-muted">{cell.label}</span>
      <Figure cell={cell} big={big} />
    </>
  );
  const layout = `flex min-w-0 flex-col items-start gap-1 text-left ${className}`;
  if (!cell.onClick) return <div className={layout}>{body}</div>;
  return (
    <button
      type="button"
      onClick={cell.onClick}
      className={`${layout} ${CELL_HOVER}`}
    >
      {body}
    </button>
  );
}

/** E안 큰 숫자 패널 — 머리(제목) / 몸(큰 숫자 + 오른쪽 작은 칸) / 설명 한 줄. 네 장이 같은 3단이라 줄이 맞는다. */
function KpiCard({ title, main, side, caption }: CardSpec) {
  return (
    <section className={DASH_PANEL_CLASS}>
      <DashPanelHead title={title} level={3} />
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-end gap-4">
        <CellButton cell={main} big className="-m-1 p-1" />
        <div className="flex min-w-0 justify-end">
          {side.map((cell, i) => (
            <CellButton
              key={cell.label}
              cell={cell}
              big={false}
              className={`px-3 py-1 ${i > 0 ? "border-l border-line-soft" : ""}`}
            />
          ))}
        </div>
      </div>
      <p className="mt-auto flex flex-wrap gap-x-1.5 pt-3 text-xs text-muted">
        {caption.map((text, i) => (
          <span key={text} className="flex gap-x-1.5">
            {i > 0 ? <span aria-hidden="true">·</span> : null}
            <span>{text}</span>
          </span>
        ))}
      </p>
    </section>
  );
}

/** 준비 중 설명. 수집 전이면 개발/테스트를 0 으로 적지 않고 시작 전 건수를 그대로 말한다. */
function prepNote(a: DashboardKpis["application"]): string {
  if (a.dev === null || a.test === null)
    return `구분 수집 전 · 시작 전 ${a.unknown}건`;
  const unknown = a.unknown > 0 ? `·미확인 ${a.unknown}` : "";
  return `개발 ${a.dev}·테스트 ${a.test}${unknown}`;
}

type Go = (area: DashArea, sub: string) => () => void;

function applicationCard(a: DashboardKpis["application"], go: Go): CardSpec {
  return {
    title: "원서접수",
    main: {
      label: "접수 중",
      value: a.running,
      onClick: go("application", "running"),
    },
    side: [
      { label: "준비 중", value: a.prep, onClick: go("application", "prep") },
      { label: "차주 일정", value: a.next, onClick: go("application", "next") },
    ],
    caption: [prepNote(a), `오픈 ${a.opening}·마감 ${a.closing}`],
  };
}

function pimsCard(p: DashboardKpis["pims"], go: Go): CardSpec {
  return {
    title: "합격자 발표",
    main: {
      label: "금주 발표",
      value: p.thisWeek,
      onClick: go("pims", "thisWeek"),
    },
    side: [
      {
        label: "차주 발표",
        value: p.nextWeek,
        onClick: go("pims", "nextWeek"),
      },
    ],
    caption: ["뺀 건 제외", "직접 추가 포함"],
  };
}

function projectsCard(
  p: DashboardKpis["projects"],
  onProjects: () => void,
): CardSpec {
  return {
    title: "프로젝트·TF",
    main: { label: "맡은 건수", value: p.total, onClick: onProjects },
    side: [],
    caption: [`프로젝트 ${p.project}·TF ${p.tf}`],
  };
}

function etcCard(e: DashboardKpis["etc"], go: Go): CardSpec {
  return {
    title: "기타",
    main: { label: "휴가", value: e.leave, onClick: go("leave", "leave") },
    side: [
      { label: "외근·미팅", value: e.field, onClick: go("leave", "field") },
      // 성적산출은 데이터가 아직 없다 — 누를 수 있어 보이면 안 되니 버튼이 아니다.
      { label: "성적산출", value: null, text: "연결 전" },
    ],
    caption: ["외근·미팅은 교육 포함"],
  };
}

/**
 * KPI 카드 4장(E안 — 같은 폭). 칸을 누르면 '이번 주 업무' 가 그 구분·하위 탭으로 바뀌고,
 * 프로젝트·TF 는 그 절로 간다(어디로 갈지는 부모가 정한다).
 */
export function DashKpiCards({
  kpis,
  onSelect,
  onProjects,
}: {
  kpis: DashboardKpis;
  onSelect: (area: DashArea, sub: string) => void;
  onProjects: () => void;
}) {
  const go: Go = (area, sub) => () => {
    onSelect(area, sub);
  };
  const cards = [
    applicationCard(kpis.application, go),
    pimsCard(kpis.pims, go),
    projectsCard(kpis.projects, onProjects),
    etcCard(kpis.etc, go),
  ];
  return (
    <div
      data-dash-row="kpi"
      className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4"
    >
      {cards.map((card) => (
        <KpiCard key={card.title} {...card} />
      ))}
    </div>
  );
}
