/**
 * The files a long tool argument names, read before it is cut, so the
 * person deciding and the API's self-edit guard see every file a patch or
 * a long command touches, not only those in its first thousand characters.
 */

/** The most files listed for one patch. */
const MAX_FILES = 50;
/** The longest path kept, in characters. */
const MAX_PATH = 300;

/** `apply_patch` headers, then unified diff headers. */
const HEADERS = [
  /^\*\*\* (?:Add|Update|Delete) File: (?<path>.+)$/iu,
  /^\*\*\* Move to: (?<path>.+)$/iu,
  /^(?:\+\+\+|---) (?:[ab]\/)?(?<path>.+?)(?:\t.*)?$/u,
  /^diff --git a\/(?<from>.+?) b\/(?<path>.+)$/u,
];

/** Characters that end a word of a command. */
const WORD_BREAK = /[\s'";|&<>()`=]+/u;

/**
 * The words of `text` that look like paths: a dot or a slash, no flag, no
 * web address.
 */
export function pathWords(text: string): string[] {
  return text
    .split(WORD_BREAK)
    .filter(
      (word) =>
        word.length > 0 &&
        word.length <= MAX_PATH &&
        !word.startsWith("-") &&
        (word.includes(".") || word.includes("/")) &&
        !(word.includes("://") && !word.toLowerCase().startsWith("file://"))
    );
}

/**
 * The files a cut argument names, at most 50, each once: the files a patch
 * in it changes, then every word that looks like a path.
 */
export function cutPaths(text: string): string[] {
  return [...new Set([...patchedFiles(text), ...pathWords(text)])].slice(
    0,
    MAX_FILES
  );
}

/** The files `text` names as a patch, at most 50, each once. */
export function patchedFiles(text: string): string[] {
  const files = new Set<string>();
  for (const line of text.split("\n")) {
    for (const header of HEADERS) {
      const groups = header.exec(line.trim())?.groups ?? {};
      for (const path of [groups.from, groups.path]) {
        const file = path?.trim().slice(0, MAX_PATH);
        if (file && file !== "/dev/null" && files.size < MAX_FILES) {
          files.add(file);
        }
      }
    }
  }
  return [...files];
}
