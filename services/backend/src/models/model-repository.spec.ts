import { createUndoOperation, createUpdateEntityOperation, createVersionOperation } from "@dataspecer/core/operation";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, expect, test, vi } from "vitest";
import { createDatabase } from "../database/database.ts";
import { migrateDatabase } from "../migration-utils/migrate-database.ts";
import { InMemoryStoreModel } from "./in-memory-store-model.ts";
import { PROJECT_MODEL_ID } from "./model-id.ts";
import { ModelRepository } from "./model-repository.ts";
import { ResourceModel } from "./resource-model.ts";
import { TransactionModel } from "./transaction-model.ts";

vi.mock("../configuration.ts", () => ({ default: { localRootIri: "root" } }));

let repository: ModelRepository;
let history: TransactionModel;

beforeEach(async () => {
  const connection = new DatabaseSync(":memory:");
  const database = createDatabase(connection);
  const store = new InMemoryStoreModel();
  await migrateDatabase(connection, store);
  const resources = new ResourceModel(store, database);
  history = new TransactionModel(database);
  repository = new ModelRepository(resources, history);
  await resources.createPackage(null, "root", {});
  await resources.createPackage("root", "project", {});
  await resources.createPackage("root", "reused", {});
  return () => database.destroy();
});

test("a removed setting stays removed after undo and redo read the saved history", async () => {
  await repository.setModelJson("project", { language: "en", theme: "dark" });
  await repository.setModelJson("project", { language: "en" });
  const removal = (await history.getBranchHistory("project")).at(-1)!;

  await repository.applyTransactions("project", [
    { id: "undo", operations: [{ modelId: PROJECT_MODEL_ID, operation: createUndoOperation(removal.clientId) }] },
  ]);
  expect((await repository.getModelEntities("project"))?.project).toMatchObject({ language: "en", theme: "dark" });

  await repository.applyTransactions("project", [
    { id: "redo", operations: [{ modelId: PROJECT_MODEL_ID, operation: createUndoOperation("undo") }] },
  ]);
  expect((await repository.getModelEntities("project"))?.project).toEqual({ id: "project", type: [], language: "en" });
});

test.each([["a", "b"], ["b", "a"]])("undoing %s and %s together cancels both edits and can be redone", async (first, second) => {
  await repository.applyTransactions("project", [
    { id: "a", operations: [{ modelId: "project", operation: createUpdateEntityOperation("project", { value: 1 }) }] },
    { id: "b", operations: [{ modelId: "project", operation: createUpdateEntityOperation("project", { value: 2 }) }] },
    { id: "undo", operations: [
      { modelId: PROJECT_MODEL_ID, operation: createUndoOperation(first) },
      { modelId: PROJECT_MODEL_ID, operation: createUndoOperation(second) },
    ] },
  ]);
  expect((await repository.getModelEntities("project"))?.project).toEqual({ id: "project", type: [] });
  const undo = (await history.getBranchHistory("project")).at(-1)!;
  expect(undo.downEvents?.project?.project).toMatchObject({ value: 2 });

  await repository.applyTransactions("project", [
    { id: "redo", operations: [{ modelId: PROJECT_MODEL_ID, operation: createUndoOperation("undo") }] },
  ]);
  expect((await repository.getModelEntities("project"))?.project).toMatchObject({ value: 2 });
});

test("undo and version markers follow a multi-project transaction in the same batch", async () => {
  await repository.applyTransactions("project", [
    { id: "edit", operations: [
      { modelId: "project", operation: createUpdateEntityOperation("project", { value: 1 }) },
      { modelId: "reused", operation: createUpdateEntityOperation("reused", { value: 2 }) },
    ] },
    { id: "version", operations: [{ modelId: PROJECT_MODEL_ID, operation: createVersionOperation("edit", "1.0") }] },
    { id: "undo", operations: [{ modelId: PROJECT_MODEL_ID, operation: createUndoOperation("edit") }] },
  ]);
  for (const id of ["project", "reused"]) {
    expect((await history.getBranchHistory(id)).map(transaction => transaction.clientId)).toEqual(["edit", "version", "undo"]);
    expect((await repository.getModelEntities(id))?.[id]).toEqual({ id, type: [] });
  }
});
