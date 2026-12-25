import { readCsv, fileLimit } from "./csv";
self.onmessage = async ({
  data,
}: {
  data: { file: File; encoding: string; delimiter: string };
}) => {
  try {
    if (data.file.size > fileLimit) throw Error("LIMIT");
    const text = new TextDecoder(data.encoding, { fatal: true }).decode(
      await data.file.arrayBuffer(),
    );
    self.postMessage({ grid: readCsv(text, data.delimiter) });
  } catch (e) {
    self.postMessage({
      error:
        e instanceof Error && ["CURRENCY", "LIMIT"].includes(e.message)
          ? e.message
          : "BAD_CSV",
    });
  }
};
