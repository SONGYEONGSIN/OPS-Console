"use client";

import { useCallback } from "react";
import {
  resolveDashSelection,
  type DashArea,
} from "@/features/ops-weekly/dashboard";
import { replaceOpsQuery, useOpsQueryValue } from "../use-ops-query";

/**
 * 대시보드 '이번 주 업무' 의 구분·하위 탭 선택(`?tab=`·`?sub=`) 읽기·쓰기 한 곳.
 * 기존 화면과 같은 주소 어휘를 쓰고 `history.replaceState` 로 바꾼다 — 서버 왕복이 없어 입력 중인 칸이 남는다.
 */
export function useDashSelection(): {
  area: DashArea;
  sub: string;
  select: (area: DashArea, sub: string) => void;
} {
  const { area, sub } = resolveDashSelection(
    useOpsQueryValue("tab"),
    useOpsQueryValue("sub"),
  );
  const select = useCallback((next: DashArea, nextSub: string) => {
    replaceOpsQuery({ tab: next, sub: nextSub });
  }, []);
  return { area, sub, select };
}
