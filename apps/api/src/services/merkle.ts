import crypto from "crypto";

// The tree of RFC 6962 (Certificate Transparency): one hash stands for a whole list, and a few hashes prove one item is in it.
// The first byte keeps an item from ever passing as a pair.
const leaf = (hash: string) => crypto.createHash("sha256").update("\0").update(hash, "hex").digest();
const pair = (left: Buffer, right: Buffer) => crypto.createHash("sha256").update("\x01").update(left).update(right).digest();
/** The largest power of two smaller than n. */
const split = (n: number) => 2 ** (Math.ceil(Math.log2(n)) - 1);

function top(hashes: string[]): Buffer {
  if (hashes.length === 1) return leaf(hashes[0]);
  const k = split(hashes.length);
  return pair(top(hashes.slice(0, k)), top(hashes.slice(k)));
}

/** Items are hex SHA-256 hashes, at least one. */
export const treeRoot = (hashes: string[]): string => top(hashes).toString("hex");

/** The hashes that lead from item `index` to the root, nearest first. */
export function treePath(hashes: string[], index: number): string[] {
  if (hashes.length === 1) return [];
  const k = split(hashes.length);
  const [left, right] = [hashes.slice(0, k), hashes.slice(k)];
  return index < k ? [...treePath(left, index), treeRoot(right)] : [...treePath(right, index - k), treeRoot(left)];
}
