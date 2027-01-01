const REPO = /^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_.-]{1,100}$/u;
const NUMBER = /^[1-9]\d{0,9}$/u;
const SHA = /^[a-f0-9]{40}$/u;

export const usage = `Ask before testing a GitHub pull request. Never runs PR code or writes to GitHub.

  gh variantgate trial
  gh variantgate trial --inbox
  gh variantgate preview [OWNER/REPO NUMBER]
  gh variantgate login
  gh variantgate ask OWNER/REPO NUMBER HEAD_SHA
  gh variantgate logout

Trial checks a fictional push offline. Add --inbox for a real demo request.
Preview reads GitHub only, defaulting to the current branch. Ask sends the PR URL and commit to VariantGate.
Only a successful ask applies to that exact commit. Never test a moving ref.`;

export class ChangedHead extends Error {}

export function plan([verb, repo, number, sha, ...extra], read) {
  if (
    !(
      REPO.test(repo ?? "") &&
      ![".", ".."].includes(repo.split("/")[1]) &&
      NUMBER.test(number ?? "") &&
      !extra.length &&
      ((verb === "preview" && sha === undefined) ||
        (verb === "ask" && SHA.test(sha ?? "")))
    )
  ) {
    throw new Error(usage);
  }

  const { url, headRefOid, state } = read(repo, number);
  const expected = `https://github.com/${repo}/pull/${number}`;
  if (
    typeof url !== "string" ||
    url.toLowerCase() !== expected.toLowerCase() ||
    typeof headRefOid !== "string" ||
    !SHA.test(headRefOid) ||
    state !== "OPEN"
  ) {
    throw new Error(
      "Expected an open pull request at the specified GitHub URL."
    );
  }
  if (sha && sha !== headRefOid) {
    throw new ChangedHead(
      "The PR head changed. Preview the new commit before asking."
    );
  }

  const summary = `Run tests for ${repo}#${number} at ${headRefOid}`;
  if (verb === "preview") {
    return {
      preview: `${summary}\n${url}\nNo request sent. To ask, run:\ngh variantgate ask ${repo} ${number} ${headRefOid}`,
    };
  }
  return {
    args: [
      "ask",
      "--agent",
      "gh-variantgate",
      "--action",
      "github.pr.test",
      "--summary",
      summary,
      "--details",
      JSON.stringify({ head: headRefOid, url }),
      "--timeout",
      "120",
    ],
  };
}

const PULL_URL =
  /^https:\/\/github\.com\/(?<repo>[^/]+\/[^/]+)\/pull\/(?<number>\d+)$/u;

/** Use one snapshot for both the repository identity and the head. */
export function current(pr) {
  const match = typeof pr?.url === "string" && PULL_URL.exec(pr.url);
  if (!match) {
    throw new Error("Expected a GitHub.com pull request for this branch.");
  }
  return plan(["preview", match.groups.repo, match.groups.number], () => pr);
}
