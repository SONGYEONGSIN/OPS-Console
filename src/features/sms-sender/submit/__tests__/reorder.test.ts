import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { reorderPdf } from "../reorder";

async function fourPagePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (const width of [100, 200, 300, 400]) doc.addPage([width, 500]);
  return doc.save();
}

async function widthsOf(bytes: Uint8Array): Promise<number[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((p) => p.getWidth());
}

describe("reorderPdf", () => {
  it("1-based 쪽 번호 순서로 다시 묶고 빠진 쪽은 뺀다", async () => {
    const out = await reorderPdf(await fourPagePdf(), [3, 1, 2]);
    expect(await widthsOf(out)).toEqual([300, 100, 200]);
  });

  it("범위 밖 쪽 번호는 throw 한다", async () => {
    const bytes = await fourPagePdf();
    await expect(reorderPdf(bytes, [0, 1])).rejects.toThrow();
    await expect(reorderPdf(bytes, [1, 5])).rejects.toThrow();
  });

  it("기대 쪽 수와 실제 PDF 쪽 수가 다르면 throw — 판독이 빠뜨린 쪽을 조용히 지우지 않게", async () => {
    await expect(reorderPdf(await fourPagePdf(), [2, 1, 3], 3)).rejects.toThrow(
      /쪽 수/,
    );
    const out = await reorderPdf(await fourPagePdf(), [2, 1, 3, 4], 4);
    expect(await widthsOf(out)).toEqual([200, 100, 300, 400]);
  });
});
