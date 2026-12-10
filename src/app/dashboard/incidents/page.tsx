import { findSidebarMeta } from "../_data";
import { HeaderActionButton } from "@/components/common/HeaderActionButton";
import { resolvePageMeta } from "../_data/page-meta-derive";
import { PageHeader } from "../_components/page-header/PageHeader";
import { ListPattern } from "../_components/patterns/ListPattern";
import type { ListRow } from "../_components/patterns/ListPattern";
import { ScopeChips } from "@/components/common/ScopeChips";
import { ListPagination } from "@/components/common/ListPagination";
import { IncidentsControls } from "./IncidentsControls";
import { requireMenu } from "@/features/auth/menu-guard";
import { getCurrentOperator } from "@/features/auth/queries";
import {
  listIncidents,
  listIncidentsByIds,
} from "@/features/incidents/queries";
import {
  reportStatusByIncidentIds,
  incidentIdsWithPendingApprovalFor,
  incidentIdsWithApprovedReports,
} from "@/features/incident-reports/queries";
import { incidentToListRow } from "./_row-mapper";
import { toIncidentPayload } from "./_to-payload";
import { PendingApprovalChip } from "./PendingApprovalChip";
import { ApprovedReportChip } from "./ApprovedReportChip";
import {
  createIncident,
  updateIncident,
  deleteIncident,
} from "@/features/incidents/actions";
import { listServices } from "@/features/services/queries";
import { getSeverityCriteria } from "@/features/incidents/severity-criteria-queries";
import { currentAcademicYear } from "@/lib/datetime";

const PAGE_SIZE = 30;

// 운영 어휘 분류. datalist이므로 자유 입력 추가 가능.
// 원서접수 운영 흐름 순: 사이트 → 작성/유의/파일/추천 → 출력/전형료 → 결제 → 경쟁률 → 수험번호 → SMS·알림톡 → PIMS → 로그인 → 기타
const CATEGORY_SUGGESTIONS = [
  "사이트",
  "원서작성",
  "유의사항",
  "전산파일",
  "추천서",
  "출력물",
  "전형료",
  "결제",
  "경쟁률",
  "수험번호",
  "SMS/알림톡",
  "로그인/회원가입",
  "기타",
] as const;

type SearchParams = {
  year?: string;
  status?: string;
  department?: string;
  q?: string;
  mine?: string;
  report?: string;
  page?: string;
};

export default async function IncidentsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const slug = "incidents";
  await requireMenu(slug);

  const params = await searchParams;
  const meta = findSidebarMeta(slug);
  if (!meta) return null;
  const pathname = `/dashboard/${slug}`;

  const me = await getCurrentOperator();
  const canEdit = me?.permission === "admin" || me?.permission === "member";

  // 공문관리대장 원본 바로가기 — 실패해도 null로 와서 버튼만 안 뜬다(목록은 그대로).

  const defaultYear = currentAcademicYear();
  const selectedYear = params.year ? Number(params.year) : defaultYear;
  const page = Math.max(1, Number(params.page) || 1);
  const mine = params.mine !== "false";
  const reportPending = params.report === "pending";
  const reportApproved = params.report === "approved";

  // 결재 칩: 승인 대기(본인이 지금 단계 승인자 — 팀장 대기·부장 대기) / 승인 완료(approved 전체).
  // 집합이 작으므로 페이지네이션 없이 일괄 조회 (정규 listIncidents 대체).
  let dbRows;
  let total;
  if (reportPending && me?.email) {
    const ids = await incidentIdsWithPendingApprovalFor(me.email);
    dbRows = ids.length ? await listIncidentsByIds(ids) : [];
    total = dbRows.length;
  } else if (reportApproved) {
    const ids = await incidentIdsWithApprovedReports();
    dbRows = ids.length ? await listIncidentsByIds(ids) : [];
    total = dbRows.length;
  } else {
    const result = await listIncidents({
      year: selectedYear,
      status:
        params.status && params.status !== "all" ? params.status : undefined,
      department: params.department || undefined,
      q: params.q || undefined,
      mine,
      meEmail: me?.email ?? undefined,
      page,
      pageSize: PAGE_SIZE,
    });
    dbRows = result.rows;
    total = result.total;
  }

  // 경위서 상태 배지 — N+1 회피용 batch 조회 후 행에 주입.
  // 사고 등급 기준은 서로 독립이라 함께 읽는다(못 읽으면 null — 툴팁이 안내한다).
  const [reportStatusMap, severityCriteria] = await Promise.all([
    reportStatusByIncidentIds(dbRows.map((r) => r.id)),
    getSeverityCriteria(),
  ]);
  const rows: ListRow[] = dbRows.map((r) =>
    incidentToListRow(r, reportStatusMap[r.id]),
  );
  const config = resolvePageMeta(slug, meta, total);

  // 학년도 selector 후보 (현 학년도 +1 ~ -5)
  const yearOptions: string[] = [];
  for (let y = defaultYear + 1; y >= defaultYear - 5; y--) {
    yearOptions.push(String(y));
  }

  // 대학명 자동완성 + 서비스 후보(대학명+서비스명) — backup 도메인 동일 패턴
  const CHUNK = 1000;
  const MAX_PAGES = 20;
  const uniNames = new Set<string>();
  const serviceOptions: { university: string; name: string }[] = [];
  let totalFetched = 0;
  for (let p = 1; p <= MAX_PAGES; p++) {
    const { rows: svc, total: svcTotal } = await listServices({
      sort: "service_id_asc",
      page: p,
      pageSize: CHUNK,
    });
    if (svc.length === 0) break;
    totalFetched += svc.length;
    for (const s of svc) {
      uniNames.add(s.university_name);
      if (s.service_name)
        serviceOptions.push({
          university: s.university_name,
          name: s.service_name,
        });
    }
    if (totalFetched >= svcTotal) break;
    if (p * CHUNK >= svcTotal) break;
  }
  const incidentUniversityNameSuggestions = Array.from(uniNames).sort();
  const incidentServiceOptions = serviceOptions;

  const header = (
    <div key="incidents-header">
      <PageHeader
        pathname={pathname}
        meta={config.meta}
        headline={config.headline}
        description={config.description}
        autoRefresh
      />
    </div>
  );
  const controlsRow = (
    <IncidentsControls
      key="incidents-controls"
      yearOptions={yearOptions}
      defaultYear={defaultYear}
    />
  );

  async function onPersist(
    row: ListRow,
    isNew: boolean,
  ): Promise<{ ok: boolean; error?: string }> {
    "use server";
    if (row.status === "deleted") {
      const r = await deleteIncident(row.id);
      return r.ok ? { ok: true } : { ok: false, error: r.error };
    }
    const payload = toIncidentPayload(row, currentAcademicYear());
    if (isNew) {
      const r = await createIncident(payload);
      return r.ok ? { ok: true } : { ok: false, error: r.error };
    }
    const r = await updateIncident(row.id, payload);
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }

  return (
    <ListPattern
      title={meta.label}
      data={{ rows }}
      header={header}
      variant="incidents"
      canCreate={canEdit}
      createLabel="+ 사고 보고"
      extraActionsLeft={
        /* 버튼은 늘 그린다. 주소는 창구가 클릭 시점에 푼다 — 미리 조회하면
           실패가 버튼을 지워 '기능이 없는 것'과 구분되지 않는다. */
        <HeaderActionButton
          key="incidents-gongmun"
          href="/dashboard/workbook/incidents-gongmun"
        >
          공문관리대장
        </HeaderActionButton>
      }
      readOnly={!canEdit}
      currentUserPermission={me?.permission ?? null}
      currentUserEmail={me?.email ?? null}
      currentUserTeam={me?.team ?? null}
      currentUserName={me?.displayName ?? me?.email ?? ""}
      controlsRow={controlsRow}
      incidentUniversityNameSuggestions={incidentUniversityNameSuggestions}
      incidentServiceOptions={incidentServiceOptions}
      incidentCategorySuggestions={CATEGORY_SUGGESTIONS}
      incidentSeverityCriteria={severityCriteria}
      inlineFilters={
        <div key="incidents-scope" className="inline-flex items-center">
          <ScopeChips total={total} mineLabel="내 사고" />
          <PendingApprovalChip />
          <ApprovedReportChip />
        </div>
      }
      footer={
        <ListPagination
          key="incidents-pagination"
          total={total}
          pageSize={PAGE_SIZE}
        />
      }
      onPersist={canEdit ? onPersist : undefined}
    />
  );
}
