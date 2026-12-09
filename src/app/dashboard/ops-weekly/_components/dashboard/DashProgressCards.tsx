import { DASH_PANEL_CLASS, DashPanelHead, DashScroll } from "./dash-panel";
import type { DayCount, TeamProgress } from "@/features/ops-weekly/dashboard";

// 막대 길이는 5% 단위 정적 클래스로 고른다 — 인라인 style 을 안 쓰고, Tailwind 가 소스에서 클래스를 찾으려면
// 문자열이 이렇게 통째로 적혀 있어야 한다(조립한 `w-[${n}%]` 는 빌드에 안 들어간다).
const WIDTH_STEPS = [
  "w-[0%]",
  "w-[5%]",
  "w-[10%]",
  "w-[15%]",
  "w-[20%]",
  "w-[25%]",
  "w-[30%]",
  "w-[35%]",
  "w-[40%]",
  "w-[45%]",
  "w-[50%]",
  "w-[55%]",
  "w-[60%]",
  "w-[65%]",
  "w-[70%]",
  "w-[75%]",
  "w-[80%]",
  "w-[85%]",
  "w-[90%]",
  "w-[95%]",
  "w-[100%]",
] as const;
const HEIGHT_STEPS = [
  "h-[0%]",
  "h-[5%]",
  "h-[10%]",
  "h-[15%]",
  "h-[20%]",
  "h-[25%]",
  "h-[30%]",
  "h-[35%]",
  "h-[40%]",
  "h-[45%]",
  "h-[50%]",
  "h-[55%]",
  "h-[60%]",
  "h-[65%]",
  "h-[70%]",
  "h-[75%]",
  "h-[80%]",
  "h-[85%]",
  "h-[90%]",
  "h-[95%]",
  "h-[100%]",
] as const;

/** 0~20 단계. 0 이 아닌 값은 반올림해 0 이 돼도 한 칸은 보인다 — 1건이 0건처럼 보이면 안 된다. */
function stepOf(value: number, max: number): number {
  if (value <= 0 || max <= 0) return 0;
  return Math.max(1, Math.round((value / max) * 20));
}

/** 팀별 제출 진행(E안 팀별 진행률 자리). 숫자만 싣는다 — 이름이 없어 작성자에게도 보여 줄 수 있다. */
export function DashTeamProgress({ teams }: { teams: TeamProgress[] }) {
  const done = teams.reduce((n, t) => n + t.submitted, 0);
  const total = teams.reduce((n, t) => n + t.total, 0);
  return (
    <section className={DASH_PANEL_CLASS}>
      <DashPanelHead title="팀별 제출 진행">
        <span className="tabular-nums">{`전체 ${done}/${total}`}</span>
      </DashPanelHead>
      <DashScroll className="grid content-around gap-1">
        {teams.map(({ team, submitted, total: n }) => (
          <div
            key={team}
            className="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-2"
          >
            <span className="text-[15px] font-bold text-ink">{team}</span>
            <div
              role="progressbar"
              aria-label={`${team} ${submitted}/${n}`}
              aria-valuenow={submitted}
              aria-valuemin={0}
              aria-valuemax={n}
              className="h-2 bg-line-soft"
            >
              <div
                className={`h-full bg-ink ${WIDTH_STEPS[stepOf(submitted, n)]}`}
              />
            </div>
            <span className="min-w-16 text-right text-sm tabular-nums">
              <span className="text-muted">{`${submitted}/${n}`}</span>
              <span className="ml-2 font-bold text-ink">
                {n === 0 ? "—" : `${Math.round((submitted / n) * 100)}%`}
              </span>
            </span>
            <span className="col-span-3 text-xs text-muted">
              {n - submitted > 0 ? `미제출 ${n - submitted}명` : "모두 제출"}
            </span>
          </div>
        ))}
      </DashScroll>
    </section>
  );
}

function Bar({
  label,
  value,
  max,
  color,
}: {
  label: string;
  value: number;
  max: number;
  color: string;
}) {
  // 숫자는 막대 머리 위에 띄운다 — 가장 긴 막대의 숫자가 차트 윗여백(pt-5)에 걸린다.
  return (
    <div
      role="img"
      aria-label={label}
      className={`relative w-5 ${color} ${HEIGHT_STEPS[stepOf(value, max)]}`}
    >
      <span
        aria-hidden="true"
        className="absolute -top-5 left-1/2 -translate-x-1/2 text-xs tabular-nums text-ink"
      >
        {value}
      </span>
    </div>
  );
}

/** 차주 요일별 오픈·마감(E안 요일별 막대 자리). 차트 라이브러리 없이 막대 div 로 그리고, 패널 남은 높이를 채운다. */
export function DashDayChart({ days }: { days: DayCount[] }) {
  const max = Math.max(0, ...days.flatMap((d) => [d.opening, d.closing]));
  return (
    <section className={DASH_PANEL_CLASS}>
      <DashPanelHead title="차주 요일별 오픈·마감">
        <span className="flex items-center gap-1">
          <span aria-hidden="true" className="size-2 bg-ink-soft" />
          오픈
        </span>
        <span className="flex items-center gap-1">
          <span aria-hidden="true" className="size-2 bg-vermilion" />
          마감
        </span>
      </DashPanelHead>
      <DashScroll className="flex flex-col">
        <ol className="flex min-h-40 flex-1 items-stretch justify-between gap-2 pt-5">
          {days.map((d) => (
            <li key={d.ymd} className="flex flex-1 flex-col items-center gap-2">
              <div className="flex w-full flex-1 items-end justify-center gap-1 border-b border-line-soft">
                <Bar
                  label={`${d.label} 오픈 ${d.opening}건`}
                  value={d.opening}
                  max={max}
                  color="bg-ink-soft"
                />
                <Bar
                  label={`${d.label} 마감 ${d.closing}건`}
                  value={d.closing}
                  max={max}
                  color="bg-vermilion"
                />
              </div>
              <span className="text-xs tabular-nums text-muted">{d.label}</span>
            </li>
          ))}
        </ol>
      </DashScroll>
    </section>
  );
}
