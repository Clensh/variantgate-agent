const GITHUB =
  /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)(?<repo>[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_.-]{1,100})$/u;
const SUFFIX = /\.git$/u;
const BRANCH = /^refs\/heads\/[a-zA-Z0-9_][a-zA-Z0-9_./-]{0,159}$/u;
const OID = /^[a-f0-9]{40}$/u;
const ZERO = "0".repeat(40);

export function pushRequest(url, input) {
  const repository = GITHUB.exec(url)?.groups?.repo?.replace(SUFFIX, "");
  if (!repository || [".", "..", ""].includes(repository.split("/")[1])) {
    throw new Error(
      "Use a standard GitHub SSH or HTTPS URL without credentials."
    );
  }
  const lines = input.split("\n");
  if (lines.length !== 2 || lines[1] !== "") {
    throw new Error("Push exactly one branch at a time.");
  }
  const [source, after, ref, before, ...extra] = lines[0].split(" ");
  if (
    !source ||
    extra.length ||
    !BRANCH.test(ref ?? "") ||
    !OID.test(before ?? "") ||
    !OID.test(after ?? "") ||
    after === ZERO
  ) {
    throw new Error(
      "Expected one branch creation or update with SHA-1 object IDs."
    );
  }
  const change = before === ZERO ? "Create" : "Update";
  return {
    details: { after, before, ref, repository },
    summary: `${change} ${repository} ${ref} at ${after}${before === ZERO ? "" : ` (was ${before})`}`,
  };
}
