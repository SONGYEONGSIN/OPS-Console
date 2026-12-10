import { PDFDocument } from "pdf-lib";

/**
 * PDF 쪽을 `order` 순서(1-based 원래 쪽 번호)로 다시 묶는다.
 * 목록에 없는 쪽은 결과에서 빠진다(위탁계약서 여분 등).
 * `expectedPages` 를 주면 실제 쪽 수와 대조한다 — 판독이 쪽을 빠뜨렸으면 그 쪽이
 * 세종 제출본에서 조용히 사라지므로 묶지 않는다.
 */
export async function reorderPdf(
  bytes: Uint8Array,
  order: number[],
  expectedPages?: number,
): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pageCount = src.getPageCount();
  if (expectedPages !== undefined && expectedPages !== pageCount) {
    throw new Error(
      `판독한 쪽 수(${expectedPages})와 파일 쪽 수(${pageCount})가 다릅니다`,
    );
  }
  const bad = order.find((n) => !Number.isInteger(n) || n < 1 || n > pageCount);
  if (bad !== undefined) {
    throw new Error(`쪽 번호 ${bad} 은(는) 범위(1~${pageCount}) 밖입니다`);
  }
  const out = await PDFDocument.create();
  const pages = await out.copyPages(
    src,
    order.map((n) => n - 1),
  );
  for (const page of pages) out.addPage(page);
  return out.save();
}
