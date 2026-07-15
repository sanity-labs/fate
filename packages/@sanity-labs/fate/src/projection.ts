import type { SanityRelation, SanityTypeConfig } from "./types.ts";

/**
 * Nested tree representation of fate's flat, dotted selection paths.
 */
export type SelectionTree = Map<string, SelectionTree>;

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

const assertFieldName = (value: string): string => {
  if (!IDENTIFIER.test(value)) {
    throw new Error(`@sanity-labs/fate: Invalid field name '${value}' in selection.`);
  }
  return value;
};

export const buildSelectionTree = (select: Iterable<string>): SelectionTree => {
  const root: SelectionTree = new Map();

  for (const path of select) {
    let current = root;
    for (const segment of path.split(".")) {
      if (!segment) {
        continue;
      }

      let next = current.get(segment);
      if (!next) {
        next = new Map();
        current.set(segment, next);
      }
      current = next;
    }
  }

  return root;
};

/** Fields projected on every entity so fate can normalize records. */
const ENTITY_BASE_FIELDS = ["_id", "_type"] as const;

const getRelation = (
  config: SanityTypeConfig | undefined,
  field: string,
): SanityRelation | undefined => config?.fields?.[field];

/**
 * Compiles fate's dotted selection paths into a GROQ projection for one
 * entity type.
 *
 * - Declared reference relations dereference: `"author": author->{...}` /
 *   `"authors": authors[]->{...}`. Dereferenced projections always include
 *   `_id` and `_type` so fate can normalize the nested entities.
 * - Undeclared fields with nested selections project as inline objects:
 *   `"seo": seo{...}`.
 * - Leaf paths project the whole field value (Portable Text and other
 *   unmodeled data passes through as a scalar).
 *
 * Constraints (documented for the eval): relations must be top-level document
 * fields (fate normalizes relations at the top level only), and nested plain
 * selections assume object semantics (select arrays of objects as whole
 * fields instead).
 */
export const compileProjection = ({
  extraFields = [],
  select,
  type,
  types,
}: {
  /** Additional top-level fields to project verbatim, e.g. `_rev` or order fields. */
  extraFields?: ReadonlyArray<string>;
  select: Iterable<string>;
  type: string;
  types: ReadonlyMap<string, SanityTypeConfig>;
}): string => {
  const tree = buildSelectionTree(select);
  for (const field of extraFields) {
    if (!tree.has(field)) {
      tree.set(field, new Map());
    }
  }

  const walkEntity = (currentType: string, currentTree: SelectionTree): string => {
    const config = types.get(currentType);
    const lines: Array<string> = [];
    const fields = new Set([...ENTITY_BASE_FIELDS, ...currentTree.keys()]);

    for (const field of [...fields].toSorted()) {
      if (field === "__typename") {
        continue;
      }

      const fieldName = assertFieldName(field);
      const childTree = currentTree.get(field) ?? new Map<string, SelectionTree>();
      const relation = getRelation(config, field);

      if (relation && "type" in relation) {
        lines.push(`"${fieldName}": ${fieldName}->{ ${walkEntity(relation.type, childTree)} }`);
        continue;
      }

      if (relation && "listOf" in relation) {
        lines.push(`"${fieldName}": ${fieldName}[]->{ ${walkEntity(relation.listOf, childTree)} }`);
        continue;
      }

      if (childTree.size > 0) {
        lines.push(`"${fieldName}": ${fieldName}{ ${walkPlain(childTree)} }`);
        continue;
      }

      lines.push(fieldName);
    }

    return lines.join(", ");
  };

  const walkPlain = (currentTree: SelectionTree): string => {
    const lines: Array<string> = [];

    for (const field of [...currentTree.keys()].toSorted()) {
      const fieldName = assertFieldName(field);
      const childTree = currentTree.get(field);

      if (childTree && childTree.size > 0) {
        lines.push(`"${fieldName}": ${fieldName}{ ${walkPlain(childTree)} }`);
        continue;
      }

      lines.push(fieldName);
    }

    return lines.join(", ");
  };

  return `{ ${walkEntity(type, tree)} }`;
};
