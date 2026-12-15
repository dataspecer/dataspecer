import { LOCAL_PACKAGE, LOCAL_SEMANTIC_MODEL, VISUAL_MODEL } from "@dataspecer/core-v2/model/known-models";
import {
  createSetEntityOperation, createUndoOperation, createUpdateEntityOperation, createVersionOperation,
  type Operation, type OperationInModel,
} from "@dataspecer/core/operation";
import {
  createCreateModelOperation, createCreateProjectOperation, createRemoveModelOperation,
  isCreateModelOperation, isRemoveModelOperation, PROJECT_MODEL_ID,
} from "@dataspecer/core/project-model";
import JSZip from "jszip";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import configuration from "../configuration.ts";
import { createDatabase } from "../database/database.ts";
import type { Database } from "../database/schema.ts";
import { PackageExporter } from "../export-import/export.ts";
import { PackageImporter } from "../export-import/import.ts";
import { migrateDatabase } from "../migration-utils/migrate-database.ts";
import { BACKUP_MIGRATIONS_FILE, BackupVersionTooNewError } from "../migration-utils/migrate-backup.ts";
import { InMemoryStoreModel } from "./in-memory-store-model.ts";
import { ModelRepository } from "./model-repository.ts";
import { ResourceModel } from "./resource-model.ts";
import { TransactionModel } from "./transaction-model.ts";

const root = configuration.localRootIri;
const external = "https://example.org/term";
let db: Database;
let stores: InMemoryStoreModel;
let resources: ResourceModel;
let history: TransactionModel;
let repository: ModelRepository;

beforeEach(async () => {
  const connection = new DatabaseSync(":memory:");
  db = createDatabase(connection);
  stores = new InMemoryStoreModel();
  await migrateDatabase(connection, stores);
  resources = new ResourceModel(stores, db);
  history = new TransactionModel(db);
  repository = new ModelRepository(resources, history);
  await resources.createPackage(null, root, {});
});

afterEach(async () => {
  await db.destroy();
});

function inProject(operation: Operation): OperationInModel {
  return { modelId: PROJECT_MODEL_ID, operation };
}

async function createSource() {
  await repository.createPackage(root, "reused", {});
  const project = createCreateProjectOperation("source");
  project.label = { en: "Original" };
  const local = { id: "local", type: [], target: external };
  const view = { id: "view-id", type: ["visual-view"], initialPositions: null };
  const svg = { id: "diagram#svg", type: [], owner: "diagram", term: "local" };
  const data = { id: "source", type: [], dataStructuresImportPackages: ["reused"], views: { diagram: view.id } };
  await repository.applyTransactions("source", [{
    id: "initial",
    time: "2025-01-01T10:00:00.000Z",
    operations: [
      inProject(project),
      inProject(createUpdateEntityOperation("source", { tags: ["tag"], custom: { modelRef: "vocabulary" } })),
      inProject(createCreateModelOperation("source", LOCAL_PACKAGE, "folder")),
      inProject(createCreateModelOperation("folder", LOCAL_SEMANTIC_MODEL, "vocabulary")),
      inProject(createCreateModelOperation("folder", VISUAL_MODEL, "diagram")),
      { modelId: "source", operation: createSetEntityOperation(data) },
      { modelId: "vocabulary", operation: createSetEntityOperation(local) },
      { modelId: "vocabulary", operation: createSetEntityOperation({ id: external, type: [] }) },
      { modelId: "diagram", operation: createSetEntityOperation(view) },
      { modelId: "diagram#svg", operation: createSetEntityOperation(svg) },
    ],
  }, {
    id: "edit",
    operations: [{ modelId: "vocabulary", operation: createUpdateEntityOperation("local", { target: "diagram" }) }],
  }]);
}

async function checkCopy(iri: string) {
  const project = (await repository.getPackage(iri))!;
  expect(project.subResources).toHaveLength(1);
  const folder = (await repository.getPackage(project.subResources[0]!.iri))!;
  const vocabulary = folder.subResources.find(resource => resource.types[0] === LOCAL_SEMANTIC_MODEL)!;
  const diagram = folder.subResources.find(resource => resource.types[0] === VISUAL_MODEL)!;
  const entities = (await repository.getModelEntities(vocabulary.iri))!;
  const term = Object.keys(entities).find(id => id !== vocabulary.iri && id !== external)!;
  const view = Object.keys((await repository.getModelEntities(diagram.iri))!)[0]!;
  expect(iri).not.toBe("source");
  expect(folder.iri).not.toBe("folder");
  expect(vocabulary.iri).not.toBe("vocabulary");
  expect(diagram.iri).not.toBe("diagram");
  expect(term).not.toBe("local");
  expect(view).not.toBe("view-id");
  expect(entities[external]?.id).toBe(external);
  expect(entities[term]).toMatchObject({ id: term, target: diagram.iri });
  expect(project.userMetadata).toMatchObject({ tags: ["tag"], custom: { modelRef: vocabulary.iri } });
  expect(await repository.getResourceStoreJson(iri)).toMatchObject({ dataStructuresImportPackages: ["reused"], views: { [diagram.iri]: view } });
  expect(await repository.getResourceStoreJson(diagram.iri, "svg")).toMatchObject({ id: diagram.iri + "#svg", owner: diagram.iri, term });
  expect(diagram.dataStores.svg).not.toBe((await repository.getResource("diagram"))!.dataStores.svg);
  return { folder, vocabulary, diagram, term };
}

describe("project cloning", () => {
  it.each([false, true])("clones the owned tree, labels, tags and dates (history %s)", async includeHistory => {
    await createSource();
    await db.updateTable("Resource").set({ createdAt: 100, modifiedAt: 200, subtreeModifiedAt: 300 }).execute();
    await repository.recordEvolutionTransactions("source", "folder", [{
      id: "pending", operations: [inProject(createUpdateEntityOperation("folder", { label: { en: "Pending" } }))],
    }], {});
    const label = { en: "Copy", cs: "Kopie" };
    const clone = await repository.cloneProject("source", { includeHistory, label });
    if (typeof clone === "string") throw new Error(clone);
    expect(clone.userMetadata.label).toEqual(label);
    expect(clone.hasPendingEvolution).toBe(false);
    const { folder, vocabulary, diagram } = await checkCopy(clone.iri);
    for (const resource of [clone, folder, vocabulary, diagram]) {
      expect(resource.metadata).toEqual({ creationDate: new Date(100), modificationDate: new Date(200) });
      const row = await db.selectFrom("Resource").select("subtreeModifiedAt").where("iri", "=", resource.iri).executeTakeFirstOrThrow();
      expect(row.subtreeModifiedAt).toBe(300);
    }
    const log = await history.getBranchTransactions(clone.iri);
    expect(log).toHaveLength(includeHistory ? 3 : 1);
    if (includeHistory) {
      await repository.applyTransactions(clone.iri, [{ id: "undo-name", operations: [inProject(createUndoOperation(log[2]!.id))] }]);
      expect((await repository.getResource(clone.iri))!.userMetadata.label).toEqual({ en: "Original" });
    }
    expect((await repository.getPackage("source"))!.hasPendingEvolution).toBe(true);
    expect((await repository.getPackage(root))!.subResources).toHaveLength(3);
  });

  it("isolates undo and version targets and preserves past events for deleted models", async () => {
    await createSource();
    await repository.applyTransactions("source", [
      { id: "version", operations: [inProject(createVersionOperation("edit", "1.0"))] },
      { id: "undo", operations: [inProject(createUndoOperation("edit"))] },
      { id: "create", operations: [inProject(createCreateModelOperation("source", LOCAL_PACKAGE, "old"))] },
      { id: "remove", operations: [inProject(createRemoveModelOperation("old"))] },
    ]);
    const original = await history.getBranchTransactions("source");
    const clone = await repository.cloneProject("source", { includeHistory: true });
    if (typeof clone === "string") throw new Error(clone);
    const log = await history.getBranchTransactions(clone.iri);
    expect(log.map(t => t.time)).toEqual(original.map(t => t.time));
    expect(log.flatMap(t => t.operations.map(o => o.operation.id))).toEqual(original.flatMap(t => t.operations.map(o => o.operation.id)));
    for (const transaction of log) {
      expect(await history.getProjectsOfTransaction(transaction.id)).toEqual([clone.iri]);
    }
    expect(log[2]!.operations[0]!.operation).toMatchObject({ versionedTransactionId: log[1]!.id });
    expect(log[3]!.operations[0]!.operation).toMatchObject({ cancelTransactionId: log[1]!.id });
    const create = log[4]!.operations[0]!.operation;
    const remove = log[5]!.operations[0]!.operation;
    if (!isCreateModelOperation(create) || !isRemoveModelOperation(remove)) throw new Error("Missing historical operations");
    expect(create.modelId).not.toBe("old");
    expect(remove.modelId).toBe(create.modelId);
    expect(log[5]!.downEvents?.[PROJECT_MODEL_ID]?.[create.modelId]).toMatchObject({ id: create.modelId, projectId: clone.iri });
    expect(log[5]!.upEvents?.[PROJECT_MODEL_ID]?.[create.modelId]).toBeNull();
    await repository.applyTransactions(clone.iri, [{ id: "restore", operations: [inProject(createUndoOperation(log[5]!.id))] }]);
    expect(await repository.getResource(create.modelId)).not.toBeNull();
    expect(await repository.getResource("old")).toBeNull();
    expect(await history.getBranchTransactions("source")).toEqual(original);
  });

  it("keeps an incomplete history and falls back to one transaction for an unrecorded project", async () => {
    await resources.createPackage(root, "legacy", {});
    await resources.setResourceStoreJson("legacy", { state: "snapshot" });
    for (const recorded of [false, true]) {
      if (recorded) {
        await history.createTransactions("legacy", [{ id: "partial", operations: [inProject(createVersionOperation("unavailable", "label"))] }]);
      }
      const clone = await repository.cloneProject("legacy", { includeHistory: true });
      if (typeof clone === "string") throw new Error(clone);
      expect(await repository.getResourceStoreJson(clone.iri)).toMatchObject({ state: "snapshot" });
      const log = await history.getBranchTransactions(clone.iri);
      expect(log).toHaveLength(1);
      expect(log[0]!.operations.some(item => "projectId" in item.operation)).toBe(!recorded);
      if (recorded) expect(log[0]!.downEvents).toBeUndefined();
    }
  });

  it.each([false, true])("preserves empty stores and absent metadata fields (history %s)", async includeHistory => {
    await repository.createPackage(root, "original", { tags: ["untitled"] });
    await repository.createResource("original", "empty-diagram", VISUAL_MODEL, {});
    await resources.setResourceStoreJson("empty-diagram", { entities: [] });
    const clone = await repository.cloneProject("original", { includeHistory });
    if (typeof clone === "string") throw new Error(clone);
    expect(clone.userMetadata).toEqual({ tags: ["untitled"] });
    const diagram = clone.subResources![0]!;
    expect(diagram.userMetadata).toEqual({});
    expect(await repository.getResourceStoreJson(diagram.iri)).toMatchObject({ entities: [] });
  });

  it("rejects missing and nested resources and removes a partial clone after a store failure", async () => {
    await createSource();
    expect(await repository.cloneProject("missing")).toBe("not-found");
    for (const id of [root, "folder", "vocabulary"]) {
      expect(await repository.cloneProject(id)).toBe("not-project");
    }
    const write = vi.spyOn(stores, "set").mockRejectedValueOnce(new Error("Write failed"));
    const remove = vi.spyOn(stores, "remove");
    await expect(repository.cloneProject("source")).rejects.toThrow("Write failed");
    expect(remove).toHaveBeenCalledWith(write.mock.calls[0]![0]);
    expect((await repository.getPackage(root))!.subResources.map(r => r.iri).sort()).toEqual(["reused", "source"]);
  });
});

describe("ZIP import", () => {
  it("migrates legacy labels before remapping and rejects newer backup versions", async () => {
    const zip = new JSZip();
    zip.file("project/.meta.json", JSON.stringify({ iri: "original" }));
    zip.file("project/vocab.meta.json", JSON.stringify({ iri: "vocab", types: [LOCAL_SEMANTIC_MODEL] }));
    zip.file("project/vocab.model.json", JSON.stringify({ modelId: "vocab", modelAlias: "Slovník", entities: {} }));
    const importer = new PackageImporter(repository);
    const [iri] = await importer.doImport(await zip.generateAsync({ type: "nodebuffer" }), true);
    const vocabulary = (await repository.getPackage(iri!))!.subResources[0]!;
    expect(vocabulary.iri).not.toBe("vocab");
    expect(await repository.getResourceStoreJson(vocabulary.iri)).toMatchObject({ modelId: vocabulary.iri, label: { cs: "Slovník" } });
    zip.file(BACKUP_MIGRATIONS_FILE, JSON.stringify({ version: Number.MAX_SAFE_INTEGER }));
    await expect(importer.doImport(await zip.generateAsync({ type: "nodebuffer" }), true)).rejects.toBeInstanceOf(BackupVersionTooNewError);
    expect((await repository.getPackage(root))!.subResources).toHaveLength(1);
  });

  it("defaults to preserved IDs and can repeatedly restore the same backup with fresh IDs", async () => {
    await createSource();
    const zip = await new PackageExporter(repository).doExport("source");
    const importer = new PackageImporter(repository);
    await expect(importer.doImport(zip)).rejects.toThrow("already exists");
    await expect(importer.doImport(zip, false)).rejects.toThrow("already exists");
    const [first] = await importer.doImport(zip, true);
    const [second] = await importer.doImport(zip, true);
    expect(first).not.toBe(second);
    await checkCopy(first!);
    await checkCopy(second!);
  });

  it("maps references across projects from the same archive and preserves external references", async () => {
    const zip = new JSZip();
    zip.file("first/.meta.json", JSON.stringify({ iri: "first" }));
    zip.file("second/.meta.json", JSON.stringify({ iri: "second" }));
    zip.file("first/.model.json", JSON.stringify({ dataStructuresImportPackages: ["second", "other"] }));
    const importer = new PackageImporter(repository);
    const exported = await zip.generateAsync({ type: "nodebuffer" });
    expect((await importer.doImport(exported)).sort()).toEqual(["first", "second"]);
    const ids = await importer.doImport(exported, true);
    const imported = await Promise.all(ids.map(iri => repository.getResourceStoreJson(iri)));
    const first = imported.findIndex(model => model?.dataStructuresImportPackages);
    expect(imported[first].dataStructuresImportPackages).toEqual([ids[1 - first], "other"]);
  });
});
