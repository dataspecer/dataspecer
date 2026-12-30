import { createRemoveEntityOperation, createSetEntityOperation, createUpdateEntityOperation } from "../operation/entity-operations.ts";
import { applyOperationsToEntityModel } from "./apply-operations.ts";
import { changesToEntityOperations, diffEntities } from "./diff.ts";
import type { Entity, EntityRecord } from "./entity.ts";

test("diffing two states produces operations that transform one into the other", () => {
  const previous: EntityRecord = {};
  applyOperationsToEntityModel(previous, [
    createSetEntityOperation({ id: "a", type: [], value: 1 } as Entity),
    createSetEntityOperation({ id: "b", type: [], value: 2 } as Entity),
  ]);

  const next = { ...previous };
  applyOperationsToEntityModel(next, [
    // Modified entity.
    createUpdateEntityOperation("a", { value: 42, addedKey: "x" }),
    // Created entity.
    createSetEntityOperation({ id: "c", type: [], value: 3 } as Entity),
    // Deleted entity.
    createRemoveEntityOperation("b"),
  ]);

  const operations = changesToEntityOperations(diffEntities(previous, next));

  applyOperationsToEntityModel(previous, operations);
  expect(previous).toEqual(next);
});

test("removed properties stay removed when operations are saved and replayed", () => {
  const before = { id: "a", type: [], value: 1, label: "old", description: "obsolete" };
  const after = { id: "a", type: [], value: 2, label: undefined };
  const previous = { a: before };
  const operations = changesToEntityOperations(diffEntities(previous, { a: after }));

  applyOperationsToEntityModel(previous, JSON.parse(JSON.stringify(operations)));
  expect(previous).toStrictEqual({ a: { id: "a", type: [], value: 2 } });
});

test("ordinary updates including null remain partial operations", () => {
  const before = { id: "a", type: [], value: 1, label: "old" };
  const after = { ...before, label: null };
  const operations = changesToEntityOperations(diffEntities({ a: before }, { a: after }));
  expect(operations).toMatchObject([{ entityId: "a", update: { label: null } }]);
});
