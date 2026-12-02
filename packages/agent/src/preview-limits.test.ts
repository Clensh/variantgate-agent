import { describe, expect, it } from "vitest";
import { previewProblem } from "./preview-limits.js";
import type { Preview } from "./types.js";

const EMAIL: Preview = {
  body: "Your invoice is attached.",
  kind: "email",
  subject: "Invoice 1042",
  to: ["ana@example.com"],
};
const RECORDS: Preview = {
  columns: ["id", "email"],
  kind: "records",
  rows: [["c_1", "ana@example.com"]],
  total: 1,
};
const long = (count: number) => "x".repeat(count);
const problem = (preview: unknown) => previewProblem(preview as Preview);

describe("previews that fit", () => {
  it("accepts each kind with its required fields", () => {
    const fitting: Preview[] = [
      EMAIL,
      { kind: "diff", patch: "--- a/x\n+++ b/x\n" },
      { kind: "sql", plan: "Seq Scan", rows_affected: 3, statement: "DELETE" },
      RECORDS,
      { body: "Deploy is done.", kind: "text", title: "#ops" },
    ];

    expect(fitting.map(previewProblem)).toEqual(fitting.map(() => undefined));
  });

  it("counts characters the way the API does, not UTF-16 units", () => {
    const subject = "🙂".repeat(500);

    expect(previewProblem({ ...EMAIL, subject })).toBeUndefined();
  });

  it("takes an empty subject", () => {
    expect(previewProblem({ ...EMAIL, subject: "" })).toBeUndefined();
  });
});

describe("emails that do not fit", () => {
  it("needs someone to send to", () => {
    expect(previewProblem({ ...EMAIL, to: [] })).toMatch("`preview.to`");
  });

  it("refuses more than 50 copies", () => {
    const bcc = Array.from({ length: 51 }, (_, at) => `p${at}@example.com`);

    expect(previewProblem({ ...EMAIL, bcc })).toMatch("at most 50");
  });

  it("refuses a blank or overlong address", () => {
    expect(previewProblem({ ...EMAIL, cc: [" "] })).toMatch(
      "must not be empty"
    );
    expect(previewProblem({ ...EMAIL, to: [long(321)] })).toMatch("320");
  });

  it("refuses an overlong body and a subject that is not text", () => {
    expect(previewProblem({ ...EMAIL, body: long(20_001) })).toMatch("20000");
    expect(problem({ ...EMAIL, subject: 5 })).toMatch("must be text");
  });
});

describe("other kinds that do not fit", () => {
  it("refuses a missing or overlong patch", () => {
    expect(problem({ kind: "diff" })).toMatch("is required");
    expect(problem({ kind: "diff", patch: long(60_001) })).toMatch("60000");
  });

  it("refuses a row count that is not a whole number", () => {
    const sql = { kind: "sql", rows_affected: -1, statement: "DELETE" };

    expect(problem(sql)).toMatch("`preview.rows_affected`");
    expect(problem({ ...sql, rows_affected: 1.5 })).toMatch("whole number");
  });

  it("refuses a text preview without a body", () => {
    expect(problem({ body: " ", kind: "text" })).toMatch("`preview.body`");
  });

  it("refuses a kind it does not know", () => {
    expect(problem({ kind: "video" })).toMatch("`preview.kind`");
  });
});

describe("records that do not fit", () => {
  it("needs 1 to 20 columns", () => {
    expect(problem({ ...RECORDS, columns: [] })).toMatch("1 to 20");
  });

  it("refuses more than 50 rows", () => {
    const rows = Array.from({ length: 51 }, () => ["c", "e"]);

    expect(problem({ ...RECORDS, rows, total: 51 })).toMatch("at most 50");
  });

  it("refuses a row with the wrong number of cells", () => {
    expect(problem({ ...RECORDS, rows: [["c_1"]] })).toMatch("one cell");
  });

  it("refuses a cell that is an object or overlong text", () => {
    expect(problem({ ...RECORDS, rows: [["c", {}]] })).toMatch("cells must");
    expect(problem({ ...RECORDS, rows: [["c", long(501)]] })).toMatch("500");
  });

  it("refuses a total below the rows shown", () => {
    expect(problem({ ...RECORDS, total: 0 })).toMatch("`preview.total`");
  });

  it("takes null, numbers and true/false as cells, and no total", () => {
    const rows = [
      [null, 3],
      [true, "x"],
    ];

    expect(problem({ ...RECORDS, rows, total: undefined })).toBeUndefined();
  });
});
