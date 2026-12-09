"use client";

import { useState } from "react";
import { PaginationNav } from "@/components/common/ListPagination";
import type { DashArea, DashRow } from "@/features/ops-weekly/dashboard";
import { AutoTableRow, PAGE_SIZE } from "../AutoGroupSection";
import { LeaveRow } from "../LeaveTab";
import { ManualRow } from "../ManualRow";
import { BADGE_CLASS } from "../styles";

type Props = {
  rows: DashRow[];
  area: DashArea;
  reportId: string | null;
  editable: boolean;
  showOwners: boolean;
  /** 일시 칸 이름 — 묶음마다 다르다(오픈/마감/일시/발표) */
  atLabel: string;
  emptyText: string;
};

const TD = "px-3 py-2";
const HEAD_ROW =
  "border-b border-line text-left text-xs uppercase tracking-[0.06em] text-muted";

/** 같은 서비스가 오픈·마감 두 줄로 나올 수 있어 key 에 배지를 붙여 가른다. */
function rowKey(r: DashRow): string {
  return `${r.badge}:${r.kind === "manual" ? r.item.id : r.item.key}`;
}

function Badge({ text }: { text: string }) {
  return <span className={`${BADGE_CLASS} whitespace-nowrap`}>{text}</span>;
}

function AutoHead(props: {
  withBadge: boolean;
  atLabel: string;
  showOwners: boolean;
}) {
  return (
    <tr className={HEAD_ROW}>
      {props.withBadge ? <th className={TD}>구분</th> : null}
      <th className={TD}>대학구분</th>
      <th className={TD}>카테고리</th>
      <th className={TD}>대학명</th>
      <th className={TD}>서비스명</th>
      <th className={TD}>{props.atLabel}</th>
      {props.showOwners ? <th className={TD}>담당자</th> : null}
      <th className={TD}>메모</th>
    </tr>
  );
}

function LeaveHead({ showOwners }: { showOwners: boolean }) {
  return (
    <tr className={HEAD_ROW}>
      {showOwners ? <th className={TD}>담당자</th> : null}
      <th className={TD}>구분</th>
      <th className={TD}>기간</th>
      <th className={TD}>백업</th>
      <th className={TD}>출처</th>
      <th className={TD}>메모</th>
    </tr>
  );
}

/**
 * 묶인 하위 탭(준비 중 = 개발·테스트·미확인, 차주 일정 = 오픈·마감, 외근·미팅)을 한 표로 — 원래 구분은 행 앞 배지.
 * 행은 기존 표의 행 부품을 그대로 써서 빼기·메모·직접 추가 동작이 같다.
 * 휴가·외근은 기존 휴가 표 칸을 쓰고 배지 칸을 따로 두지 않는다 — 그 표의 `구분` 칸이 이미 종류를 적는다.
 */
export function GroupedAutoTable(props: Props) {
  const { rows, area, reportId, editable, showOwners } = props;
  // 30건 넘으면 쪽으로 나눈다 — 기존 묶음 표와 같은 크기, 하위 탭마다 상태로 든다.
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, totalPages);
  if (rows.length === 0)
    return <p className="py-2 text-sm text-muted">{props.emptyText}</p>;
  const pageRows = rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const isLeave = area === "leave";
  const withBadge = !isLeave && rows.some((r) => r.badge !== "");
  const cols = isLeave
    ? showOwners
      ? 6
      : 5
    : 6 + (showOwners ? 1 : 0) + (withBadge ? 1 : 0);
  return (
    <>
      {/* 일회성: 칸이 좁은 화면에서 찌그러지지 않는 최소 폭 */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-sm">
          <thead className="bg-paper">
            {isLeave ? (
              <LeaveHead showOwners={showOwners} />
            ) : (
              <AutoHead
                withBadge={withBadge}
                atLabel={props.atLabel}
                showOwners={showOwners}
              />
            )}
          </thead>
          <tbody>
            {pageRows.map((r) => {
              if (r.kind === "auto")
                return (
                  <AutoTableRow
                    key={rowKey(r)}
                    item={r.item}
                    reportId={reportId}
                    area={area}
                    editable={editable}
                    showOwners={showOwners}
                    lead={withBadge ? <Badge text={r.badge} /> : undefined}
                  />
                );
              if (r.kind === "leave")
                return (
                  <LeaveRow
                    key={rowKey(r)}
                    item={r.item}
                    reportId={reportId}
                    editable={editable}
                    showOwners={showOwners}
                  />
                );
              return (
                <tr
                  key={rowKey(r)}
                  className="group border-b border-line-soft hover:bg-line-soft"
                >
                  {withBadge ? (
                    <td className={TD}>
                      <Badge text={r.badge} />
                    </td>
                  ) : null}
                  <td colSpan={withBadge ? cols - 1 : cols} className={TD}>
                    {/* 기타 표엔 배지 칸이 없다 — 종류를 비운 직접 추가 건은 ManualRow 가 아무 표시도 안 하니 여기서 `직접` 을 단다. */}
                    {isLeave && r.item.leave_kind === null ? (
                      <Badge text={r.badge} />
                    ) : null}
                    <ManualRow
                      as="div"
                      item={r.item}
                      reportId={reportId}
                      editable={editable}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {totalPages > 1 ? (
        <PaginationNav
          page={current}
          totalPages={totalPages}
          onChange={setPage}
        />
      ) : null}
    </>
  );
}
