import type { AnyRecord, SanityOrdering } from "./types.ts";

const ORDER_FIELD = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;

export type NormalizedOrdering = ReadonlyArray<{
  direction: "asc" | "desc";
  field: string;
}>;

export const DEFAULT_ORDER: NormalizedOrdering = [
  { direction: "desc", field: "_createdAt" },
  { direction: "asc", field: "_id" },
];

/**
 * Validates an ordering and guarantees a unique, stable position for every
 * document by appending `_id asc` as a tiebreaker when missing.
 */
export const normalizeOrder = (order?: SanityOrdering): NormalizedOrdering => {
  if (!order || order.length === 0) {
    return DEFAULT_ORDER;
  }

  const normalized = order.map(({ direction, field }) => {
    if (!ORDER_FIELD.test(field)) {
      throw new Error(`@sanity-labs/fate: Invalid order field '${field}'.`);
    }
    if (direction !== "asc" && direction !== "desc") {
      throw new Error(`@sanity-labs/fate: Invalid order direction '${String(direction)}'.`);
    }
    return { direction, field };
  });

  if (!normalized.some(({ field }) => field === "_id")) {
    normalized.push({ direction: "asc", field: "_id" });
  }

  return normalized;
};

const invert = (direction: "asc" | "desc") => (direction === "asc" ? "desc" : "asc");

/**
 * Builds the GROQ `order(...)` pipe for an ordering. Backward pagination
 * inverts every component so the page can be fetched with a plain slice and
 * reversed client-side.
 */
export const orderClause = (order: NormalizedOrdering, inverted = false): string =>
  `order(${order
    .map(({ direction, field }) => `${field} ${inverted ? invert(direction) : direction}`)
    .join(", ")})`;

const encode = (value: string): string => {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
};

const decode = (value: string): string => {
  const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
  const bytes = Uint8Array.from(binary, (char) => char.codePointAt(0) ?? 0);
  return new TextDecoder().decode(bytes);
};

/**
 * Cursors encode the ordering values of a row (e.g. `[_createdAt, _id]`) as
 * base64url JSON. They stay valid as long as the ordering definition does.
 */
export const encodeCursor = (values: ReadonlyArray<unknown>): string =>
  encode(JSON.stringify(values));

export const decodeCursor = (cursor: string, order: NormalizedOrdering): Array<unknown> => {
  let values: unknown;
  try {
    values = JSON.parse(decode(cursor));
  } catch {
    throw new Error(`@sanity-labs/fate: Malformed pagination cursor.`);
  }

  if (!Array.isArray(values) || values.length !== order.length) {
    throw new Error(`@sanity-labs/fate: Pagination cursor does not match the list ordering.`);
  }

  return values;
};

const getValueAtPath = (record: AnyRecord, path: string): unknown => {
  let current: unknown = record;
  for (const segment of path.split(".")) {
    if (!current || typeof current !== "object") {
      return undefined;
    }
    current = (current as AnyRecord)[segment];
  }
  return current;
};

export const cursorForRecord = (record: AnyRecord, order: NormalizedOrdering): string =>
  encodeCursor(order.map(({ field }) => getValueAtPath(record, field)));

/**
 * Builds the documented GROQ cursor comparison for a compound ordering: the
 * lexicographic "rows strictly after (or before) the cursor row" condition.
 *
 * For ordering `f₁ d₁, …, fₙ dₙ` and cursor values `v₁…vₙ`:
 *
 * `(f₁ > v₁) || (f₁ == v₁ && f₂ > v₂) || …` with `>` per component for `asc`
 * (flipped for `desc`), and the whole comparison inverted for `before`.
 */
export const cursorCondition = (
  order: NormalizedOrdering,
  cursor: string,
  direction: "after" | "before",
  paramPrefix = "__cursor",
): { condition: string; params: AnyRecord } => {
  const values = decodeCursor(cursor, order);
  const params: AnyRecord = {};
  const branches: Array<string> = [];
  const equalities: Array<string> = [];

  order.forEach(({ direction: fieldDirection, field }, index) => {
    const forward = fieldDirection === "asc" ? ">" : "<";
    const backward = fieldDirection === "asc" ? "<" : ">";
    const comparison = `${field} ${direction === "after" ? forward : backward} $${paramPrefix}${index}`;
    const parts = [...equalities, comparison];
    branches.push(order.length > 1 ? `(${parts.join(" && ")})` : comparison);
    equalities.push(`${field} == $${paramPrefix}${index}`);
    params[`${paramPrefix}${index}`] = values[index];
  });

  return {
    condition: branches.length > 1 ? `(${branches.join(" || ")})` : (branches[0] ?? "true"),
    params,
  };
};
