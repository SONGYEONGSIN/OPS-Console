import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../../source", () => {
  class SourceFetchError extends Error {}
  return { fetchDocFiles: vi.fn(), SourceFetchError };
});
vi.mock("../store", () => ({ loadSubmissionRows: vi.fn() }));

import { fetchDocFiles, SourceFetchError } from "../../source";
import { loadSubmissionRows } from "../store";
import { listSubmitRows } from "../queries";

const file = (id: string, name: string, folder: string) => ({
  id,
  name,
  folder,
  webUrl: `https://sp/${id}`,
  hash: null,
  createdByEmail: null,
  modifiedByEmail: null,
});

describe("listSubmitRows", () => {
  beforeEach(() => vi.clearAllMocks());

  it("제출완료 폴더·PDF 아닌 파일은 빼고, DB 상태를 붙인다(없으면 미검증)", async () => {
    vi.mocked(fetchDocFiles).mockResolvedValue([
      file("A", "(가천대학교) SMS 발신용 대학 전화번호 등록 서류.pdf", ""),
      file(
        "B",
        "(동국대학교) SMS 발신용 대학 전화번호 등록 서류.pdf",
        "진행 중",
      ),
      file(
        "C",
        "(서울대학교) SMS 발신용 대학 전화번호 등록 서류.pdf",
        "완료/제출완료/접수",
      ),
      file("D", "메모.xlsx", ""),
    ]);
    vi.mocked(loadSubmissionRows).mockResolvedValue({
      ok: true,
      rows: [
        {
          drive_item_id: "B",
          status: "failed",
          verify_result: null,
          verified_at: null,
          sent_at: null,
          error: "판독 실패: x",
        },
      ],
    } as never);

    const r = await listSubmitRows();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.rows.map((x) => x.itemId)).toEqual(["A", "B"]);
    expect(r.rows[0]).toMatchObject({
      school: "가천대학교",
      folder: "",
      status: "unverified",
      error: null,
    });
    // 별칭: 동국대학교 → 동국대학교(서울)
    expect(r.rows[1]).toMatchObject({
      school: "동국대학교(서울)",
      status: "failed",
      error: "판독 실패: x",
    });
  });

  it("회사 PC 가 안 가져간 줄은 stalled — 대기 2분 넘음 / 판독 claim 10분 넘음", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T03:00:00Z"));
    vi.mocked(fetchDocFiles).mockResolvedValue([
      file("Q1", "a.pdf", ""),
      file("Q2", "b.pdf", ""),
      file("V1", "c.pdf", ""),
      file("V2", "d.pdf", ""),
    ]);
    const base = {
      verify_result: null,
      verified_at: null,
      sent_at: null,
      error: null,
    };
    vi.mocked(loadSubmissionRows).mockResolvedValue({
      ok: true,
      rows: [
        {
          ...base,
          drive_item_id: "Q1",
          status: "queued",
          updated_at: "2026-12-10T02:57:00Z",
          claimed_at: null,
        },
        {
          ...base,
          drive_item_id: "Q2",
          status: "queued",
          updated_at: "2026-12-10T02:59:30Z",
          claimed_at: null,
        },
        {
          ...base,
          drive_item_id: "V1",
          status: "verifying",
          updated_at: "x",
          claimed_at: "2026-12-10T02:45:00Z",
        },
        {
          ...base,
          drive_item_id: "V2",
          status: "verifying",
          updated_at: "x",
          claimed_at: "2026-12-10T02:55:00Z",
        },
      ],
    } as never);
    const r = await listSubmitRows();
    vi.useRealTimers();
    expect(r.ok && r.rows.map((x) => [x.itemId, x.stalled])).toEqual([
      ["Q1", true],
      ["Q2", false],
      ["V1", true],
      ["V2", false],
    ]);
  });

  it("검토완료 폴더는 이 기능이 옮긴 것(DB 행 있음)만 남긴다 — 사람이 검토한 옛 파일은 뺀다", async () => {
    vi.mocked(fetchDocFiles).mockResolvedValue([
      file(
        "OLD",
        "(가천대학교) SMS 발신용 대학 전화번호 등록 서류.pdf",
        "완료/검토완료",
      ),
      file(
        "MINE",
        "(동국대학교) SMS 발신용 대학 전화번호 등록 서류.pdf",
        "완료/검토완료",
      ),
    ]);
    vi.mocked(loadSubmissionRows).mockResolvedValue({
      ok: true,
      rows: [
        {
          drive_item_id: "MINE",
          status: "passed",
          verify_result: null,
          verified_at: "2026-12-10T01:00:00Z",
          sent_at: null,
          error: null,
          updated_at: "2026-12-10T01:00:00Z",
          claimed_at: null,
        },
      ],
    } as never);
    const r = await listSubmitRows();
    expect(r.ok && r.rows.map((x) => x.itemId)).toEqual(["MINE"]);
  });

  it("대기 줄은 요청 시각, 판독 줄은 가져간 시각을 싣는다", async () => {
    vi.mocked(fetchDocFiles).mockResolvedValue([
      file("Q", "a.pdf", ""),
      file("V", "b.pdf", ""),
    ]);
    const base = {
      verify_result: null,
      verified_at: null,
      sent_at: null,
      error: null,
    };
    vi.mocked(loadSubmissionRows).mockResolvedValue({
      ok: true,
      rows: [
        {
          ...base,
          drive_item_id: "Q",
          status: "queued",
          updated_at: "2026-12-10T22:38:48Z",
          claimed_at: null,
        },
        {
          ...base,
          drive_item_id: "V",
          status: "verifying",
          updated_at: "2026-12-10T22:40:00Z",
          claimed_at: "2026-12-10T22:40:00Z",
        },
      ],
    } as never);
    const r = await listSubmitRows();
    expect(r.ok && r.rows.map((x) => [x.requestedAt, x.claimedAt])).toEqual([
      ["2026-12-10T22:38:48Z", null],
      [null, "2026-12-10T22:40:00Z"],
    ]);
  });

  it("Teams 를 못 읽으면 안내 문구", async () => {
    vi.mocked(fetchDocFiles).mockRejectedValue(
      new SourceFetchError("SharePoint 연결 설정이 없습니다."),
    );
    expect(await listSubmitRows()).toEqual({
      ok: false,
      message: "SharePoint 연결 설정이 없습니다.",
    });
  });

  it("DB 를 못 읽으면 안내 문구", async () => {
    vi.mocked(fetchDocFiles).mockResolvedValue([]);
    vi.mocked(loadSubmissionRows).mockResolvedValue({
      ok: false,
      message: "발송 상태를 불러오지 못했습니다.",
    });
    expect(await listSubmitRows()).toEqual({
      ok: false,
      message: "발송 상태를 불러오지 못했습니다.",
    });
  });
});
