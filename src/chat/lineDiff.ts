/** Counts added and removed lines, as a preview list shows them. */

const MAX_CELLS = 4_000_000;

function lines(text: string): string[] {
  return text === "" ? [] : text.replace(/\r?\n$/, "").split(/\r?\n/);
}

export function countLineChanges(before: string, after: string): { added: number; removed: number } {
  let a = lines(before);
  let b = lines(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  a = a.slice(start, a.length - end);
  b = b.slice(start, b.length - end);
  // Very large rewrites are counted as replaced completely.
  if (a.length * b.length > MAX_CELLS) return { added: b.length, removed: a.length };

  let row = new Array<number>(b.length + 1).fill(0);
  for (const line of a) {
    const next = [0];
    for (let j = 0; j < b.length; j++) next.push(line === b[j] ? row[j] + 1 : Math.max(row[j + 1], next[j]));
    row = next;
  }
  const common = row[b.length];
  return { added: b.length - common, removed: a.length - common };
}
