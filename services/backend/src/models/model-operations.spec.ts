import { LOCAL_SEMANTIC_MODEL, VISUAL_MODEL } from "@dataspecer/core-v2/model/known-models";
import { changeRdfsSourceUrls, createReloadOperation } from "@dataspecer/core-v2/semantic-model/operations";
import type { Entity, EntityRecord } from "@dataspecer/core/entity-model";
import type { ModelIdentifier } from "@dataspecer/core/model";
import {
  createRemoveEntityOperation,
  createSetEntityOperation,
  createUndoOperation,
  createUpdateEntityOperation,
  type Operation,
  type OperationInModel,
} from "@dataspecer/core/operation";
import { createCreateModelOperation, createCreateProjectOperation, createRemoveModelOperation, type PackageEntity, type ProjectModelEntity } from "@dataspecer/core/project-model";
import { describe, expect, test } from "vitest";
import { PROJECT_MODEL_ID } from "./model-id.ts";
import { applyOperationsToModelEntities, applyUndoOperationsToModels, diffModelEntitiesToOperations, groupTransactionOperations, type UndoHistoryTransaction } from "./model-operations.ts";
import { NAMED_BLOB_STORE_TYPE } from "./model-types.ts";
import type { TransactionEvents } from "./transaction-model.ts";

const PROJECT = "project";
const MODEL_A = "model-a";
const MODEL_B = "model-b";

function entity(id: string, data: Record<string, unknown> = {}): Entity {
  return { id, type: [], ...data };
}

function inA(...operations: Operation[]): OperationInModel[] {
  return operations.map((operation) => ({ modelId: MODEL_A, operation }));
}

function inB(...operations: Operation[]): OperationInModel[] {
  return operations.map((operation) => ({ modelId: MODEL_B, operation }));
}

function inProject(...operations: Operation[]): OperationInModel[] {
  return operations.map((operation) => ({ modelId: PROJECT_MODEL_ID, operation }));
}

/**
 * Replays each transaction from empty models the same way the backend does,
 * recording the down events it would have recorded. Returns the history
 * together with the resulting (tip) states of all models.
 */
async function buildHistory(transactions: { clientId: string; operations: OperationInModel[] }[]): Promise<{
  history: UndoHistoryTransaction[];
  states: Record<ModelIdentifier, EntityRecord>;
}> {
  const history: UndoHistoryTransaction[] = [];
  let states: Record<ModelIdentifier, EntityRecord> = {};

  for (const transaction of transactions) {
    const { undoOperations, groups } = groupTransactionOperations(transaction.operations);
    const next: Record<ModelIdentifier, EntityRecord> = { ...states };

    if (undoOperations.length > 0) {
      const result = await applyUndoOperationsToModels(undoOperations, history, async (modelId) => next[modelId] ?? {});
      expect(result).not.toBeNull();
      Object.assign(next, result);
    }

    for (const [modelId, operations] of groups) {
      const modelType = (next[PROJECT_MODEL_ID]?.[modelId] as ProjectModelEntity | undefined)?.modelType ?? NAMED_BLOB_STORE_TYPE;
      const projectEntitiesBefore = next[PROJECT_MODEL_ID] ?? {};
      next[modelId] = applyOperationsToModelEntities(modelId, modelType, next[modelId] ?? {}, operations);
      if (modelId === PROJECT_MODEL_ID) {
        // The content of a removed model is deleted together with it.
        for (const removedId of Object.keys(projectEntitiesBefore).filter((id) => next[PROJECT_MODEL_ID]![id] === undefined)) {
          next[removedId] = {};
        }
      }
    }

    const downEvents: TransactionEvents = {};
    for (const modelId of new Set([...Object.keys(states), ...Object.keys(next)])) {
      const down: Record<string, Entity | null> = {};
      for (const entityId of new Set([...Object.keys(states[modelId] ?? {}), ...Object.keys(next[modelId] ?? {})])) {
        if (states[modelId]?.[entityId] !== next[modelId]?.[entityId]) {
          down[entityId] = states[modelId]?.[entityId] ?? null;
        }
      }
      if (Object.keys(down).length > 0) {
        downEvents[modelId] = down;
      }
    }

    history.push({ clientId: transaction.clientId, operations: transaction.operations, downEvents });
    states = next;
  }

  return { history, states };
}

/** History prefix creating the project with one semantic model in it. */
const setUpProject = [
  { clientId: "P", operations: inProject(createCreateProjectOperation(PROJECT), createCreateModelOperation(PROJECT, LOCAL_SEMANTIC_MODEL, MODEL_A)) },
];

describe(diffModelEntitiesToOperations, () => {
  test.each([
    [LOCAL_SEMANTIC_MODEL, "class", { nameProperty: "old" }],
    [LOCAL_SEMANTIC_MODEL, "class-profile", { order: "1" }],
    [VISUAL_MODEL, "visual-node", { color: "#ff0000" }],
  ] as const)("replays property removal for %s / %s", (modelType, type, removed) => {
    const previous = { e: entity("e", { type: [type], ...removed }) };
    const next = { e: entity("e", { type: [type] }) };
    const operations = diffModelEntitiesToOperations(MODEL_A, modelType, previous, next).map(item => item.operation);
    expect(applyOperationsToModelEntities(MODEL_A, modelType, previous, JSON.parse(JSON.stringify(operations)))).toStrictEqual(next);
  });

  test.each(["relationship", "relationship-profile"])("replays removal of a property from a %s end", type => {
    const previous = { r: entity("r", { type: [type], ends: [{ concept: "a" }, { concept: "b", order: "1" }] }) };
    const next = { r: entity("r", { type: [type], ends: [{ concept: "a" }, { concept: "c" }] }) };
    const operations = diffModelEntitiesToOperations(MODEL_A, LOCAL_SEMANTIC_MODEL, previous, next).map(item => item.operation);
    expect(applyOperationsToModelEntities(MODEL_A, LOCAL_SEMANTIC_MODEL, previous, JSON.parse(JSON.stringify(operations)))).toStrictEqual(next);
  });

  test.each(["relationship", "relationship-profile"])("replays a change in the number of %s ends", type => {
    const previous = { r: entity("r", { type: [type], ends: [{ concept: "a" }, { concept: "b" }] }) };
    const next = { r: entity("r", { type: [type], ends: [{ concept: "a" }, { concept: "b" }, { concept: "c" }] }) };
    const operations = diffModelEntitiesToOperations(MODEL_A, LOCAL_SEMANTIC_MODEL, previous, next).map(item => item.operation);
    expect(applyOperationsToModelEntities(MODEL_A, LOCAL_SEMANTIC_MODEL, previous, JSON.parse(JSON.stringify(operations)))).toStrictEqual(next);
  });
});

describe(applyUndoOperationsToModels, () => {
  test("an unreachable undo target does not prevent undoing a later edit", async () => {
    const { history, states } = await buildHistory([
      { clientId: "old", operations: inA(createSetEntityOperation(entity("e1"))) },
      { clientId: "new", operations: inA(createSetEntityOperation(entity("e2"))) },
    ]);
    history[0]!.downEvents = null;
    const result = await applyUndoOperationsToModels(
      [createUndoOperation("old"), createUndoOperation("missing"), createUndoOperation("new")],
      history,
      async modelId => states[modelId] ?? {},
    );
    expect(result?.[MODEL_A]).toEqual({ e1: entity("e1") });
  });

  test("an earlier unresolved undo stays ineffective when its target appears later", async () => {
    const { history, states } = await buildHistory([
      { clientId: "a", operations: inA(createSetEntityOperation(entity("e1"))) },
      { clientId: "b", operations: inA(createSetEntityOperation(entity("e2"))) },
    ]);
    history.splice(1, 0, { clientId: "unresolved", operations: inProject(createUndoOperation("b")), downEvents: {} });
    const result = await applyUndoOperationsToModels([createUndoOperation("a")], history, async modelId => states[modelId] ?? {});
    expect(result?.[MODEL_A]).toEqual({ e2: entity("e2") });
  });

  test("undo and redo restore an entire RDFS reload without fetching", async () => {
    const main = entity(MODEL_A, {
      type: [LOCAL_SEMANTIC_MODEL], label: {}, source: { type: "snapshot", provider: "rdfs", urls: ["https://example.com/old.ttl"] },
    });
    const prefix = [
      ...setUpProject,
      { clientId: "initial", operations: inA(createSetEntityOperation(main)) },
      { clientId: "reload", operations: inA(
        changeRdfsSourceUrls(["https://example.com/new.ttl"]),
        createReloadOperation(),
        createSetEntityOperation(entity("downloaded")),
      ) },
    ];
    const { states: reloaded } = await buildHistory(prefix);
    const { history, states } = await buildHistory([...prefix, { clientId: "undo", operations: inProject(createUndoOperation("reload")) }]);
    expect(states[MODEL_A]).toEqual({ [MODEL_A]: main });
    const redone = await applyUndoOperationsToModels([createUndoOperation("undo")], history, async (modelId) => states[modelId] ?? {});
    expect(redone?.[MODEL_A]).toEqual(reloaded[MODEL_A]);
  });

  test("undoes the last transaction", async () => {
    const { history, states } = await buildHistory([
      { clientId: "A", operations: inA(createSetEntityOperation(entity("e1", { value: "a" }))) },
      { clientId: "B", operations: inA(createUpdateEntityOperation("e1", { value: "b" })) },
    ]);

    const result = await applyUndoOperationsToModels([createUndoOperation("B")], history, async (modelId) => states[modelId] ?? {});
    expect(result?.[MODEL_A]).toEqual({ e1: entity("e1", { value: "a" }) });
  });

  test("cancels the transaction in every model it touched", async () => {
    const { history, states } = await buildHistory([
      { clientId: "A", operations: [...inA(createSetEntityOperation(entity("e1"))), ...inB(createSetEntityOperation(entity("e2")))] },
      { clientId: "B", operations: inB(createSetEntityOperation(entity("e3"))) },
    ]);

    const result = await applyUndoOperationsToModels([createUndoOperation("A")], history, async (modelId) => states[modelId] ?? {});
    expect(result?.[MODEL_A]).toEqual({});
    expect(result?.[MODEL_B]).toEqual({ e3: entity("e3") });
  });

  test("redo: undoing an undo restores the cancelled transaction", async () => {
    const { history, states } = await buildHistory([
      { clientId: "A", operations: inA(createSetEntityOperation(entity("e1"))) },
      { clientId: "U1", operations: inProject(createUndoOperation("A")) },
    ]);
    expect(states[MODEL_A]).toEqual({});

    const result = await applyUndoOperationsToModels([createUndoOperation("U1")], history, async (modelId) => states[modelId] ?? {});
    expect(result?.[MODEL_A]).toEqual({ e1: entity("e1") });
  });

  test("cancels a transaction in the middle and replays the rest", async () => {
    // C creates e2, D updates it. Undoing C replays D on a state where e2
    // does not exist, so the update is ignored and e2 disappears entirely.
    const { history, states } = await buildHistory([
      { clientId: "A", operations: inA(createSetEntityOperation(entity("e1", { value: "a" }))) },
      { clientId: "C", operations: inA(createSetEntityOperation(entity("e2", { value: "c" }))) },
      { clientId: "D", operations: inA(createUpdateEntityOperation("e2", { value: "d" })) },
      { clientId: "E", operations: inA(createSetEntityOperation(entity("e3"))) },
    ]);

    const result = await applyUndoOperationsToModels([createUndoOperation("C")], history, async (modelId) => states[modelId] ?? {});
    expect(result?.[MODEL_A]).toEqual({ e1: entity("e1", { value: "a" }), e3: entity("e3") });
  });

  test("cancelling a transaction whose target precedes an earlier undo", async () => {
    // A and B are each cancelled by a different undo; the replay must apply
    // the earlier undo's cancellation as well, leaving nothing.
    const { history, states } = await buildHistory([
      { clientId: "A", operations: inA(createSetEntityOperation(entity("e1"))) },
      { clientId: "B", operations: inA(createSetEntityOperation(entity("e2"))) },
      { clientId: "U1", operations: inProject(createUndoOperation("A")) },
    ]);
    expect(states[MODEL_A]).toEqual({ e2: entity("e2") });

    const result = await applyUndoOperationsToModels([createUndoOperation("B")], history, async (modelId) => states[modelId] ?? {});
    expect(result?.[MODEL_A]).toEqual({});
  });

  test("undo of a remove restores the entity", async () => {
    const { history, states } = await buildHistory([
      { clientId: "A", operations: inA(createSetEntityOperation(entity("e1", { value: "a" }))) },
      { clientId: "B", operations: inA(createRemoveEntityOperation("e1")) },
    ]);
    expect(states[MODEL_A]).toEqual({});

    const result = await applyUndoOperationsToModels([createUndoOperation("B")], history, async (modelId) => states[modelId] ?? {});
    expect(result?.[MODEL_A]).toEqual({ e1: entity("e1", { value: "a" }) });
  });

  test("undo of a model creation drops the model from the project structure", async () => {
    const { history, states } = await buildHistory([
      ...setUpProject,
      {
        clientId: "B",
        operations: [...inProject(createCreateModelOperation(PROJECT, LOCAL_SEMANTIC_MODEL, MODEL_B)), ...inB(createSetEntityOperation(entity("e1")))],
      },
    ]);
    expect(states[PROJECT_MODEL_ID]?.[MODEL_B]).toBeDefined();

    const result = await applyUndoOperationsToModels([createUndoOperation("B")], history, async (modelId) => states[modelId] ?? {});
    expect(result?.[PROJECT_MODEL_ID]?.[MODEL_B]).toBeUndefined();
    expect((result?.[PROJECT_MODEL_ID]?.[PROJECT] as PackageEntity).subModels).toEqual([MODEL_A]);
    expect(result?.[MODEL_B]).toEqual({});
  });

  test("undo of a model removal restores the model and its content", async () => {
    const { history, states } = await buildHistory([
      ...setUpProject,
      { clientId: "B", operations: inA(createSetEntityOperation(entity("e1", { value: "a" }))) },
      { clientId: "C", operations: inProject(createRemoveModelOperation(MODEL_A)) },
    ]);
    expect(states[PROJECT_MODEL_ID]?.[MODEL_A]).toBeUndefined();
    expect(states[MODEL_A]).toEqual({});

    const result = await applyUndoOperationsToModels([createUndoOperation("C")], history, async (modelId) => states[modelId] ?? {});
    expect((result?.[PROJECT_MODEL_ID]?.[MODEL_A] as ProjectModelEntity).modelType).toBe(LOCAL_SEMANTIC_MODEL);
    expect(result?.[MODEL_A]).toEqual({ e1: entity("e1", { value: "a" }) });
  });

  test("a model removed after the undone transaction stays removed", async () => {
    const { history, states } = await buildHistory([
      ...setUpProject,
      { clientId: "B", operations: inA(createSetEntityOperation(entity("e1"))) },
      { clientId: "C", operations: inA(createSetEntityOperation(entity("e2"))) },
      { clientId: "D", operations: inProject(createRemoveModelOperation(MODEL_A)) },
    ]);

    const result = await applyUndoOperationsToModels([createUndoOperation("B")], history, async (modelId) => states[modelId] ?? {});
    expect(result?.[PROJECT_MODEL_ID]?.[MODEL_A]).toBeUndefined();
    expect(result?.[MODEL_A]).toEqual({});
  });

  test("returns null for an unknown transaction", async () => {
    const { history, states } = await buildHistory([{ clientId: "A", operations: inA(createSetEntityOperation(entity("e1"))) }]);

    expect(await applyUndoOperationsToModels([createUndoOperation("missing")], history, async (modelId) => states[modelId] ?? {})).toBeNull();
  });

  test("returns null when a transaction to rewind through has no recorded events", async () => {
    const { history, states } = await buildHistory([
      { clientId: "A", operations: inA(createSetEntityOperation(entity("e1"))) },
      { clientId: "B", operations: inA(createSetEntityOperation(entity("e2"))) },
    ]);
    history[1] = { ...history[1]!, downEvents: null };

    expect(await applyUndoOperationsToModels([createUndoOperation("A")], history, async (modelId) => states[modelId] ?? {})).toBeNull();
  });
});
