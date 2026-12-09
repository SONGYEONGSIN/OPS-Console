import type { PlanRow } from "@/features/ops-weekly/dashboard";
import { formatMdHm } from "../../_format";
import { BADGE_CLASS } from "../styles";

const TD = "px-3 py-2";

/**
 * 다음 주 계획(E안 오른쪽 칸) — 원서 오픈·마감·합격자 차주 발표를 날짜순 한 표로. 읽기 전용이다.
 * 고치는 곳은 '이번 주 업무' 한 곳뿐이라 표 아래에 그렇게 적는다 — 여기서 빼기를 또 받으면 같은 일이 두 군데가 된다.
 */
export function DashPlanTable({
  rows,
  showOwners,
}: {
  rows: PlanRow[];
  showOwners: boolean;
}) {
  return (
    <section className="flex flex-col gap-3 border border-line-soft bg-situation-bg p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-bold text-ink">다음 주 계획</h2>
        <span className="text-xs tabular-nums text-muted">{`${rows.length}건`}</span>
      </div>
      {rows.length === 0 ? (
        <p className="py-2 text-sm text-muted">다음 주 일정이 없습니다</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className={TD}>구분</th>
                <th className={TD}>대학</th>
                <th className={TD}>일시</th>
                {showOwners ? <th className={TD}>담당</th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={`${r.badge}:${r.key}`}
                  className="border-b border-line-soft align-top"
                >
                  <td className={TD}>
                    <span className={`${BADGE_CLASS} whitespace-nowrap`}>
                      {r.badge}
                    </span>
                  </td>
                  <td className={`${TD} break-words`}>
                    <span className="font-medium text-ink">{r.title}</span>
                    <span className="block text-xs text-ink-soft">
                      {[r.universityType, r.subtitle]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </td>
                  <td
                    className={`${TD} whitespace-nowrap tabular-nums text-muted`}
                  >
                    {r.at ? formatMdHm(r.at) : "—"}
                  </td>
                  {showOwners ? (
                    <td className={`${TD} text-ink-soft`}>
                      {r.owners?.join(", ") ?? "—"}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted">
        고칠 때는 위 &apos;이번 주 업무&apos;에서 합니다
      </p>
    </section>
  );
}
