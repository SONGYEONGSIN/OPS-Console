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
  id, name, folder, webUrl: `https://sp/${id}`, hash: null, createdByEmail: null, modifiedByEmail: null,
});

describe("listSubmitRows", () => {
  beforeEach(() => vi.clearAllMocks());

  it("제출완료 폴더·PDF 아닌 파일은 빼고, DB 상태를 붙인다(없으면 미검증)", async () => {
    vi.mocked(fetchDocFiles).mockResolvedValue([
      file("A", "(가천대학교) SMS 발신용 대학 전화번호 등록 서류.pdf", ""),
      file("B", "(동국대학교) SMS 발신용 대학 전화번호 등록 서류.pdf", "진행 중"),
      file("C", "(서울대학교) SMS 발신용 대학 전화번호 등록 서류.pdf", "완료/제출완료/접수"),
      file("D", "메모.xlsx", ""),
    ]);
    vi.mocked(loadSubmissionRows).mockResolvedValue({
      ok: true,
      rows: [{
        drive_item_id: "B", status: "failed", verify_result: null, verified_at: null,
        sent_at: null, error: "판독 실패: x",
      }],
    } as never);

    const r = await listSubmitRows();
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.rows.map((x) => x.itemId)).toEqual(["A", "B"]);
    expect(r.rows[0]).toMatchObject({ school: "가천대학교", folder: "", status: "unverified", error: null });
    // 별칭: 동국대학교 → 동국대학교(서울)
    expect(r.rows[1]).toMatchObject({ school: "동국대학교(서울)", status: "failed", error: "판독 실패: x" });
  });

  it("Teams 를 못 읽으면 안내 문구", async () => {
    vi.mocked(fetchDocFiles).mockRejectedValue(new SourceFetchError("SharePoint 연결 설정이 없습니다."));
    expect(await listSubmitRows()).toEqual({ ok: false, message: "SharePoint 연결 설정이 없습니다." });
  });

  it("DB 를 못 읽으면 안내 문구", async () => {
    vi.mocked(fetchDocFiles).mockResolvedValue([]);
    vi.mocked(loadSubmissionRows).mockResolvedValue({ ok: false, message: "발송 상태를 불러오지 못했습니다." });
    expect(await listSubmitRows()).toEqual({ ok: false, message: "발송 상태를 불러오지 못했습니다." });
  });
});
