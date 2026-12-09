"use client";

import { useState, type ReactNode } from "react";
import { saveAreaNote } from "@/features/ops-weekly/actions";
import type { AllReportsView } from "@/features/ops-weekly/all-view";

type AllNotes = AllReportsView["notes"];
import type { Area } from "@/features/ops-weekly/constants";
import type { ReportDetail } from "@/features/ops-weekly/report-queries";
import { AREA_TAB_LABEL } from "../../_params";
import { shownProjectKinds } from "../../_project-kinds";
import { AllAreaNotes } from "../AllAreaNotes";
import { DASH_PANEL_CLASS, DashPanelHead, DashScroll } from "./dash-panel";
import { SaveStatus } from "../SaveStatus";
import { ERROR_CLASS, FIELD_CLASS } from "../styles";
import { useSave } from "../use-save";

type Week = "thisWeek" | "nextWeek";
type Note = Record<Week, string>;

const WEEKS: readonly { key: Week; label: string }[] = [
  { key: "thisWeek", label: "금주" },
  { key: "nextWeek", label: "차주" },
];

// 대시보드 줄 이름 — 휴가·외근 특이사항 칸이 '기타' 자리를 맡는다(새 저장 칸 없음).
const ROW_LABEL: Record<Area, string> = {
  application: "원서접수",
  pims: "합격자 발표",
  project: "프로젝트",
  tf: "TF",
  leave: "기타",
};

const SEG = "px-3 py-1 text-xs transition-colors";
const segClass = (on: boolean) =>
  `${SEG} ${on ? "bg-ink text-cream" : "bg-transparent text-ink hover:bg-ink hover:text-cream"}`;

type Props = {
  reportId: string | null;
  detail: ReportDetail;
  editable: boolean;
  /** 전체 보고일 때 사람별 특이사항만 — 전체 보고 묶음(스냅샷·상세)을 클라이언트로 통째 넘기지 않는다 */
  allNotes: AllNotes | null;
};

/**
 * 영역 한 줄의 금주·차주 초안과 저장. 토글로 한쪽이 숨어 있어도 저장은 늘 두 값을 함께 보낸다 —
 * 한쪽만 보내면 숨은 주의 글이 빈 값으로 덮인다. 추적 키·라벨은 기존 AreaNotes 와 같다([제출완료]가 기다린다).
 */
export function useAreaNoteDraft(
  reportId: string | null,
  area: Area,
  initial: Note,
) {
  const [draft, setDraft] = useState<Note>(initial);
  const note = useSave({
    track: {
      key: `note:${reportId ?? ""}:${area}`,
      label: `${AREA_TAB_LABEL[area]} 영역 특이사항`,
    },
  });

  function change(week: Week, value: string) {
    setDraft((prev) => ({ ...prev, [week]: value }));
  }

  function save() {
    if (reportId === null) return;
    // 실패가 남아 있으면 같은 값이라도 저장해 기록을 푼다.
    const same =
      draft.thisWeek === initial.thisWeek &&
      draft.nextWeek === initial.nextWeek;
    if (same && note.error === null) return;
    note.run(() =>
      saveAreaNote({
        reportId,
        area,
        thisWeek: draft.thisWeek,
        nextWeek: draft.nextWeek,
      }),
    );
  }

  return { draft, change, save, note };
}

/** 줄 순서 — TF 는 맡았거나 이미 쓴 글이 있을 때만(보고서 본문과 같은 `shownProjectKinds`). */
function rowAreas(detail: ReportDetail, allNotes: AllNotes | null): Area[] {
  const kinds = shownProjectKinds(detail);
  // 전체 보고서는 detail.notes 가 비어 있어, 누가 TF 특이사항을 썼으면 그것으로도 TF 줄을 남긴다.
  const showTf =
    kinds.includes("tf") || (allNotes !== null && allNotes.tf.length > 0);
  return [
    "application",
    "pims",
    "project",
    ...(showTf ? (["tf"] as const) : []),
    "leave",
  ];
}

function WeekToggle(props: { week: Week; onChange: (w: Week) => void }) {
  return (
    <div
      role="group"
      aria-label="특이사항 주"
      className="inline-flex items-center border border-line-soft"
    >
      {WEEKS.map((w, i) => (
        <button
          key={w.key}
          type="button"
          aria-pressed={props.week === w.key}
          className={`${i > 0 ? "border-l border-line-soft " : ""}${segClass(props.week === w.key)}`}
          onClick={() => props.onChange(w.key)}
        >
          {w.label}
        </button>
      ))}
    </div>
  );
}

function RowShell(props: {
  label: string;
  status?: ReactNode;
  children: ReactNode;
}) {
  return (
    // E안 이슈 목록 행 — 왼쪽 좁은 라벨 칸 + 오른쪽 내용. 행 사이만 선을 긋는다.
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 border-t border-line-soft py-2.5 first:border-t-0 first:pt-0">
      <div className="flex flex-col gap-1">
        <span className="text-[13px] font-bold leading-5 text-ink">
          {props.label}
        </span>
        {props.status}
      </div>
      <div className="flex min-w-0 flex-col gap-1">{props.children}</div>
    </div>
  );
}

function EditableRow(props: {
  reportId: string;
  area: Area;
  initial: Note;
  week: Week;
}) {
  const { area, week } = props;
  const { draft, change, save, note } = useAreaNoteDraft(
    props.reportId,
    area,
    props.initial,
  );
  const label = ROW_LABEL[area];
  return (
    <RowShell
      label={label}
      status={
        <SaveStatus
          pending={note.pending}
          error={note.error}
          savedAt={note.savedAt}
        />
      }
    >
      {/* 두 주 모두 마운트 — 숨긴 쪽도 입력 중인 글이 남는다. */}
      {WEEKS.map((w) => (
        <textarea
          key={w.key}
          hidden={w.key !== week}
          aria-label={`${label} ${w.label}`}
          rows={2}
          value={draft[w.key]}
          onChange={(e) => change(w.key, e.target.value)}
          onBlur={save}
          className={`w-full ${FIELD_CLASS}`}
        />
      ))}
      {note.error ? (
        <p role="alert" className={ERROR_CLASS}>
          {note.error}
        </p>
      ) : null}
    </RowShell>
  );
}

function ReadOnlyRow(props: { area: Area; initial: Note; week: Week }) {
  return (
    <RowShell label={ROW_LABEL[props.area]}>
      {WEEKS.map((w) => (
        <p
          key={w.key}
          hidden={w.key !== props.week}
          className="whitespace-pre-wrap text-sm text-ink [overflow-wrap:anywhere]"
        >
          {props.initial[w.key] || "—"}
        </p>
      ))}
    </RowShell>
  );
}

/** 전체 보고서 — 같은 패널에 구분별 사람별 특이사항(누구의 보고서도 아니라 토글·입력칸 없음). */
function AllNotesBody(props: { allNotes: AllNotes; areas: Area[] }) {
  return (
    <div className="flex flex-col gap-6">
      {props.areas.map((area) => (
        <AllAreaNotes
          key={area}
          title={ROW_LABEL[area]}
          notes={props.allNotes[area]}
        />
      ))}
    </div>
  );
}

/** 대시보드 가운데 칸의 특이사항 — 좁은 칸이라 금주·차주를 나란히 못 놓아 토글로 바꿔 본다. */
export function DashNotesBoard(props: Props) {
  const { reportId, detail, editable, allNotes } = props;
  // 토글은 화면 상태일 뿐이라 주소에 싣지 않는다.
  const [week, setWeek] = useState<Week>("thisWeek");
  const areas = rowAreas(detail, allNotes);
  const canWrite = editable && reportId !== null;
  return (
    <section aria-label="특이사항" className={DASH_PANEL_CLASS}>
      <DashPanelHead title="특이사항">
        {allNotes === null ? (
          <WeekToggle week={week} onChange={setWeek} />
        ) : null}
      </DashPanelHead>
      <DashScroll>
        {allNotes !== null ? (
          <AllNotesBody allNotes={allNotes} areas={areas} />
        ) : (
          <div className="flex flex-col gap-3">
            {areas.map((area) =>
              canWrite ? (
                <EditableRow
                  key={area}
                  reportId={reportId}
                  area={area}
                  initial={detail.notes[area]}
                  week={week}
                />
              ) : (
                <ReadOnlyRow
                  key={area}
                  area={area}
                  initial={detail.notes[area]}
                  week={week}
                />
              ),
            )}
          </div>
        )}
      </DashScroll>
    </section>
  );
}
