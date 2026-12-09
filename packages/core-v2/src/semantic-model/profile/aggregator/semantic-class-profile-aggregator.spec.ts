import { describe, it, expect } from "vitest";
import {
  SEMANTIC_MODEL_CLASS,
  SemanticModelClass,
} from "../../concepts/index.ts";
import {
  SEMANTIC_MODEL_CLASS_PROFILE,
  SemanticModelClassProfile,
} from "../concepts/index.ts";
import { assignmentFixture, classProfileFixture } from "../test-fixtures.ts";
import { AggregatedProfiledSemanticModelClass } from "./index.ts";
import {
  SemanticClassProfileAggregator,
} from "./semantic-class-profile-aggregator.ts";

describe("SemanticClassProfileAggregator", () => {

  it("Aggregate class with no profiles.", () => {
    const profile: SemanticModelClassProfile = {
      id: "1",
      type: ["class-profile"],
      iri: ":1",
      name: { "": "name" },
      nameFromProfiled: null,
      description: { "": "description" },
      descriptionFromProfiled: null,
      profiling: [],
      usageNote: { "": "note" },
      usageNoteFromProfiled: null,
      externalDocumentationUrl: null,
      tags: [],
      controlledVocabularies: [],
    };
    const actual = SemanticClassProfileAggregator.aggregate(
      profile, []);
    const expected: AggregatedProfiledSemanticModelClass = {
      id: "1",
      type: ["class-profile", "aggregate"],
      sources: [],
      iri: ":1",
      name: { "": "name" },
      nameFromProfiled: null,
      description: { "": "description" },
      descriptionFromProfiled: null,
      profiling: [],
      usageNote: { "": "note" },
      usageNoteFromProfiled: null,
      externalDocumentationUrl: null,
      tags: [],
      order: null,
      controlledVocabularies: [],
      //
      conceptIris: [],
      conceptIdentifiers: [],
      nameFromProperty: null,
      nameProperty: null,
      descriptionFromProperty: null,
      descriptionProperty: null,
    };
    expect(actual).toStrictEqual(expected);
  });

  it("Aggregate class with multiple profiles.", () => {
    const profile: SemanticModelClassProfile = {
      id: "1",
      type: [SEMANTIC_MODEL_CLASS_PROFILE],
      iri: ":1",
      name: { "": "name" },
      nameFromProfiled: "2",
      description: { "": "description" },
      descriptionFromProfiled: "2",
      profiling: ["2", "3"],
      usageNote: { "": "note" },
      usageNoteFromProfiled: "3",
      externalDocumentationUrl: "1-document",
      tags: ["1-role"],
      controlledVocabularies: [],
    }
    const dependencies = [{
      id: "2",
      type: [SEMANTIC_MODEL_CLASS],
      iri: "http://class-2",
      name: { "": "name-2" },
      description: { "": "description-2" },
      nameProperty: null,
      descriptionProperty: "http://description-2",
      externalDocumentationUrl: "2-document",
    } satisfies SemanticModelClass, {
      id: "3",
      type: [SEMANTIC_MODEL_CLASS_PROFILE],
      iri: "",
      name: null,
      nameFromProfiled: null,
      description: null,
      descriptionFromProfiled: null,
      usageNote: { "": "note-3" },
      usageNoteFromProfiled: null,
      profiling: [],
      externalDocumentationUrl: "3-document",
      tags: ["3-role"],
      order: "a",
      controlledVocabularies: [],
    } satisfies SemanticModelClassProfile];
    const actual = SemanticClassProfileAggregator.aggregate(
      profile, dependencies);
    const expected: AggregatedProfiledSemanticModelClass = {
      id: "1",
      type: ["class-profile", "aggregate"],
      sources: dependencies,
      iri: ":1",
      name: { "": "name-2" },
      nameFromProfiled: "2",
      description: { "": "description-2" },
      descriptionFromProfiled: "2",
      profiling: ["2", "3"],
      usageNote: { "": "note-3" },
      usageNoteFromProfiled: "3",
      externalDocumentationUrl: "1-document",
      tags: ["1-role"],
      order: null,
      controlledVocabularies: [],
      //
      conceptIris: ["http://class-2"],
      conceptIdentifiers: ["2"],
      nameFromProperty: null,
      nameProperty: null,
      descriptionFromProperty: "http://description-2",
      descriptionProperty: null,
    };
    expect(actual).toStrictEqual(expected);
  });

  it("Aggregate class without profiling name and description.", () => {
    const profile: SemanticModelClassProfile = {
      id: "1",
      type: [SEMANTIC_MODEL_CLASS_PROFILE],
      iri: ":1",
      name: { cs: "name" },
      nameFromProfiled: null,
      description: { cs: "description" },
      descriptionFromProfiled: null,
      profiling: ["2", "3"],
      usageNote: { "": "note" },
      usageNoteFromProfiled: null,
      externalDocumentationUrl: "1-document",
      tags: ["1-role"],
      controlledVocabularies: [],
    };
    const dependencies = [{
      id: "2",
      type: [SEMANTIC_MODEL_CLASS],
      iri: "http://localhost/class",
      name: { cs: "name-2" },
      description: { cs: "description-2" },
      externalDocumentationUrl: "2-document",
    } satisfies SemanticModelClass];
    const actual = SemanticClassProfileAggregator.aggregate(
      profile, dependencies);
    const expected: AggregatedProfiledSemanticModelClass = {
      id: "1",
      type: ["class-profile", "aggregate"],
      sources: dependencies,
      iri: ":1",
      name: { "cs": "name" },
      nameFromProfiled: null,
      description: { "cs": "description" },
      descriptionFromProfiled: null,
      profiling: ["2", "3"],
      usageNote: { "": "note" },
      usageNoteFromProfiled: null,
      externalDocumentationUrl: "1-document",
      tags: ["1-role"],
      order: null,
      controlledVocabularies: [],
      //
      conceptIris: ["http://localhost/class"],
      conceptIdentifiers: ["2"],
      nameFromProperty: null,
      nameProperty: null,
      descriptionFromProperty: null,
      descriptionProperty: null,
    };
    expect(actual).toStrictEqual(expected);
  });

  it("Aggregate class profile with duplicate IRIs.", () => {
    const profile: SemanticModelClassProfile = {
      id: "profile-1",
      type: [SEMANTIC_MODEL_CLASS_PROFILE],
      iri: ":profile-1",
      name: { "": "Profile 1" },
      nameFromProfiled: null,
      description: { "": "First profile" },
      descriptionFromProfiled: null,
      profiling: ["class-1", "profile-2"],
      usageNote: { "": "note" },
      usageNoteFromProfiled: null,
      externalDocumentationUrl: null,
      tags: [],
      controlledVocabularies: [],
    };
    const dependencies = [{
      id: "class-1",
      type: [SEMANTIC_MODEL_CLASS],
      iri: "http://example.com/Dataset",
      name: { "": "Dataset" },
      description: { "": "A dataset" },
      externalDocumentationUrl: null,
    } satisfies SemanticModelClass, {
      id: "profile-2",
      type: ["class-profile", "aggregate"],
      sources: [],
      iri: ":profile-2",
      name: null,
      nameFromProfiled: null,
      description: null,
      descriptionFromProfiled: null,
      profiling: ["class-1"],
      usageNote: null,
      usageNoteFromProfiled: null,
      conceptIris: ["http://example.com/Dataset"],
      conceptIdentifiers: ["class-1"],
      externalDocumentationUrl: null,
      tags: [],
      controlledVocabularies: [],
      descriptionFromProperty: null,
      descriptionProperty: null,
      nameFromProperty: null,
      nameProperty: null,
      order: null,
    } satisfies AggregatedProfiledSemanticModelClass];
    const actual = SemanticClassProfileAggregator.aggregate(
      profile, dependencies);
    // Concepts IRIs should be deduplicated.
    expect(actual.conceptIris).toStrictEqual(["http://example.com/Dataset"]);
    // Concept identifiers should be deduplicated.
    expect(actual.conceptIdentifiers).toStrictEqual(["class-1"]);
  });

  it("Assignments of two ancestors for the same vocabulary are all kept.", () => {
    const profile = classProfileFixture({ profiling: ["a", "b"] });
    const profileA = classProfileFixture({
      id: "a", controlledVocabularies: ["cv-a"] });
    const profileB = classProfileFixture({
      id: "b", controlledVocabularies: ["cv-b"] });
    const controlledVocabularyA = assignmentFixture({
      id: "cv-a", classProfile: "a", vocabulary: "voc-1", qualifier: "must" });
    const controlledVocabularyB = assignmentFixture({
      id: "cv-b", classProfile: "b", vocabulary: "voc-1", qualifier: "recommended" });
    const actual = SemanticClassProfileAggregator.aggregate(
      profile, [profileA, profileB, controlledVocabularyA, controlledVocabularyB]);
    expect(actual.controlledVocabularies).toStrictEqual(["cv-a", "cv-b"]);
  });

  it("The same assignment inherited through two ancestors is listed once.", () => {
    const profile = classProfileFixture({ profiling: ["a", "b"] });
    const profileA = classProfileFixture({
      id: "a", controlledVocabularies: ["cv-shared"] });
    const profileB = classProfileFixture({
      id: "b", controlledVocabularies: ["cv-shared"] });
    const actual = SemanticClassProfileAggregator.aggregate(
      profile, [profileA, profileB]);
    expect(actual.controlledVocabularies).toStrictEqual(["cv-shared"]);
  });

  it("Own assignment does not remove the inherited one for the same vocabulary when it does not replace it.", () => {
    const profile = classProfileFixture({
      profiling: ["a"], controlledVocabularies: ["cv-own"] });
    const profileA = classProfileFixture({
      id: "a", controlledVocabularies: ["cv-a"] });
    const controlledVocabularyA = assignmentFixture({
      id: "cv-a", classProfile: "a", vocabulary: "voc-1", qualifier: "must" });
    const cvOwn = assignmentFixture({
      id: "cv-own", classProfile: "1", vocabulary: "voc-1", qualifier: "recommended" });
    const actual = SemanticClassProfileAggregator.aggregate(
      profile, [profileA, controlledVocabularyA, cvOwn]);
    expect(actual.controlledVocabularies).toStrictEqual(["cv-a", "cv-own"]);
    expect(actual.sources).toStrictEqual([profileA]);
  });

  it("Own assignment removes the inherited one it replaces.", () => {
    const profile = classProfileFixture({
      profiling: ["a"], controlledVocabularies: ["cv-own"] });
    const profileA = classProfileFixture({
      id: "a", controlledVocabularies: ["cv-a"] });
    const controlledVocabularyA = assignmentFixture({
      id: "cv-a", classProfile: "a", vocabulary: "voc-1", qualifier: "must" });
    const cvOwn = assignmentFixture({
      id: "cv-own", classProfile: "1", vocabulary: "voc-1", qualifier: "recommended",
      replaces: { kind: "local", target: "cv-a" } });
    const actual = SemanticClassProfileAggregator.aggregate(
      profile, [profileA, controlledVocabularyA, cvOwn]);
    expect(actual.controlledVocabularies).toStrictEqual(["cv-own"]);
  });

  it("Own assignment removes the replaced inherited one, even for a different vocabulary.", () => {
    const profile = classProfileFixture({
      profiling: ["a"], controlledVocabularies: ["cv-own"] });
    const profileA = classProfileFixture({
      id: "a", controlledVocabularies: ["cv-a"] });
    const controlledVocabularyA = assignmentFixture({
      id: "cv-a", classProfile: "a", vocabulary: "voc-1" });
    const cvOwn = assignmentFixture({
      id: "cv-own", classProfile: "1", vocabulary: "voc-2",
      replaces: { kind: "local", target: "cv-a" } });
    const actual = SemanticClassProfileAggregator.aggregate(
      profile, [profileA, controlledVocabularyA, cvOwn]);
    expect(actual.controlledVocabularies).toStrictEqual(["cv-own"]);
  });

  it("Replacing an assignment that is not inherited removes nothing.", () => {
    const profile = classProfileFixture({
      profiling: ["a"], controlledVocabularies: ["cv-own"] });
    const profileA = classProfileFixture({
      id: "a", controlledVocabularies: ["cv-a"] });
    const controlledVocabularyA = assignmentFixture({
      id: "cv-a", classProfile: "a", vocabulary: "voc-1" });
    const cvOwn = assignmentFixture({
      id: "cv-own", classProfile: "1", vocabulary: "voc-2",
      replaces: { kind: "local", target: "somewhere-else" } });
    const actual = SemanticClassProfileAggregator.aggregate(
      profile, [profileA, controlledVocabularyA, cvOwn]);
    expect(actual.controlledVocabularies).toStrictEqual(["cv-a", "cv-own"]);
  });

  it("Replacing an imported assignment removes nothing.", () => {
    const profile = classProfileFixture({
      profiling: ["a"], controlledVocabularies: ["cv-own"] });
    const profileA = classProfileFixture({
      id: "a", controlledVocabularies: ["cv-a"] });
    const controlledVocabularyA = assignmentFixture({
      id: "cv-a", classProfile: "a", vocabulary: "voc-1", iri: "http://example.com/cv-a" });
    const cvOwn = assignmentFixture({
      id: "cv-own", classProfile: "1", vocabulary: "voc-1",
      replaces: { kind: "imported", iri: "http://example.com/cv-a" } });
    const actual = SemanticClassProfileAggregator.aggregate(
      profile, [profileA, controlledVocabularyA, cvOwn]);
    expect(actual.controlledVocabularies).toStrictEqual(["cv-a", "cv-own"]);
  });

  it("Dangling controlled vocabulary assignment ids are tolerated without throwing.", () => {
    const profile = classProfileFixture({
      profiling: ["a"], controlledVocabularies: ["missing-own"] });
    const profileA = classProfileFixture({
      id: "a", controlledVocabularies: ["missing-inherited"] });
    expect(() => SemanticClassProfileAggregator.aggregate(
      profile, [profileA])).not.toThrow();
    const actual = SemanticClassProfileAggregator.aggregate(
      profile, [profileA]);
    // Assignments are not resolved when inherited, so a dangling inherited id
    // is passed through, the same as a dangling own id and any other
    // id-only reference elsewhere in this model.
    expect(actual.controlledVocabularies).toStrictEqual(
      ["missing-inherited", "missing-own"]);
  });

});
