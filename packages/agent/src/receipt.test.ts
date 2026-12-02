import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  canonicalJson,
  detailsDigest,
  type ReceiptClaims,
  type ReceiptExpectation,
  verifyReceipt,
} from "./receipt.js";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const RAW_KEY = Buffer.from(
  publicKey.export({ format: "jwk" }).x ?? "",
  "base64url"
);
const KEYS = {
  keys: [
    { alg: "Ed25519", kid: "k1", public_key: RAW_KEY.toString("base64url") },
  ],
};
const NOW = 1_800_000_000;
const WORKSPACE = "6f1c2d4e-0000-4000-8000-000000000001";
const DETAILS = { order: "A-1001", reason: "damaged" };

function receipt(changes: Partial<ReceiptClaims> = {}): string {
  const claims: ReceiptClaims = {
    act: "refund.create",
    amt: "30.00",
    cur: "EUR",
    dig: detailsDigest(DETAILS),
    exp: NOW + 300,
    iat: NOW,
    key: null,
    kid: "k1",
    rid: "r-1",
    v: 1,
    ws: WORKSPACE,
    ...changes,
  };
  const signed = `vgr1.${Buffer.from(JSON.stringify(claims)).toString("base64url")}`;
  const signature = sign(null, Buffer.from(signed), privateKey).toString(
    "base64url"
  );
  return `${signed}.${signature}`;
}

function expecting(
  changes: Partial<ReceiptExpectation> = {}
): ReceiptExpectation {
  return {
    action: "refund.create",
    amount: "30.00",
    currency: "EUR",
    details: DETAILS,
    keys: KEYS,
    now: NOW,
    workspace: WORKSPACE,
    ...changes,
  };
}

function reason(text: string, changes: Partial<ReceiptExpectation> = {}) {
  const check = verifyReceipt(text, expecting(changes));
  return check.ok ? "ok" : check.reason;
}

describe("verifyReceipt", () => {
  it("accepts the exact call that was approved", () => {
    const check = verifyReceipt(receipt(), expecting());

    expect(check.ok && check.claims.rid).toBe("r-1");
  });

  it("refuses other details than the approved ones", () => {
    const details = { order: "B-2002", reason: "damaged" };

    expect(reason(receipt(), { details })).toBe(
      "details differ from what was approved"
    );
  });

  it("refuses more money than was approved", () => {
    expect(reason(receipt(), { amount: "3000.00" })).toBe(
      "amount is above what was approved"
    );
  });

  it("accepts less money than was approved", () => {
    expect(reason(receipt(), { amount: "29.5" })).toBe("ok");
  });

  it("refuses a call that leaves out an approved amount limit", () => {
    expect(reason(receipt(), { amount: undefined })).toBe(
      "this approval has an amount limit: pass the amount you will move"
    );
  });

  it("refuses an amount when the approval states none", () => {
    expect(reason(receipt({ amt: null, cur: null }))).toBe(
      "this approval states no amount"
    );
  });

  it("refuses another currency", () => {
    expect(reason(receipt(), { currency: "USD" })).toBe("currency differs");
  });

  it("refuses a receipt from another workspace", () => {
    expect(reason(receipt({ ws: "someone-else" }))).toBe(
      "receipt is for another workspace"
    );
  });

  it("refuses a receipt for another action", () => {
    expect(reason(receipt(), { action: "refund.void" })).toBe(
      "receipt is for another action"
    );
  });

  it("refuses a receipt for another agent key when the tool names one", () => {
    expect(reason(receipt({ key: "k-a" }), { agentKey: "k-b" })).toBe(
      "approved for another agent key"
    );
  });

  it("refuses an expired receipt", () => {
    expect(reason(receipt(), { now: NOW + 331 })).toBe("receipt has expired");
  });

  it("refuses a receipt issued in the future", () => {
    expect(reason(receipt(), { now: NOW - 31 })).toBe(
      "receipt is from the future"
    );
  });

  it("refuses a receipt used before", () => {
    const seen = new Set<string>();
    verifyReceipt(receipt(), expecting({ seen }));

    expect(reason(receipt(), { seen })).toBe("receipt was already used");
  });

  it("refuses claims that were changed after signing", () => {
    const [format, , signature] = receipt().split(".");
    const [, forged] = receipt({ amt: "3000.00" }).split(".");

    expect(reason(`${format}.${forged}.${signature}`)).toBe(
      "signature does not match"
    );
  });

  it("refuses a key it does not know", () => {
    expect(reason(receipt({ kid: "k9" }))).toBe("signed by an unknown key");
  });

  it("refuses text that is not a receipt", () => {
    expect(reason("vgr2.abc.def")).toBe("not a VariantGate receipt");
  });

  it("takes keys as raw bytes by key id", () => {
    expect(reason(receipt(), { keys: { k1: new Uint8Array(RAW_KEY) } })).toBe(
      "ok"
    );
  });
});

describe("canonicalJson", () => {
  it("writes the cross-language vector the API and Python SDK write", () => {
    const details = {
      amount: "30.00",
      items: [2, 1.5, true, null],
      order: "A-1001",
      to: { email: "ana@example.com", name: "Ana" },
    };

    expect(
      canonicalJson({
        ...details,
        to: { email: "ana@example.com", name: "Ana" },
      })
    ).toBe(
      '{"amount":"30.00","items":[2,1.5,true,null],"order":"A-1001","to":{"email":"ana@example.com","name":"Ana"}}'
    );
  });

  it("sorts keys by UTF-16 code unit", () => {
    expect(canonicalJson({ "\u{1f600}": 2, "｡": 1 })).toBe(
      '{"\u{1f600}":2,"｡":1}'
    );
  });

  it("writes whole numbers without a fraction", () => {
    expect(canonicalJson([1.0, -0, 2.5, -40])).toBe("[1,0,2.5,-40]");
  });

  it("refuses numbers that are not finite", () => {
    expect(() => canonicalJson({ n: Number.NaN })).toThrow(TypeError);
  });
});

describe("receipt hardening", () => {
  it("refuses details that are not plain JSON, such as a Date", () => {
    expect(reason(receipt(), { details: { when: new Date(0) } })).toBe(
      "details differ from what was approved"
    );
  });

  it("refuses a canonical form for a Map", () => {
    expect(() => canonicalJson({ m: new Map() })).toThrow(TypeError);
  });

  it("refuses characters outside base64url in the payload", () => {
    const [format, payload, signature] = receipt().split(".");

    expect(reason(`${format}.${payload}Ł.${signature}`)).toBe(
      "not a VariantGate receipt"
    );
  });

  it("matches a workspace id written in capitals", () => {
    expect(reason(receipt(), { workspace: WORKSPACE.toUpperCase() })).toBe(
      "ok"
    );
  });
});

describe("receipt edge cases", () => {
  function signedPayload(text: string): string {
    const signed = `vgr1.${Buffer.from(text).toString("base64url")}`;
    const signature = sign(null, Buffer.from(signed), privateKey);
    return `${signed}.${signature.toString("base64url")}`;
  }

  it("refuses a payload that is not JSON", () => {
    expect(reason(signedPayload("not json"))).toBe("not a VariantGate receipt");
  });

  it("refuses a payload that is JSON but not an object", () => {
    expect(reason(signedPayload("null"))).toBe("not a VariantGate receipt");
  });

  it("refuses a receipt of another version", () => {
    expect(reason(receipt({ v: 2 }))).toBe("not a VariantGate receipt");
  });

  it("refuses a raw key of the wrong length", () => {
    const keys = { k1: new Uint8Array(RAW_KEY.subarray(0, 31)) };

    expect(reason(receipt(), { keys })).toBe("signature does not match");
  });

  it("refuses an amount that is not a decimal", () => {
    expect(reason(receipt(), { amount: "thirty" })).toBe(
      "amount is above what was approved"
    );
  });

  it("refuses functions in details", () => {
    expect(() => canonicalJson({ run: () => 1 })).toThrow(TypeError);
  });
});
