"use client";

import { useEffect, useState, useTransition } from "react";
import type { MouseEvent } from "react";
import { useRouter } from "next/navigation";
import { requestVerify } from "@/features/sms-sender/submit/actions";
import type { SubmitListRow } from "@/features/sms-sender/submit/queries";
import { kstDateTime } from "@/lib/kst-format";
import { rowProps } from "./SmsListShell";
import { SubmitInspector } from "./SubmitInspector";
import {
  SUBMIT_STATUS_LABEL,
  canRequestVerify,
  folderLabel,
  submitStatusBadge,
  verifyProgress,
} from "./submit-status";

const HEADS = ["학교", "위치", "검증", "최종 검증", "동작"];

/**
 * 진행 중인 행이 있을 때 목록을 다시 받는 간격. 인스펙터가 그 파일을 보고 있으면 촘촘히 —
 * 판독은 20초 남짓이라 끝나는 순간 그 자리에서 발송 폼이 떠야 한다. 목록만 보고 있으면 느슨히
 * (새로고침마다 SharePoint 목록을 다시 읽는다).
 */
const REFRESH_WATCHING_MS = 5_000;
const REFRESH_MS = 15_000;
const IN_PROGRESS = new Set(["queued", "verifying", "sending"]);

/** 대기·판독·발송 중인 행이 있으면 주기적으로 서버 목록을 다시 그린다. */
function useRefreshWhileInProgress(
  rows: SubmitListRow[],
  selected: SubmitListRow | null,
) {
  const router = useRouter();
  const active = rows.some((r) => IN_PROGRESS.has(r.status));
  const watching = selected !== null && IN_PROGRESS.has(selected.status);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(
      () => router.refresh(),
      watching ? REFRESH_WATCHING_MS : REFRESH_MS,
    );
    return () => clearInterval(id);
  }, [active, watching, router]);
}

const BUTTON =
  "border border-line-soft bg-paper px-2.5 py-1 text-xs text-ink hover:border-ink hover:bg-ink hover:text-cream disabled:cursor-not-allowed disabled:opacity-50";

/** [서류 검증] — 클릭을 행으로 올리지 않고, 접수되면 그 파일의 인스펙터를 직접 연다. */
function VerifyAction({
  row,
  now,
  onRequested,
}: {
  row: SubmitListRow;
  now: number;
  /** 요청이 접수되면 그 파일의 인스펙터를 열어 진행을 보여 준다 */
  onRequested: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (!canRequestVerify(row.status)) {
    const progress = verifyProgress(row, now);
    if (!progress) return null;
    return (
      <span
        suppressHydrationWarning
        className={`text-xs ${row.stalled ? "text-vermilion" : "text-muted"}`}
      >
        {progress}
      </span>
    );
  }

  const onClick = (e: MouseEvent) => {
    e.stopPropagation();
    setError(null);
    startTransition(async () => {
      const res = await requestVerify(row.itemId);
      if (res.ok) {
        onRequested();
        router.refresh();
      } else setError(res.error);
    });
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className={BUTTON}
      >
        {row.status === "passed" ? "다시 검증" : "서류 검증"}
      </button>
      {error && <span className="text-xs text-vermilion">{error}</span>}
    </div>
  );
}

/**
 * 학교 제출서류 발송 — `03. 학교별 제출 서류` 의 통합 PDF 목록.
 *
 * 다른 세 화면(`SmsListShell`)은 행이 '학교' 를 열지만, 여기 행은 '파일' 을 연다
 * (같은 학교가 파일 둘을 가질 수 있고, 인스펙터가 판독 결과·발송 폼이다). 그래서
 * 골격(검색줄 없음 → `section p-7` > `header mb-4` → 표)과 행 모양(`rowProps`)만
 * 같이 쓰고 선택은 자기 상태로 둔다. 범위 칩(내 대학)은 없다 — 파일에 담당자가 없다.
 */
export function SubmitTab({
  rows,
  now,
  senderName,
}: {
  rows: SubmitListRow[];
  /** 목록을 만든 시각 — '몇 분째' 의 기준 */
  now: number;
  /** 발송 본문 기본값의 보내는 사람 — 로그인 운영자 이름 */
  senderName: string;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = rows.find((r) => r.itemId === selectedId) ?? null;
  useRefreshWhileInProgress(rows, selected);
  const drawerPadding = selected ? "md:pr-[340px]" : "";

  return (
    <>
      <div
        className={`flex flex-col transition-[padding] duration-[var(--drawer-ms)] ease-[var(--drawer-ease)] ${drawerPadding}`}
      >
        <section className="p-7">
          <header className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex items-baseline gap-2">
              <h2 className="text-xl font-bold text-ink">학교 제출서류 발송</h2>
              <span className="text-muted" aria-hidden>
                ·
              </span>
              <span className="text-sm tabular-nums text-vermilion">
                {`${rows.length}건`}
              </span>
            </div>
          </header>

          {rows.length === 0 ? (
            <p className="bg-situation-bg px-3 py-8 text-center text-sm text-muted">
              제출할 통합 PDF가 없습니다
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs uppercase tracking-[0.06em] text-muted">
                    {HEADS.map((h) => (
                      <th key={h} className="px-3 py-2">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr
                      key={r.itemId}
                      {...rowProps({
                        selected: selectedId === r.itemId,
                        onSelect: () => setSelectedId(r.itemId),
                        extra: "align-top",
                      })}
                    >
                      <td className="px-3 py-2">{r.school}</td>
                      <td className="px-3 py-2">{folderLabel(r.folder)}</td>
                      <td className="px-3 py-2">
                        <span className={submitStatusBadge(r.status)}>
                          {SUBMIT_STATUS_LABEL[r.status]}
                        </span>
                      </td>
                      <td className="px-3 py-2 tabular-nums">
                        {kstDateTime(r.verifiedAt)}
                      </td>
                      <td className="px-3 py-2">
                        <VerifyAction
                          row={r}
                          now={now}
                          onRequested={() => setSelectedId(r.itemId)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
      <SubmitInspector
        row={selected}
        now={now}
        senderName={senderName}
        onClose={() => setSelectedId(null)}
      />
    </>
  );
}
