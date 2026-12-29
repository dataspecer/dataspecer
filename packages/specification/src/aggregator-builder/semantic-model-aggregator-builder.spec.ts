import { describe, expect, it, vi } from "vitest";
import { PROJECT_MODEL_MODEL_ENTITY, type PackageEntity } from "@dataspecer/core/project-model";
import { createSetEntityOperation, createUpdateEntityOperation, type OperationInModel } from "@dataspecer/core/operation";
import { getDataSpecificationWithModels } from "../specification/adapter.ts";
import { LOCAL_PACKAGE, LOCAL_SEMANTIC_MODEL, V1 } from "@dataspecer/core-v2/model/known-models";
import { applyOperationsToSemanticModel } from "@dataspecer/core-v2/semantic-model";
import { createDefaultSemanticModelProfileOperationFactory } from "@dataspecer/core-v2/semantic-model/profile/operations";
import { SEMANTIC_MODEL_CLASS, type CachedSubgraph, type SemanticModelClass } from "@dataspecer/core-v2/semantic-model/concepts";
import { SEMANTIC_MODEL_CLASS_PROFILE, type SemanticModelClassProfile } from "@dataspecer/core-v2/semantic-model/profile/concepts";
import type { Entity, EntityChange, EntityRecord } from "@dataspecer/core/entity-model";
import type { ApplicationProfileHierarchyEntity, ModelHierarchyEntity, SpecificationHierarchyEntity, VocabularyHierarchyEntity } from "@dataspecer/model-hierarchy";
import { aggregate, build, buildForEditing } from "./semantic-model-aggregator-builder.ts";
import * as cimAdapter from "./cim-adapter.ts";

function vocabulary(id: string): VocabularyHierarchyEntity {
  return {
    id, type: ["vocabulary"], modelType: LOCAL_SEMANTIC_MODEL, label: {}, projectId: "project",
    specificationId: "project",
  };
}

function profile(id: string, profiles: string[], specificationId = "project"): ApplicationProfileHierarchyEntity {
  return {
    id, type: ["application-profile"], modelType: LOCAL_SEMANTIC_MODEL, label: {}, projectId: "project",
    specificationId, profiles,
  };
}

function specification(id: string, vocabularies: string[], applicationProfile: string | null = null, usedExternalSpecifications: string[] = []): SpecificationHierarchyEntity {
  return {
    id, type: ["specification"], modelType: LOCAL_PACKAGE, label: {}, projectId: "project",
    specificationId: id, vocabularies, applicationProfile, usedExternalSpecifications, reusedProjects: [],
  };
}

function semanticClass(id: string): SemanticModelClass {
  return { id, type: [SEMANTIC_MODEL_CLASS], iri: `https://example.com/${id}`, name: { en: id }, description: {} };
}

function classProfile(id: string, source: string): SemanticModelClassProfile {
  return {
    id, type: [SEMANTIC_MODEL_CLASS_PROFILE], iri: `https://example.com/${id}`, profiling: [source],
    name: null, nameFromProfiled: source, description: null, descriptionFromProfiled: source,
    usageNote: null, usageNoteFromProfiled: null, externalDocumentationUrl: null, tags: [], controlledVocabularies: undefined,
  };
}

function semanticModel(id: string, entities: Entity[] = []): EntityRecord {
  return {
    [id]: { id, type: [LOCAL_SEMANTIC_MODEL] },
    ...Object.fromEntries(entities.map((entity) => [entity.id, entity])),
  };
}

describe("aggregation from hierarchy entities", () => {
  it("keeps live IRIs and inherited provenance equal to a fresh snapshot after metadata changes", () => {
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", [], "profile"),
      profile: profile("profile", ["source-model"]), "source-model": vocabulary("source-model"),
    };
    const models: Record<string, EntityRecord> = {
      profile: semanticModel("profile", [{ ...classProfile("selected", "source"), iri: "Selected" } as SemanticModelClassProfile]),
      "source-model": semanticModel("source-model", [{ ...semanticClass("source"), iri: "Source" } as SemanticModelClass]),
    };
    const listeners: ((changes: Record<string, EntityChange[]>) => void)[] = [];
    const view = build("project", hierarchy, models, listener => {
      listeners.push(listener);
      return () => {};
    });
    const notify = vi.fn();
    view.subscribeToChanges(notify);
    for (const modelId of ["source-model", "profile"]) {
      for (const baseIri of ["https://first.example/", "https://second.example/", ""]) {
        const previous = models[modelId]![modelId]!;
        const next = { ...previous, baseIri };
        models[modelId] = { ...models[modelId], [modelId]: next };
        listeners.forEach(listener => listener({ [modelId]: [{ previous, next }] }));
        expect(view.getAggregatedEntities()).toEqual(aggregate("project", hierarchy, models));
        expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ selected: expect.anything() }), []);
      }
    }
  });

  it.each(["source-model", "profile"])("uses the final state when %s deletes and recreates an entity in one batch", modelId => {
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", [], "profile"),
      profile: profile("profile", ["source-model"]), "source-model": vocabulary("source-model"),
    };
    const models: Record<string, EntityRecord> = {
      profile: semanticModel("profile", [classProfile("selected", "source")]),
      "source-model": semanticModel("source-model", [semanticClass("source")]),
    };
    const listeners: ((changes: Record<string, EntityChange[]>) => void)[] = [];
    const view = build("project", hierarchy, models, listener => {
      listeners.push(listener);
      return () => {};
    });
    const id = modelId === "profile" ? "selected" : "source";
    const previous = models[modelId]![id]!;
    const next = { ...previous, name: { en: "Recreated" } };
    models[modelId] = { ...models[modelId], [id]: next };
    listeners.forEach(listener => listener({ [modelId]: [{ previous, next: null }, { previous: null, next }] }));
    expect(view.getAggregatedEntities()).toEqual(aggregate("project", hierarchy, models));
    expect(view.getLocalEntity("selected")).not.toBeNull();

    delete models[modelId]![id];
    listeners.forEach(listener => listener({ [modelId]: [{ previous: next, next: previous }, { previous, next: null }] }));
    expect(view.getAggregatedEntities()).toEqual(aggregate("project", hierarchy, models));
  });

  it("keeps merge precedence stable when a colliding entity is deleted and restored", () => {
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", ["first", "second"]), first: vocabulary("first"), second: vocabulary("second"),
    };
    const first = { ...semanticClass("shared"), name: { en: "First" } };
    const second = { ...semanticClass("shared"), name: { en: "Second" } };
    const models = { first: { shared: first }, second: { shared: second } };
    const listeners: ((changes: Record<string, EntityChange[]>) => void)[] = [];
    const view = build("project", hierarchy, models, listener => {
      listeners.push(listener);
      return () => {};
    });
    listeners.forEach(listener => listener({ first: [{ previous: first, next: null }] }));
    expect(view.getLocalEntity("shared")).toMatchObject({ name: second.name });
    listeners.forEach(listener => listener({ first: [{ previous: null, next: first }] }));
    expect(view.getAggregatedEntities()).toEqual(aggregate("project", hierarchy, models));
    expect(view.getLocalEntity("shared")).toMatchObject({ name: first.name });
  });

  it("returns the same inherited values and provenance as the editor through a snapshot", () => {
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", [], "profile"),
      profile: profile("profile", ["source"]), source: vocabulary("source"),
    };
    const models = {
      profile: semanticModel("profile", [classProfile("selected", "source")]),
      source: { source: semanticClass("source") },
    };
    const before = structuredClone(models);
    const entities = aggregate("project", hierarchy, models);
    const editor = buildForEditing("project", hierarchy, models, undefined, vi.fn());

    expect(entities).toEqual(editor.getAggregatedEntities());
    expect(entities.selected).toMatchObject({
      name: { en: "source" },
      sources: [{ id: "source" }],
    });
    expect(entities.selected).not.toHaveProperty("aggregatedEntity");
    expect(JSON.parse(JSON.stringify(entities))).toEqual(entities);
    expect(models).toEqual(before);
  });

  it("selects vocabulary roots from a specification, independent of record order", async () => {
    const source = semanticClass("source");
    const other = semanticClass("other");
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      second: vocabulary("second"), first: vocabulary("first"),
      project: specification("project", ["first", "second"]),
      another: specification("another", ["second"]),
    };
    const aggregator = build("project", hierarchy, { first: { source }, second: { other } });

    expect(Object.keys(build("another", hierarchy, { second: { other } }).getAggregatedEntities())).toEqual(["other"]);
    expect(Object.keys(aggregator.getAggregatedEntities())).toEqual(["source", "other"]);
    expect(aggregator.getLocalEntity("source")).toMatchObject({ conceptIris: [source.iri] });
    expect((await buildForEditing("project", hierarchy, { first: { source }, second: { other } }, undefined, vi.fn()).search("")).map((entity) => entity.id)).toEqual(["source", "other"]);
  });

  it("exposes only the profile by default and includes all sources with forced pass-through", () => {
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", ["local"], "profile", ["external"]),
      profile: profile("profile", ["local", "external"]), local: vocabulary("local"), external: vocabulary("external"),
    };
    const models = {
      profile: semanticModel("profile", [classProfile("selected", "source")]),
      local: { local: semanticClass("local") }, external: { source: semanticClass("source") },
    };
    const before = structuredClone(hierarchy);
    expect(Object.keys(build("project", hierarchy, models).getAggregatedEntities())).toEqual(["selected"]);
    expect(Object.keys(build("project", hierarchy, models, undefined, { forcePassThrough: true }).getAggregatedEntities()))
      .toEqual(["selected", "local", "source"]);
    expect(hierarchy).toEqual(before);
  });

  it("includes external dependencies of vocabulary-only specifications only with pass-through", () => {
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", ["local"], null, ["nested", "external"]),
      nested: specification("nested", ["nested-local"], null, ["deep"]),
      local: vocabulary("local"), "nested-local": vocabulary("nested-local"), external: vocabulary("external"), deep: vocabulary("deep"),
    };
    const models = Object.fromEntries(["local", "nested-local", "external", "deep"].map(id => [id, { [id]: semanticClass(id) }]));
    expect(Object.keys(build("project", hierarchy, models).getAggregatedEntities())).toEqual(["local"]);
    expect(Object.keys(build("project", hierarchy, models, undefined, { forcePassThrough: true }).getAggregatedEntities()))
      .toEqual(["local", "nested-local", "deep", "external"]);
  });

  it("uses the profile on an ID collision and exposes the latest source when the profile entity is deleted", () => {
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", ["vocab"], "profile"),
      profile: profile("profile", ["vocab"]), vocab: vocabulary("vocab"),
    };
    const local = classProfile("shared", "base");
    const source = { ...semanticClass("shared"), name: { en: "Source", cs: "Zdroj" } };
    const models = {
      profile: semanticModel("profile", [local]),
      vocab: semanticModel("vocab", [source, semanticClass("base")]),
    };
    const listeners: ((changes: Record<string, EntityChange[]>) => void)[] = [];
    const view = build("project", hierarchy, models, listener => {
      listeners.push(listener);
      return () => {};
    }, { forcePassThrough: true });
    const live = view.getAggregatedEntities();
    const notify = vi.fn();
    view.subscribeToChanges(notify);
    expect(live.shared).toMatchObject({ name: { en: "base" }, profiling: ["base"] });

    const changed = { ...source, name: { en: "Updated" } };
    listeners.forEach(listener => listener({ vocab: [{ previous: source, next: changed }] }));
    expect(live.shared).toMatchObject({ profiling: ["base"] });
    listeners.forEach(listener => listener({ profile: [{ previous: local, next: null }] }));
    expect(live.shared).toMatchObject({ name: changed.name });
    expect(view.getLocalEntity("shared")).toBe(live.shared);
    expect(notify).toHaveBeenLastCalledWith({ shared: live.shared }, []);

    listeners.forEach(listener => listener({ vocab: [{ previous: changed, next: null }] }));
    expect(live.shared).toBeUndefined();
    expect(notify).toHaveBeenLastCalledWith({}, ["shared"]);
  });

  it("resolves profiles through nested specifications and propagates source updates", () => {
    const source = semanticClass("source");
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", [], "outer", ["nested"]),
      nested: specification("nested", ["local"], "inner", ["external"]),
      outer: profile("outer", ["nested"]), inner: profile("inner", ["local", "external"], "nested"),
      local: vocabulary("local"), external: vocabulary("external"),
    };
    const models = {
      outer: semanticModel("outer", [classProfile("selected-profile", "inner-class"), classProfile("selected-source", "source"), classProfile("selected-local", "local")]),
      inner: semanticModel("inner", [classProfile("inner-class", "source")]),
      local: { local: semanticClass("local") }, external: { source },
    };
    const listeners: ((changes: Record<string, EntityChange[]>) => void)[] = [];
    const aggregator = build("project", hierarchy, models, listener => {
      listeners.push(listener);
      return () => {};
    });
    const notify = vi.fn();
    aggregator.subscribeToChanges(notify);
    expect(Object.keys(aggregator.getAggregatedEntities()).sort()).toEqual(["selected-local", "selected-profile", "selected-source"]);
    expect(aggregator.getLocalEntity("selected-profile")).toMatchObject({ name: { en: "source" } });
    expect(aggregator.getLocalEntity("selected-local")).toMatchObject({ name: { en: "local" } });
    expect(listeners).toHaveLength(4);
    expect(Object.keys(build("nested", hierarchy, models).getAggregatedEntities())).toEqual(["inner-class"]);
    const changed = { ...source, name: { en: "Updated" } };
    for (const listener of listeners) {
      listener({ external: [{ previous: source, next: changed }] });
    }
    expect(aggregator.getLocalEntity("selected-profile")).toMatchObject({ name: { en: "Updated" } });
    expect(aggregator.getLocalEntity("selected-source")).toMatchObject({ name: { en: "Updated" } });
    expect(notify).toHaveBeenCalledWith(expect.objectContaining({
      "selected-profile": expect.objectContaining({ name: { en: "Updated" } }),
    }), []);
  });

  it("keeps permission to modify separate from permission to add", async () => {
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", [], "profile", ["source"]),
      profile: profile("profile", ["source"]), source: vocabulary("source"),
    };
    const models = { profile: semanticModel("profile"), source: { source: semanticClass("source") } };
    const executeOperation = vi.fn();
    const aggregator = buildForEditing("project", hierarchy, models, undefined, executeOperation, { canAddEntities: false, canModify: true });
    const operation = { id: "operation", type: "test-operation" };

    aggregator.execOperation(operation);
    expect(executeOperation).toHaveBeenCalledWith("profile", operation);
    expect(await aggregator.search("source")).toEqual([]);

    const readOnly = buildForEditing("project", hierarchy, models, undefined, executeOperation, { canAddEntities: true, canModify: false });
    expect(() => readOnly.execOperation(operation)).toThrow("Modifying entities is not allowed");
    expect(await readOnly.search("source")).toEqual([]);
    expect(executeOperation).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])("stops selection at the dependency profile (allow duplicates: %s)", async canAddDuplicateProfiles => {
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", [], "outer", ["nested"]),
      nested: specification("nested", ["source"], "inner"),
      outer: profile("outer", ["nested"]), inner: profile("inner", ["source"], "nested"), source: vocabulary("source"),
    };
    const models = {
      outer: semanticModel("outer"), inner: semanticModel("inner", [classProfile("inner-class", "source")]),
      source: { source: semanticClass("source") },
    };
    const executeOperation = vi.fn();
    const aggregator = buildForEditing("project", hierarchy, models, undefined, executeOperation, { canAddDuplicateProfiles });
    const results = await aggregator.search("");
    expect(results).toHaveLength(1);
    expect(results[0]!.action).toMatchObject({
      type: "create-profile", targetModelId: "outer",
      source: { id: "inner-class", type: expect.arrayContaining([SEMANTIC_MODEL_CLASS_PROFILE]), action: { type: "reuse" } },
    });
    aggregator.selectSearchResult(results[0]!);
    expect(executeOperation).toHaveBeenCalledTimes(1);
    expect(executeOperation).toHaveBeenCalledWith("outer", expect.objectContaining({
      entity: expect.objectContaining({ profiling: ["inner-class"] }),
    }));

    const nested = buildForEditing("nested", hierarchy, models, undefined, executeOperation);
    const operation = { id: "operation", type: "test-operation" };
    nested.execOperation(operation);
    expect(executeOperation).toHaveBeenLastCalledWith("inner", operation);
  });

  it("offers only reuse when the only exposed source is already profiled", async () => {
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", [], "outer", ["nested"]),
      nested: specification("nested", ["source"], "inner"),
      outer: profile("outer", ["nested"]), inner: profile("inner", ["source"], "nested"), source: vocabulary("source"),
    };
    const models = {
      outer: semanticModel("outer", [classProfile("local", "inner-class")]),
      inner: semanticModel("inner", [classProfile("inner-class", "source")]),
      source: { source: semanticClass("source") },
    };
    const executeOperation = vi.fn();
    const aggregator = buildForEditing("project", hierarchy, models, undefined, executeOperation, { canAddDuplicateProfiles: false });
    const results = await aggregator.search("");
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ id: "local", action: { type: "reuse" } });
    expect(aggregator.selectSearchResult(results[0]!).id).toBe("local");
    expect(executeOperation).not.toHaveBeenCalled();
  });

  it("searches only loaded classes in a cache owned by a subpackage", async () => {
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", [], "profile", ["nested"]), profile: profile("profile", ["nested"]),
      nested: specification("nested", ["cache"]), cache: { ...vocabulary("cache"), specificationId: "nested" },
    };
    const cache = { id: "cache", type: [LOCAL_SEMANTIC_MODEL], source: {
      type: "subgraph", provider: "sgov", endpoint: "https://example.com/sparql",
    } satisfies CachedSubgraph };
    const executeOperation = vi.fn();
    const editor = buildForEditing("project", hierarchy, {
      profile: semanticModel("profile"), cache: { cache, loaded: semanticClass("loaded") },
    }, undefined, executeOperation);
    const results = await editor.search("");
    expect(results).toHaveLength(1);
    expect(results[0]!.action).toMatchObject({ type: "create-profile", source: { id: "loaded", action: { type: "reuse" } } });
    editor.selectSearchResult(results[0]!);
    expect(executeOperation.mock.calls.map(([id]) => id)).toEqual(["profile"]);
  });

  it("forwards external cache writes when adding a root profile", async () => {
    const source = semanticClass("source");
    const adapter = cimAdapter.getProvidedSourceSemanticModel({
      type: "subgraph",
      provider: "sgov",
      endpoint: "https://slovník.gov.cz/sparql",
    } satisfies CachedSubgraph);
    vi.spyOn(adapter, "search").mockResolvedValue([source]);
    vi.spyOn(cimAdapter, "getProvidedSourceSemanticModel").mockReturnValue(adapter);
    try {
      const hierarchy: EntityRecord<ModelHierarchyEntity> = {
        project: specification("project", [], "profile", ["cache"]),
        profile: profile("profile", ["cache"]), cache: vocabulary("cache"),
      };
      const models = {
        profile: semanticModel("profile"),
        cache: { cache: { id: "cache", type: [LOCAL_SEMANTIC_MODEL], source: {
          type: "subgraph",
          provider: "sgov",
          endpoint: "https://slovník.gov.cz/sparql",
        } satisfies CachedSubgraph } },
      };
      const listeners: ((changes: Record<string, EntityChange[]>) => void)[] = [];
      const executeOperation = vi.fn((modelId, operation) => {
        if (modelId === "cache") {
          for (const listener of listeners) {
            listener({ cache: [{ previous: null, next: operation.entity }] });
          }
        }
      });
      const aggregator = buildForEditing("project", hierarchy, models, listener => {
        listeners.push(listener);
        return () => {};
      }, executeOperation);
      const results = await aggregator.search("source");
      expect(results).toHaveLength(1);
      expect(results[0]!.action).toMatchObject({
        type: "create-profile", source: { action: { type: "load-external-entity" } },
      });
      aggregator.selectSearchResult(results[0]!);
      expect(executeOperation.mock.calls.map(([modelId]) => modelId)).toEqual(["cache", "profile"]);
      expect(executeOperation.mock.calls[0]![1].entity).toEqual(source);
      expect(() => JSON.stringify(executeOperation.mock.calls)).not.toThrow();
      expect(executeOperation).toHaveBeenLastCalledWith("profile", expect.objectContaining({
        entity: expect.objectContaining({ profiling: ["source"] }),
      }));
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("requires a specification ID and validates the exposed model types", () => {
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", [], "profile"),
      profile: profile("profile", ["source"]), source: vocabulary("source"),
    };
    expect(() => build("missing", hierarchy, {})).toThrow("Specification 'missing' not found");
    expect(() => build("source", hierarchy, {})).toThrow("Specification 'source' not found");
    expect(() => build("project", { ...hierarchy, project: specification("project", ["profile"]) }, {}))
      .toThrow("Model 'profile' is not a vocabulary");
    expect(() => build("project", { ...hierarchy, project: specification("project", [], "source") }, {}))
      .toThrow("Model 'source' is not an application profile");
  });

  it("reports unresolved hierarchy references, missing data and specification cycles", () => {
    expect(() => build("project", { project: specification("project", [], "profile"), profile: profile("profile", ["missing"]) }, { profile: semanticModel("profile") }))
      .toThrow("Model 'missing' not found in the hierarchy.");
    expect(() => build("project", { project: specification("project", ["source"]), source: vocabulary("source") }, {}))
      .toThrow("Model 'source' has no loaded entities.");
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", [], "profile", ["nested"]), profile: profile("profile", ["nested"]),
      nested: specification("nested", [], null, ["project"]),
    };
    expect(() => build("project", hierarchy, { profile: semanticModel("profile") })).toThrow("Cyclic model hierarchy at 'project'.");
  });

  it("merges shared specification dependencies with one subscription per model", () => {
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", [], "outer", ["left", "right"]), outer: profile("outer", ["left", "right"]),
      left: specification("left", [], "first", ["shared"]), first: profile("first", ["shared"], "left"),
      right: specification("right", [], "second", ["shared"]), second: profile("second", ["shared"], "right"),
      shared: specification("shared", ["source"]), source: vocabulary("source"),
    };
    const subscribe = vi.fn(() => () => {});
    const aggregator = build("project", hierarchy, {
      outer: semanticModel("outer"), first: semanticModel("first"), second: semanticModel("second"), source: { source: semanticClass("source") },
    }, subscribe, { forcePassThrough: true });
    expect(Object.keys(aggregator.getAggregatedEntities())).toEqual(["source"]);
    expect(subscribe).toHaveBeenCalledTimes(4);
  });

  it("supports empty specifications and profiles without sources", () => {
    expect(build("project", { project: specification("project", []) }, {}).getAggregatedEntities()).toEqual({});
    expect(build("project", {
      project: specification("project", [], "profile"), profile: profile("profile", []),
    }, { profile: semanticModel("profile") }).getAggregatedEntities()).toEqual({});
  });

  it.each([false, true])("offers entities through a reused project's vocabulary only when it is also attached directly: %s", async direct => {
    const hierarchy: EntityRecord<ModelHierarchyEntity> = {
      project: specification("project", direct ? ["shared"] : [], null, ["child"]),
      child: { ...specification("child", [], null, ["reused"]), reusedProjects: ["reused"] },
      reused: specification("reused", ["shared", "private"]),
      shared: vocabulary("shared"), private: vocabulary("private"),
    };
    const models = { shared: { a: semanticClass("a") }, private: { b: semanticClass("b") } };
    const editor = buildForEditing("project", hierarchy, models, undefined, vi.fn(), { forcePassThrough: true });
    expect(Object.keys(editor.getAggregatedEntities()).sort()).toEqual(["a", "b"]);
    for (const result of [
      await editor.search(""),
      await editor.getHierarchy("a"),
      await editor.getHierarchyForLookup("a"),
      await editor.getSurroundings("a"),
    ]) {
      expect(result?.map(entity => entity.id)).toEqual(direct ? ["a"] : []);
    }

    const reused = buildForEditing("reused", hierarchy, models, undefined, vi.fn());
    expect((await reused.search("")).map(entity => entity.id)).toEqual(["a", "b"]);
  });
});


describe("editor application profile permissions", () => {
  it("offers a directly imported RDFS snapshot and resolves manual profiles of a hidden reused project", async () => {
    const project: PackageEntity = { id: "project", type: [PROJECT_MODEL_MODEL_ENTITY], modelType: LOCAL_PACKAGE,
      projectId: "project", subModels: ["profile", "snapshot", "reused"], reusedProjects: ["reused"], label: {}, description: {} };
    const reused: PackageEntity = { ...project, id: "reused", projectId: "reused", subModels: ["other"], reusedProjects: [] };
    const snapshot = { id: "snapshot", type: [LOCAL_SEMANTIC_MODEL], source: { type: "snapshot", provider: "rdfs", urls: [] } };
    const models: Record<string, EntityRecord> = {
      _project_model: {
        project, reused,
        ...Object.fromEntries(["profile", "snapshot", "other"].map(id => [id, {
          id, type: [PROJECT_MODEL_MODEL_ENTITY], modelType: LOCAL_SEMANTIC_MODEL,
          projectId: id === "other" ? "reused" : "project", label: {}, description: {},
        }])),
      },
      project: {}, reused: {},
      profile: semanticModel("profile", [classProfile("local", "snapshot-class")]),
      snapshot: { ...semanticModel("snapshot", [semanticClass("snapshot-class")]), snapshot },
      other: semanticModel("other", [semanticClass("other-class")]),
    };
    const listeners: ((changes: Record<string, EntityChange[]>) => void)[] = [];
    const dispatch = vi.fn((operations: OperationInModel[]) => {
      for (const { modelId, operation } of operations) {
        const { changes } = applyOperationsToSemanticModel(models[modelId]!, [operation]);
        listeners.forEach(listener => listener({ [modelId]: changes }));
      }
    });
    const { store, semanticModelAggregator } = getDataSpecificationWithModels("project", models, listener => {
      listeners.push(listener);
      return () => {};
    }, dispatch, vi.fn());
    const results = await semanticModelAggregator.search("");
    expect(results.map(result => result.id)).toEqual(["local", "snapshot-class"]);
    const { action } = results.find(result => result.id === "snapshot-class")!;
    if (action.type !== "create-profile") throw new Error("Expected a profile creation choice.");
    expect(() => action.source.action.aggregator.execOperation(createUpdateEntityOperation("snapshot-class", {}))).toThrow("read only");
    for (const id of ["snapshot", "other"]) {
      expect(() => store.applyOperation(id, createUpdateEntityOperation(`${id}-class`, {}))).toThrow("read only");
    }
    expect(dispatch).not.toHaveBeenCalled();

    const operations = createDefaultSemanticModelProfileOperationFactory();
    semanticModelAggregator.execOperation(operations.createClassProfile(classProfile("manual", "other-class")));
    expect(store.readResource("manual")).toMatchObject({ name: { en: "other-class" } });
    const previous = models.other!["other-class"]!;
    const next = { ...previous, name: { en: "Renamed" } };
    listeners.forEach(listener => listener({ other: [{ previous, next }] }));
    const matches = await semanticModelAggregator.search("Renamed");
    expect(matches.map(result => result.id)).toEqual(["manual"]);
    expect(semanticModelAggregator.selectSearchResult(matches[0]!)).toMatchObject({ id: "manual", name: next.name });
    expect((await semanticModelAggregator.getHierarchyForLookup("manual"))?.map(entity => entity.id)).toEqual(["manual"]);

    semanticModelAggregator.execOperation(operations.createRelationshipProfile({
      id: "connection", ends: [{ concept: "manual" }, { concept: "local", iri: "connection" }],
    }));
    expect((await semanticModelAggregator.getSurroundings("manual")).map(entity => entity.id).sort()).toEqual(["connection", "local", "manual"]);
  });

  it.each([
    { canModify: false, canAddEntities: false, canAddDuplicateProfiles: false, expectedSources: [] },
    { canModify: true, canAddEntities: false, canAddDuplicateProfiles: false, expectedSources: [] },
    { canModify: true, canAddEntities: true, canAddDuplicateProfiles: false, expectedSources: ["unused"] },
    { canModify: true, canAddEntities: true, canAddDuplicateProfiles: true, expectedSources: ["source", "unused"] },
  ].flatMap(options => [false, true].map(forcePassThrough => ({ ...options, forcePassThrough }))))("passes permissions through the specification adapter: %j", async ({ expectedSources, ...options }) => {
    const project: PackageEntity = { id: "project", type: [PROJECT_MODEL_MODEL_ENTITY], modelType: LOCAL_PACKAGE,
      projectId: "project", subModels: ["profile", "vocabulary", "structure"], reusedProjects: [], label: {}, description: {} };
    const models: Record<string, EntityRecord> = {
      _project_model: {
        project,
        ...Object.fromEntries([["profile", LOCAL_SEMANTIC_MODEL], ["vocabulary", LOCAL_SEMANTIC_MODEL], ["structure", V1.PSM]]
          .map(([id, modelType]) => [id!, { id: id!, type: [PROJECT_MODEL_MODEL_ENTITY], modelType, projectId: "project", label: {}, description: {} }])),
      },
      project: { project: { id: "project", type: [] } },
      profile: semanticModel("profile", [classProfile("local", "source")]),
      vocabulary: semanticModel("vocabulary", [semanticClass("source"), semanticClass("unused")]),
      structure: { structure: { id: "structure", type: [] } },
    };
    const dispatch = vi.fn();
    const listeners: ((changes: Record<string, EntityChange[]>) => void)[] = [];
    const { store, semanticModelAggregator, projectSemanticModels, dataSpecifications } = getDataSpecificationWithModels("project", models, listener => {
      listeners.push(listener);
      return () => {};
    }, dispatch, vi.fn(), options);
    expect(Object.keys(projectSemanticModels)).toEqual(["project"]);
    expect(projectSemanticModels.project).toBe(semanticModelAggregator.getAggregatedEntities());
    expect(dataSpecifications.project!.semanticModel).toBe(projectSemanticModels.project);
    expect(store.getSchemaForResource("local")).toBe("profile");
    expect(semanticModelAggregator.canModifyEntity("local")).toBe(options.canModify);
    expect(semanticModelAggregator.canModifyEntity("source")).toBe(false);
    const results = await semanticModelAggregator.search("");
    expect(results.filter(entity => entity.action.type === "create-profile").map(entity => entity.id)).toEqual(expectedSources);
    const modify = () => store.applyOperation("profile", createUpdateEntityOperation("local", { name: { en: "Changed" } }));
    if (options.canModify) {
      expect(modify).not.toThrow();
    } else {
      expect(modify).toThrow("Modifying entities is not allowed");
    }
    const structuralOperation = createUpdateEntityOperation("structure", { dataPsmHumanLabel: { en: "Structure label" } });
    store.applyOperation("structure", structuralOperation);
    expect(dispatch).toHaveBeenLastCalledWith([{ modelId: "structure", operation: structuralOperation }]);

    const added = classProfile("added", "unused");
    listeners.forEach(listener => listener({ profile: [{ previous: null, next: added }] }));
    expect(store.getSchemaForResource("added")).toBe("profile");
    expect(store.readResource("added")).toMatchObject({ name: { en: "unused" } });
    if (options.canModify && options.canAddEntities && !options.canAddDuplicateProfiles) {
      expect(() => store.applyOperation("profile", createSetEntityOperation(classProfile("duplicate", "unused")))).toThrow("already exists");
    }
    listeners.forEach(listener => listener({ profile: [{ previous: added, next: null }] }));
    expect(store.readResource("added")).toBeNull();
  });
});
