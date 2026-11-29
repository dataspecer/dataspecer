import { LOCAL_SEMANTIC_MODEL } from "@dataspecer/core-v2/model/known-models";
import {
  SEMANTIC_MODEL_CLASS,
  SEMANTIC_MODEL_RELATIONSHIP,
  isSemanticModelRelationship,
  type SemanticModelClass,
  type SemanticModelRelationship,
} from "@dataspecer/core-v2/semantic-model/concepts";
import {
  CONTROLLED_VOCABULARY_ASSIGNMENT,
  SEMANTIC_MODEL_CLASS_PROFILE,
  SEMANTIC_MODEL_RELATIONSHIP_PROFILE,
  type ControlledVocabularyAssignment,
  type SemanticModelClassProfile,
  type SemanticModelRelationshipProfile,
} from "@dataspecer/core-v2/semantic-model/profile/concepts";
import { createDefaultSemanticModelProfileOperationExecutor, createDefaultSemanticModelProfileOperationFactory } from "@dataspecer/core-v2/semantic-model/profile/operations";
import type { Entity, EntityChange, EntityRecord } from "@dataspecer/core/entity-model";
import { createSetEntityOperation, createUpdateEntityOperation } from "@dataspecer/core/operation";
import { describe, expect, it, vi } from "vitest";
import { ApplicationProfileAggregator } from "./application-profile-aggregator.ts";
import { groupClassHierarchy } from "./group-class-hierarchy.ts";
import type { ExternalSemanticEntity } from "./interfaces.ts";
import { MergeAggregator } from "./merge-aggregator.ts";
import type { EntityModel } from "./utils/entity-model.ts";
import { VocabularyAggregator } from "./vocabulary-aggregator.ts";

/**
 * Creates an entity model out of the given entities, next to the entity
 * describing the model itself, which every model needs to have.
 */
function createModel(id: string, entities: Entity[]): EntityModel {
  return {
    getEntities: () => Object.fromEntries([{ id, type: [LOCAL_SEMANTIC_MODEL], baseIri: "http://example.com/" }, ...entities].map((entity) => [entity.id, entity])),
    subscribeToChanges: () => {},
    executeOperation: () => {},
  };
}

/**
 * Class profile for tests. Everything is empty unless overridden.
 */
export function classProfileFixture(overrides: Partial<SemanticModelClassProfile> = {}): SemanticModelClassProfile {
  return {
    id: "1",
    type: [SEMANTIC_MODEL_CLASS_PROFILE],
    iri: ":1",
    name: null,
    nameFromProfiled: null,
    description: null,
    descriptionFromProfiled: null,
    profiling: [],
    usageNote: null,
    usageNoteFromProfiled: null,
    externalDocumentationUrl: null,
    tags: [],
    controlledVocabularies: [],
    ...overrides,
  };
}

/**
 * Controlled vocabulary assignment for tests.
 */
export function assignmentFixture(overrides: Partial<ControlledVocabularyAssignment> = {}): ControlledVocabularyAssignment {
  return {
    id: "cv-1",
    type: [CONTROLLED_VOCABULARY_ASSIGNMENT],
    classProfile: "ancestor",
    vocabulary: "voc-1",
    qualifier: "must",
    iri: null,
    replaces: null,
    ...overrides,
  };
}

/**
 * The aggregator is stateful. It observes a profile model on top of a source
 * of vocabulary entities, see {@link ApplicationProfileAggregator}.
 * So a test has to put the entities into a model and read the result from the aggregator.
 * This helper only does that setup, all the aggregation is done by
 * {@link ApplicationProfileAggregator}. The vocabulary is empty, as the tests
 * work with profiles only.
 *
 * @returns Aggregated entities by their identifier.
 */
function getAggregatedEntities(entities: Entity[]) {
  const vocabulary = new VocabularyAggregator(createModel("vocabulary-model", []));
  const aggregator = new ApplicationProfileAggregator(createModel("profile-model", entities), vocabulary);
  return aggregator.getAggregatedEntities();
}

function controlledVocabulariesOf(entities: ReturnType<typeof getAggregatedEntities>, id: string): string[] {
  const aggregated = entities[id] as unknown as { controlledVocabularies?: string[] };
  return aggregated.controlledVocabularies ?? [];
}

describe("ApplicationProfileAggregator", () => {
  it("keeps the selected profile's sources when merging colliding entities", () => {
    const weak = sourceClass("weak");
    const strong = { ...sourceClass("strong"), name: { en: "Strong", cs: "Silný" } };
    const vocabulary = new VocabularyAggregator(createModel("vocabulary", [weak, strong]));
    const first = new ApplicationProfileAggregator(createModel("first", [classProfileFixture({ id: "shared", profiling: [weak.id], nameFromProfiled: weak.id })]), vocabulary);
    const second = new ApplicationProfileAggregator(
      createModel("second", [classProfileFixture({ id: "shared", profiling: [strong.id], nameFromProfiled: strong.id })]),
      vocabulary,
    );
    const merged = new MergeAggregator([first, second]);

    expect(merged.getLocalEntity("shared")).toBe(second.getLocalEntity("shared"));
    expect(merged.getLocalEntity("shared")).toMatchObject({
      sources: [{ id: "strong" }],
      name: strong.name,
    });
  });

  describe("controlled vocabulary assignments of class profiles", () => {
    it("Inherits the assignment of a profiled class profile.", () => {
      const entities = getAggregatedEntities([
        classProfileFixture({ id: "parent", controlledVocabularies: ["parent-assignment"] }),
        classProfileFixture({ id: "child", profiling: ["parent"] }),
        assignmentFixture({ id: "parent-assignment", classProfile: "parent" }),
      ]);
      expect(controlledVocabulariesOf(entities, "child")).toStrictEqual(["parent-assignment"]);
    });

    it("Removes the inherited assignment that an own assignment replaces.", () => {
      const entities = getAggregatedEntities([
        classProfileFixture({ id: "parent", controlledVocabularies: ["parent-assignment"] }),
        classProfileFixture({
          id: "child",
          profiling: ["parent"],
          controlledVocabularies: ["child-assignment"],
        }),
        assignmentFixture({ id: "parent-assignment", classProfile: "parent", qualifier: "may" }),
        assignmentFixture({
          id: "child-assignment",
          classProfile: "child",
          qualifier: "must",
          replaces: { kind: "local", target: "parent-assignment" },
        }),
      ]);
      expect(controlledVocabulariesOf(entities, "child")).toStrictEqual(["child-assignment"]);
    });

    it("Keeps both assignments for the same vocabulary when the own one does not replace.", () => {
      const entities = getAggregatedEntities([
        classProfileFixture({ id: "parent", controlledVocabularies: ["parent-assignment"] }),
        classProfileFixture({
          id: "child",
          profiling: ["parent"],
          controlledVocabularies: ["child-assignment"],
        }),
        assignmentFixture({ id: "parent-assignment", classProfile: "parent", qualifier: "may" }),
        assignmentFixture({ id: "child-assignment", classProfile: "child", qualifier: "must" }),
      ]);
      expect(controlledVocabulariesOf(entities, "child")).toStrictEqual(["parent-assignment", "child-assignment"]);
    });
  });

  describe("controlled vocabulary assignments as aggregated entities", () => {
    it("Provides the assignment next to the class profile that owns it.", () => {
      const entities = getAggregatedEntities([
        classProfileFixture({ id: "profile", controlledVocabularies: ["assignment"] }),
        assignmentFixture({ id: "assignment", classProfile: "profile", qualifier: "must" }),
      ]);
      expect(entities["assignment"]).toMatchObject({
        id: "assignment",
        classProfile: "profile",
        qualifier: "must",
      });
    });

    it("Provides the inherited assignment under its own identifier.", () => {
      const entities = getAggregatedEntities([
        classProfileFixture({ id: "parent", controlledVocabularies: ["parent-assignment"] }),
        classProfileFixture({ id: "child", profiling: ["parent"] }),
        assignmentFixture({ id: "parent-assignment", classProfile: "parent" }),
      ]);
      for (const id of controlledVocabulariesOf(entities, "child")) {
        expect(entities[id]).toBeDefined();
      }
    });

    it("Notifies about the assignment and its class profile when the assignment changes.", () => {
      let notifyModel: (changes: EntityChange[]) => void = () => {};
      const model = createModel("profile-model", [
        classProfileFixture({ id: "profile", controlledVocabularies: ["assignment"] }),
        assignmentFixture({ id: "assignment", classProfile: "profile", qualifier: "may" }),
      ]);
      model.subscribeToChanges = (callback) => {
        notifyModel = callback;
      };
      const aggregator = new ApplicationProfileAggregator(model, new VocabularyAggregator(createModel("vocabulary-model", [])));
      const updatedIds: string[] = [];
      aggregator.subscribeToChanges((updated) => updatedIds.push(...Object.keys(updated)));

      const previous = assignmentFixture({ id: "assignment", classProfile: "profile", qualifier: "may" });
      const next = assignmentFixture({ id: "assignment", classProfile: "profile", qualifier: "must" });
      notifyModel([{ previous, next }]);

      expect(updatedIds).toContain("assignment");
      expect(updatedIds).toContain("profile");
      expect(aggregator.getAggregatedEntities()["assignment"]).toMatchObject({ qualifier: "must" });
    });

    it("Removes the assignment from the result when it is deleted.", () => {
      let notifyModel: (changes: EntityChange[]) => void = () => {};
      const assignment = assignmentFixture({ id: "assignment", classProfile: "profile" });
      const model = createModel("profile-model", [classProfileFixture({ id: "profile", controlledVocabularies: ["assignment"] }), assignment]);
      model.subscribeToChanges = (callback) => {
        notifyModel = callback;
      };
      const aggregator = new ApplicationProfileAggregator(model, new VocabularyAggregator(createModel("vocabulary-model", [])));

      notifyModel([{ previous: assignment, next: null }]);

      expect(aggregator.getAggregatedEntities()["assignment"]).toBeUndefined();
    });
  });
});

const profileOperations = createDefaultSemanticModelProfileOperationFactory();

function sourceClass(id: string): SemanticModelClass {
  return { id, type: [SEMANTIC_MODEL_CLASS], iri: `http://example.com/${id}`, name: { en: id }, description: {} };
}

function relationshipProfile(id: string, source: string): SemanticModelRelationshipProfile {
  const end = {
    iri: null,
    name: null,
    nameFromProfiled: null,
    description: null,
    descriptionFromProfiled: null,
    usageNote: null,
    usageNoteFromProfiled: null,
    cardinality: null,
    externalDocumentationUrl: null,
    tags: [],
  };
  return {
    id,
    type: [SEMANTIC_MODEL_RELATIONSHIP_PROFILE],
    ends: [
      { ...end, concept: "local", profiling: [] },
      { ...end, concept: "target-profile", profiling: [source] },
    ],
  };
}

function editableProfile(entities: Entity[] = [], sources: Entity[] = [sourceClass("source"), sourceClass("target")]) {
  const records: EntityRecord = { ...createModel("profile-model", entities).getEntities() };
  const listeners: ((changes: EntityChange[]) => void)[] = [];
  const executor = createDefaultSemanticModelProfileOperationExecutor(
    { entity: (id) => records[id] ?? null },
    {
      change: (updated, removed) => {
        const changes: EntityChange[] = [
          ...Object.values(updated).map((next) => ({ previous: records[next.id] ?? null, next })),
          ...removed.map((id) => ({ previous: records[id]!, next: null })),
        ];
        Object.assign(records, updated);
        removed.forEach((id) => delete records[id]);
        listeners.forEach((listener) => listener(changes));
      },
    },
  );
  const executeOperation = vi.fn((operation) => executor.executeOperation(operation));
  const model: EntityModel = {
    getEntities: () => records,
    subscribeToChanges: (listener) => {
      listeners.push(listener);
    },
    executeOperation,
  };
  const aggregator = new ApplicationProfileAggregator(model, new VocabularyAggregator(createModel("source-model", sources)), true).setCanModify().setCanAddEntities();
  return { aggregator, executeOperation };
}

describe("application profile editing permissions", () => {
  it.each([
    { mode: "read-only", modify: false, add: false, duplicates: false, sourceResults: [] },
    { mode: "modify-only", modify: true, add: false, duplicates: false, sourceResults: [] },
    { mode: "create-missing", modify: true, add: true, duplicates: false, sourceResults: ["target"] },
    { mode: "create-profiles", modify: true, add: true, duplicates: true, sourceResults: ["source", "target"] },
  ])("enforces $mode for search, modifications and creation", async ({ modify, add, duplicates, sourceResults }) => {
    const { aggregator, executeOperation } = editableProfile([classProfileFixture({ id: "local", profiling: ["source"], nameFromProfiled: "source" })]);
    aggregator.setCanModify(modify).setCanAddEntities(add).setCanAddDuplicateProfiles(duplicates);
    const results = await aggregator.search("");
    expect(results.filter((result) => result.action.type === "create-profile").map((result) => result.id)).toEqual(sourceResults);
    expect(results.filter((result) => result.id === "local")).toHaveLength(1);
    expect(aggregator.selectSearchResult(results.find((result) => result.id === "local")!).id).toBe("local");
    expect(aggregator.canModifyEntity("local")).toBe(modify);
    const modification = () => aggregator.execOperation(profileOperations.modifyClassProfile("local", { name: { en: "Updated" }, nameFromProfiled: null }));
    if (modify) {
      expect(modification).not.toThrow();
      expect(aggregator.getLocalEntity("local")).toMatchObject({ name: { en: "Updated" } });
    } else {
      expect(modification).toThrow("Modifying entities is not allowed");
    }
    const create = () => aggregator.execOperation(profileOperations.createClassProfile({ id: "new", profiling: ["target"] }));
    if (add) {
      expect(create).not.toThrow();
    } else {
      expect(create).toThrow();
    }
    expect(executeOperation).toHaveBeenCalledTimes(Number(modify) + Number(add));
  });

  it("checks stale search results against newly created profiles", async () => {
    const { aggregator, executeOperation } = editableProfile();
    aggregator.setCanAddDuplicateProfiles(false);
    const result = (await aggregator.search("source"))[0]!;
    aggregator.selectSearchResult(result);
    expect(() => aggregator.selectSearchResult(result)).toThrow("already exists");
    expect(executeOperation).toHaveBeenCalledTimes(1);
    expect((await aggregator.search("source")).every((result) => result.action.type === "reuse")).toBe(true);
  });

  it("allows duplicate class and relationship profiles in the permissive mode", () => {
    const { aggregator, executeOperation } = editableProfile([
      classProfileFixture({ id: "local", profiling: ["source"], nameFromProfiled: "source" }),
      relationshipProfile("relation-profile", "relation"),
    ]);
    aggregator.execOperation(profileOperations.createClassProfile({ id: "duplicate", profiling: ["source"] }));
    aggregator.execOperation(profileOperations.createRelationshipProfile(relationshipProfile("duplicate-relation", "relation")));
    expect(executeOperation).toHaveBeenCalledTimes(2);
  });

  it("rejects duplicate relationships and generic profile writes before dispatch", () => {
    const { aggregator, executeOperation } = editableProfile([
      classProfileFixture({ id: "local", profiling: ["source"], nameFromProfiled: "source" }),
      relationshipProfile("relation-profile", "relation"),
    ]);
    aggregator.setCanAddDuplicateProfiles(false);
    expect(() => aggregator.execOperation(profileOperations.createRelationshipProfile(relationshipProfile("duplicate", "relation")))).toThrow("already exists");
    expect(() => aggregator.execOperation(createSetEntityOperation(classProfileFixture({ id: "duplicate", profiling: ["source"] })))).toThrow("already exists");
    aggregator.setCanAddEntities(false);
    expect(() => aggregator.execOperation(createSetEntityOperation(classProfileFixture({ id: "new", profiling: ["target"] })))).toThrow("Adding entities is not allowed");
    expect(executeOperation).not.toHaveBeenCalled();
  });

  it("forbids same-model class and relationship profiling, including generic updates", async () => {
    const { aggregator, executeOperation } = editableProfile([
      classProfileFixture({ id: "local", profiling: ["source"], nameFromProfiled: "source" }),
      relationshipProfile("relation-profile", "relation"),
    ]);
    expect((await aggregator.search("")).filter((result) => result.id === "local")).toHaveLength(1);
    expect(() => aggregator.execOperation(profileOperations.createClassProfile({ id: "child", profiling: ["local"] }))).toThrow("same application profile");
    expect(() => aggregator.execOperation(profileOperations.createRelationshipProfile(relationshipProfile("child-relation", "relation-profile")))).toThrow(
      "same application profile",
    );
    expect(() => aggregator.execOperation(createUpdateEntityOperation("local", { profiling: ["local"] }))).toThrow("same application profile");
    expect(executeOperation).not.toHaveBeenCalled();
  });

  it("compares immediate sources and includes every source of a merged profile", async () => {
    const { aggregator } = editableProfile(
      [classProfileFixture({ id: "local", profiling: ["source", "target"] })],
      [sourceClass("source"), sourceClass("target"), sourceClass("upstream-profile")],
    );
    aggregator.setCanAddDuplicateProfiles(false);
    expect((await aggregator.search("")).filter((result) => result.action.type === "create-profile").map((result) => result.id)).toEqual(["upstream-profile"]);
  });

  it("keeps existing duplicates editable when duplicate creation is disabled", () => {
    const { aggregator } = editableProfile([classProfileFixture({ id: "first", profiling: ["source"] }), classProfileFixture({ id: "second", profiling: ["source"] })]);
    aggregator.setCanAddDuplicateProfiles(false);
    expect(() => aggregator.validateOperation(createUpdateEntityOperation("first", { name: { en: "Updated" } }))).not.toThrow();
    expect(() => aggregator.validateOperation(createUpdateEntityOperation("first", { profiling: ["source", "first"] }))).toThrow("same application profile");
  });

  it("reuses an existing class profile when extending a hierarchy in create-missing mode", () => {
    const { aggregator, executeOperation } = editableProfile([
      classProfileFixture({ id: "local", profiling: ["source"] }),
      classProfileFixture({ id: "target-profile", profiling: ["target"] }),
    ]);
    aggregator.setCanAddDuplicateProfiles(false);
    const target: ExternalSemanticEntity<SemanticModelClass> = {
      ...sourceClass("target"),
      originatingModel: [],
    };
    expect(aggregator.externalEntityToLocalForHierarchyExtension("local", target, true, [target]).id).toBe("target-profile");
    expect(executeOperation).not.toHaveBeenCalled();
  });

  it("offers existing relationship profiles for reuse and hides their source relationships", async () => {
    const relation: SemanticModelRelationship = {
      id: "relation",
      type: [SEMANTIC_MODEL_RELATIONSHIP],
      iri: null,
      name: {},
      description: {},
      ends: [
        { concept: "source", iri: null, name: {}, description: {}, cardinality: [0, null] },
        { concept: "target", iri: "http://example.com/relation", name: {}, description: {}, cardinality: [0, null] },
      ],
    };
    const { aggregator, executeOperation } = editableProfile(
      [
        classProfileFixture({ id: "local", profiling: ["source"], nameFromProfiled: "source" }),
        classProfileFixture({ id: "target-profile", profiling: ["target"] }),
        relationshipProfile("relation-profile", "relation"),
      ],
      [sourceClass("source"), sourceClass("target"), relation],
    );
    aggregator.setCanAddDuplicateProfiles(false);
    expect((await aggregator.getSurroundings("source")).map((entity) => entity.id)).not.toContain("relation");
    const surroundings = await aggregator.getSurroundings("local");
    const existing = surroundings.find((entity) => entity.id === "relation-profile")!;
    expect(aggregator.externalEntityToLocalForSurroundings("local", existing as ExternalSemanticEntity<SemanticModelRelationship>, true, surroundings).id).toBe("relation-profile");
    const staleSource: ExternalSemanticEntity<SemanticModelRelationship> = {
      ...relation,
      originatingModel: [],
    };
    expect(() => aggregator.externalEntityToLocalForSurroundings("local", staleSource, true, [])).toThrow("already exists");
    expect(executeOperation).not.toHaveBeenCalled();
  });

  it("creates a missing relationship while reusing its existing target class profile", async () => {
    const relation: SemanticModelRelationship = {
      id: "relation",
      type: [SEMANTIC_MODEL_RELATIONSHIP],
      iri: null,
      name: {},
      description: {},
      ends: [
        { concept: "source", iri: null, name: {}, description: {}, cardinality: [0, null] },
        { concept: "target", iri: "http://example.com/relation", name: {}, description: {}, cardinality: [0, null] },
      ],
    };
    const { aggregator, executeOperation } = editableProfile(
      [classProfileFixture({ id: "local", profiling: ["source"] }), classProfileFixture({ id: "target-profile", profiling: ["target"] })],
      [sourceClass("source"), sourceClass("target"), relation],
    );
    aggregator.setCanAddDuplicateProfiles(false);
    const surroundings = await aggregator.getSurroundings("source");
    const hierarchy = await aggregator.getHierarchyForLookup("local");
    const source = surroundings.find((entity) => entity.id === "relation")!;
    const created = aggregator.externalEntityToLocalForSurroundings("local", source as ExternalSemanticEntity<SemanticModelRelationship>, true, [...surroundings, ...hierarchy!]);
    expect(created).toMatchObject({ ends: [{ concept: "local" }, { concept: "target-profile", profiling: ["relation"] }] });
    expect(executeOperation).toHaveBeenCalledTimes(1);
  });
});

describe("typed search actions", () => {
  it("describes profile creation independently of labels and exposes existing immediate-source profiles", async () => {
    const { aggregator } = editableProfile([classProfileFixture({ id: "local", profiling: ["source"], nameFromProfiled: "source" })]);
    const results = await aggregator.search("source");
    const reuse = results.find((result) => result.action.type === "reuse")!;
    const create = results.find((result) => result.action.type === "create-profile")!;
    expect(reuse.action).toEqual({ type: "reuse", aggregator });
    expect(create.action).toMatchObject({
      type: "create-profile",
      targetModelId: "profile-model",
      existingProfileIds: ["local"],
      source: { id: "source", action: { type: "reuse" } },
    });
    expect(results.every((result) => !("note" in result) && !("originatingModel" in result))).toBe(true);
  });

  it("routes creation and reuse through nested merges without changing the action", async () => {
    const { aggregator, executeOperation } = editableProfile();
    const merged = new MergeAggregator([new MergeAggregator([aggregator])]);
    const result = (await merged.search("source"))[0]!;
    expect(result.action.aggregator).toBe(aggregator);
    const created = merged.selectSearchResult(result);
    expect(created).toMatchObject({ profiling: ["source"] });
    expect(executeOperation).toHaveBeenCalledTimes(1);
    const reuse = (await merged.search("source")).find((result) => result.action.type === "reuse")!;
    expect(merged.selectSearchResult(reuse).id).toBe(created.id);
    expect(executeOperation).toHaveBeenCalledTimes(1);
  });

  it("rejects choices from unrelated aggregators before any writes", async () => {
    const own = editableProfile();
    const foreign = editableProfile();
    const result = (await foreign.aggregator.search("source"))[0]!;
    expect(() => own.aggregator.selectSearchResult(result)).toThrow("another aggregator");
    expect(() => new MergeAggregator([own.aggregator]).selectSearchResult(result)).toThrow("does not belong");
    expect(own.executeOperation).not.toHaveBeenCalled();
    expect(foreign.executeOperation).not.toHaveBeenCalled();
  });

  it("rechecks creation permissions when selecting an old result", async () => {
    const { aggregator, executeOperation } = editableProfile();
    const result = (await aggregator.search("source"))[0]!;
    aggregator.setCanAddEntities(false);
    expect(() => aggregator.selectSearchResult(result)).toThrow("Adding entities is not allowed");
    expect(executeOperation).not.toHaveBeenCalled();
  });

  it("rejects reuse when a selected profile was deleted after the search", async () => {
    const profile = classProfileFixture({ id: "local", profiling: ["source"], nameFromProfiled: "source" });
    const model = createModel("profile-model", [profile]);
    let notify: (changes: EntityChange[]) => void = () => {};
    model.subscribeToChanges = (callback) => {
      notify = callback;
    };
    const aggregator = new ApplicationProfileAggregator(model, new VocabularyAggregator(createModel("vocabulary", [sourceClass("source")])));
    const result = (await aggregator.search("source"))[0]!;
    notify([{ previous: profile, next: null }]);
    expect(() => aggregator.selectSearchResult(result)).toThrow("no longer exists");
  });

  it("rejects reuse when a vocabulary class was deleted after the search", async () => {
    const source = sourceClass("source");
    const model = createModel("vocabulary", [source]);
    let notify: (changes: EntityChange[]) => void = () => {};
    model.subscribeToChanges = (callback) => {
      notify = callback;
    };
    const vocabulary = new VocabularyAggregator(model);
    const result = (await vocabulary.search("source"))[0]!;
    notify([{ previous: source, next: null }]);
    expect(() => vocabulary.selectSearchResult(result)).toThrow("no longer exists");
  });

  it("unwraps nested merge routes correctly for hierarchy selections", async () => {
    const vocabulary = new VocabularyAggregator(createModel("vocabulary", [sourceClass("source")]));
    const merged = new MergeAggregator([new MergeAggregator([vocabulary])]);
    const hierarchy = (await merged.getHierarchyForLookup("source"))!;
    const source = hierarchy[0] as ExternalSemanticEntity<SemanticModelClass>;
    expect(merged.externalEntityToLocalForHierarchyExtension("source", source, true, hierarchy).id).toBe("source");
    expect(source.originatingModel).toHaveLength(3);
  });
});

describe("grouped class surroundings", () => {
  it.each([
    { modify: false, add: false, duplicates: false },
    { modify: true, add: false, duplicates: false },
    { modify: true, add: true, duplicates: false },
    { modify: true, add: true, duplicates: true },
  ])("combines available properties while respecting permissions: %j", async ({ modify, add, duplicates }) => {
    const relationship = (id: string): SemanticModelRelationship => ({
      id,
      type: [SEMANTIC_MODEL_RELATIONSHIP],
      iri: null,
      name: {},
      description: {},
      ends: [
        { concept: "source", iri: null, name: {}, description: {}, cardinality: [0, null] },
        { concept: "target", iri: `http://example.com/${id}`, name: {}, description: {}, cardinality: [0, null] },
      ],
    });
    const { aggregator, executeOperation } = editableProfile(
      [
        classProfileFixture({ id: "local", profiling: ["source"] }),
        classProfileFixture({ id: "target-profile", profiling: ["target"] }),
        relationshipProfile("local-relationship", "existing"),
      ],
      [sourceClass("source"), sourceClass("target"), relationship("existing"), relationship("new")],
    );
    aggregator.setCanModify(modify).setCanAddEntities(add).setCanAddDuplicateProfiles(duplicates);
    const hierarchy = (await aggregator.getHierarchyForLookup("local"))!;
    const localEntities = aggregator.getAggregatedEntities();
    const groups = groupClassHierarchy("local", hierarchy, localEntities);
    expect(groups).toHaveLength(1);
    const group = groups[0]!;
    expect(group.classIds).toEqual(add ? ["local", "source"] : ["local"]);
    const surroundings = (await Promise.all(group.classIds.map((id) => aggregator.getSurroundings(id)))).flat();
    const properties = surroundings.filter(
      (entity): entity is ExternalSemanticEntity<SemanticModelRelationship> => isSemanticModelRelationship(entity) && group.classIds.includes(entity.ends[0]!.concept!),
    );
    expect(properties.map((entity) => entity.id)).toEqual(["local-relationship", ...(add ? [...(duplicates ? ["existing"] : []), "new"] : [])]);
    const sourceModel = [...surroundings, ...hierarchy];
    expect(aggregator.externalEntityToLocalForSurroundings("local", properties[0]!, true, sourceModel).id).toBe("local-relationship");
    expect(executeOperation).not.toHaveBeenCalled();
    if (add) {
      const source = properties.find((entity) => entity.id === "new")!;
      const created = aggregator.externalEntityToLocalForSurroundings("local", source, true, sourceModel);
      expect(created).toMatchObject({ ends: [{ concept: "local" }, { concept: "target-profile", profiling: ["new"] }] });
      expect(executeOperation).toHaveBeenCalledTimes(1);
    }
  });
});
