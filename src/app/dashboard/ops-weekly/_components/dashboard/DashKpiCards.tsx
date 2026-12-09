import type { DashArea, DashboardKpis } from "@/features/ops-weekly/dashboard";

/** 카드 안의 칸 하나. value 가 null 이면 숫자 대신 `—` 다(구분 수집 전). onClick 이 없으면 누를 수 없는 칸이다. */
type Cell = {
  label: string;
  value: number | null;
  note?: string;
  onClick?: () => void;
};

type CardSpec = {
  title: string;
  main: Cell;
  /** 아래 작은 칸 줄 — 칸이 아니라 문구 하나만 있는 카드(프로젝트·TF)는 문자열 */
  rest: Cell[] | string;
};

// 카드 안 칸은 면(面)이라 버튼 검정 호버 대신 목록 행 호버를 쓴다 — 큰 칸이 통째로 검게 변하면 번쩍인다.
const CELL_HOVER =
  "transition-colors hover:bg-line-soft focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink";

function Value({ value, big }: { value: number | null; big: boolean }) {
  const size = big ? "text-4xl" : "text-xl";
  return (
    <span className="flex items-baseline gap-1">
      <span className={`${size} font-bold tabular-nums text-ink`}>
        {value === null ? "—" : value.toLocaleString("ko-KR")}
      </span>
      {value === null ? null : <span className="text-xs text-muted">건</span>}
    </span>
  );
}

function CellBody({ cell, big }: { cell: Cell; big: boolean }) {
  return (
    <>
      <span className="text-xs font-medium text-muted">{cell.label}</span>
      <Value value={cell.value} big={big} />
      {cell.note ? (
        <span className="text-xs text-muted [overflow-wrap:anywhere]">
          {cell.note}
        </span>
      ) : null}
    </>
  );
}

function CellBox({ cell, big }: { cell: Cell; big: boolean }) {
  const layout = "flex min-w-0 flex-col items-start gap-1 px-4 py-3 text-left";
  if (!cell.onClick) {
    return (
      <div className={layout}>
        <CellBody cell={cell} big={big} />
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={cell.onClick}
      className={`${layout} h-full w-full ${CELL_HOVER}`}
    >
      <CellBody cell={cell} big={big} />
    </button>
  );
}

function KpiCard({ title, main, rest }: CardSpec) {
  return (
    <section className="flex min-w-0 flex-col border border-line-soft bg-situation-bg">
      <h3 className="px-4 pt-4 text-sm font-bold text-ink">{title}</h3>
      <CellBox cell={main} big />
      <div className="mt-auto grid auto-cols-fr grid-flow-col border-t border-line-soft">
        {typeof rest === "string" ? (
          <p className="px-4 py-3 text-xs text-muted">{rest}</p>
        ) : (
          rest.map((cell, i) => (
            <div
              key={cell.label}
              className={i > 0 ? "border-l border-line-soft" : undefined}
            >
              <CellBox cell={cell} big={false} />
            </div>
          ))
        )}
      </div>
    </section>
  );
}

/** 준비 중 칸의 작은 글씨. 수집 전이면 개발/테스트를 0 으로 적지 않고 시작 전 건수를 그대로 말한다. */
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
    rest: [
      {
        label: "준비 중",
        value: a.prep,
        note: prepNote(a),
        onClick: go("application", "prep"),
      },
      {
        label: "차주 일정",
        value: a.next,
        note: `오픈 ${a.opening}·마감 ${a.closing}`,
        onClick: go("application", "next"),
      },
    ],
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
    rest: [
      {
        label: "차주 발표",
        value: p.nextWeek,
        onClick: go("pims", "nextWeek"),
      },
    ],
  };
}

function projectsCard(
  p: DashboardKpis["projects"],
  onProjects: () => void,
): CardSpec {
  return {
    title: "프로젝트·TF",
    main: { label: "맡은 건수", value: p.total, onClick: onProjects },
    rest: `프로젝트 ${p.project}·TF ${p.tf}`,
  };
}

function etcCard(e: DashboardKpis["etc"], go: Go): CardSpec {
  return {
    title: "기타",
    main: { label: "휴가", value: e.leave, onClick: go("leave", "leave") },
    rest: [
      {
        label: "외근·미팅",
        value: e.field,
        note: "교육 포함",
        onClick: go("leave", "field"),
      },
      // 성적산출은 데이터가 아직 없다 — 누를 수 있어 보이면 안 되니 버튼이 아니다.
      { label: "성적산출", value: null, note: "연결 전" },
    ],
  };
}

/**
 * KPI 카드 4장(E안 — 같은 폭). 카드마다 대표 숫자 하나를 크게, 나머지 칸은 아래 작은 숫자 줄로 둔다.
 * 칸을 누르면 '이번 주 업무' 가 그 구분·하위 탭으로 바뀌고, 프로젝트·TF 는 그 절로 간다(어디로 갈지는 부모가 정한다).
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
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">
      {cards.map((card) => (
        <KpiCard key={card.title} {...card} />
      ))}
    </div>
  );
}
