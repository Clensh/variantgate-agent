// A stand-in for the VariantGate API, for the self-test workflow only. It
// answers every request with `pending`, then with the verdict in argv[2].
import { createServer } from "node:http";

const [, , verdict] = process.argv;
const answer = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

createServer((req, res) => {
  if (req.headers.authorization !== "Bearer test-key") {
    answer(res, 401, { error: { message: "wrong key" } });
    return;
  }
  const decided = verdict === "approve";
  const base = { allowed: false, changed: false, id: "r1", paused: false };
  if (req.method === "POST") {
    answer(res, 200, { ...base, status: "pending" });
    return;
  }
  answer(res, 200, {
    ...base,
    allowed: decided,
    approved_summary: decided ? "Deploy" : null,
    status: decided ? "approved" : "denied",
  });
}).listen(8787);
