import { renderOpsWeekly } from "../ops-weekly/_screen";

/**
 * 주간업무보고(대시보드) — 관리자 전용. 신규 메뉴와 같은 머리·데이터에 보고서 본문만
 * 한 장짜리 대시보드로 그린다. 다듬는 동안 기존 메뉴 옆에 둔다.
 */
export default async function OpsWeeklyV3Page({
  searchParams,
}: {
  searchParams: Promise<{ week?: string; tab?: string; op?: string }>;
}) {
  return renderOpsWeekly("v3", searchParams);
}
