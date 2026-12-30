import type { EntityRecord } from "@dataspecer/core/entity-model";
import type { Operation } from "@dataspecer/core/operation";
import { applyOperationsToSemanticModel } from "@dataspecer/core-v2/semantic-model";
import { SEMANTIC_GENERALIZATION_PROFILE, type SemanticModelGeneralizationProfile } from "@dataspecer/core-v2/semantic-model/profile/concepts";
import { createDefaultSemanticModelBuilder, SemanticModelGeneralization } from "@dataspecer/semantic-model";
import { describe, test, vi } from "vitest";
import { createDefaultProfileModelBuilder, createWritableInMemoryProfileModel, isProfileRelationship, ProfileRelationship, SemanticModelClassProfile } from "../../index.ts";
import { profileEntities } from "./profile-entities.ts";

function writableTarget(entities: EntityRecord) {
  return {
    getEntities: () => entities,
    executeOperations: vi.fn((operations: Operation[]) => applyOperationsToSemanticModel(entities, operations).result),
  };
}

describe("profileEntities", () => {

  test("Profile a vocabulary.", async () => {
    const semantic = createDefaultSemanticModelBuilder({
      baseIdentifier: "semantic",
      baseIri: "http://semantic/"
    });
    const human = semantic.class({ iri: "human" });
    const person = semantic.class({ iri: "person" });
    person.specializationOf({ parent: human });
    const animal = semantic.class({ iri: "animal" });
    person.property({ range: animal, iri: "takesCareOf" });

    const profileModel = createWritableInMemoryProfileModel({
      identifier: "profile",
      baseIri: "http://profile/",
    });

    const result = await profileEntities(
      { targetModel: profileModel },
      { entities: Object.values(semantic.build().getEntities()) },
    );

    // Check we have created the expected number of entities.
    expect(result.classes.length).toBe(3);
    expect(result.relationships.length).toBe(1);
    expect(result.generalizations.length).toBe(1);

  });

  test("Only profiles can supply usage notes for classes, associations and attributes.", async () => {
    const source = createDefaultSemanticModelBuilder({ baseIdentifier: "s-", baseIri: "https://example.org/" });
    const person = source.class({ id: "person" });
    const pet = source.class({ id: "pet" });
    source.property({ id: "owns" }).domain(person).range(pet);
    source.property({ id: "name" }).domain(person).range({ identifier: "http://www.w3.org/2001/XMLSchema#string" });

    const profile = writableTarget({});
    const first = await profileEntities({ targetModel: profile }, { entities: Object.values(source.build().getEntities()) });
    const entities = profile.getEntities();
    expect(entities[first.classes[0]]).toMatchObject({ usageNoteFromProfiled: null });
    expect(first.relationships).toHaveLength(2);
    for (const id of first.relationships) {
      expect(entities[id]).toMatchObject({
        ends: [{ usageNoteFromProfiled: null }, { usageNoteFromProfiled: null }],
      });
    }

    const next = writableTarget({});
    const second = await profileEntities({ targetModel: next }, { entities: Object.values(entities) });
    expect(next.getEntities()[second.classes[0]]).toMatchObject({ usageNoteFromProfiled: first.classes[0] });
    expect(next.getEntities()[second.relationships[0]]).toMatchObject({
      ends: [{ usageNoteFromProfiled: null }, { usageNoteFromProfiled: first.relationships[0] }],
    });
  });

  test("Profiles each source ID once and skips generalizations missing a new endpoint.", async () => {
    const source = createDefaultProfileModelBuilder({ baseIdentifier: "source-", baseIri: null });
    const parent = source.class({ id: "parent" });
    const child = source.class({ id: "child" });
    const generalization: SemanticModelGeneralizationProfile = {
      id: "generalization",
      type: [SEMANTIC_GENERALIZATION_PROFILE],
      child: child.identifier,
      parent: parent.identifier,
    };
    const entities = [...Object.values(source.build().getEntities()), generalization];
    const targetModel = createWritableInMemoryProfileModel({ identifier: "target", baseIri: null });

    const result = await profileEntities({ targetModel }, {
      entities: [...entities, ...entities.map(entity => ({ ...entity }))],
    });
    expect(result.classes).toHaveLength(2);
    expect(result.generalizations).toHaveLength(1);
    const target = targetModel.getEntities();
    const copy = target[result.generalizations[0]] as SemanticModelGeneralization;
    expect(copy.iri).toBeNull();
    expect(target[copy.child]).toMatchObject({ profiling: [child.identifier] });
    expect(target[copy.parent]).toMatchObject({ profiling: [parent.identifier] });

    const partial = await profileEntities({ targetModel: writableTarget({}) }, {
      entities: entities.filter(entity => entity.id !== parent.identifier),
    });
    expect(partial.classes).toHaveLength(1);
    expect(partial.generalizations).toEqual([]);
  });

  test("Reuses the most general profiles of each source for new relationships and attributes.", async () => {
    const source = createDefaultSemanticModelBuilder({ baseIdentifier: "s-", baseIri: "https://example.org/" });
    const a = source.class({ id: "a" });
    const b = source.class({ id: "b" });
    const string = "http://www.w3.org/2001/XMLSchema#string";
    source.property({ id: "ab" }).domain(a).range(b);
    source.property({ id: "name" }).domain(a).range({ identifier: string });
    source.property({ id: "self" }).domain(a).range(a);

    const target = createDefaultProfileModelBuilder({ baseIdentifier: "t-", baseIri: null });
    const generic = target.class({ id: "generic", name: { en: "Custom" } }).profile(a);
    const special = target.class({ id: "special" }).profile(a);
    const other = target.class({ id: "other" }).profile(a);
    const intermediate = target.class({ id: "intermediate" });
    target.generalization(generic, special);
    target.generalization(generic, intermediate);
    target.generalization(intermediate, target.class({ id: "nested" }).profile(a));
    const b1 = target.class({ id: "b1" }).profile(b);
    target.class({ id: "b2" }).profile(b);
    target.generalization(b1, other);

    const targetModel = writableTarget(target.build().getEntities());
    const before = structuredClone(targetModel.getEntities());
    const entities = Object.values(source.build().getEntities());
    const result = await profileEntities({ targetModel }, { entities });
    expect(result.classes).toEqual([]);
    expect(result.generalizations).toEqual([]);
    expect(result.relationships).toHaveLength(8);
    const after = targetModel.getEntities();
    expect(after).toMatchObject(before);
    const relationships = Object.values(after).filter(isProfileRelationship);
    const endpoints = (sourceId: string) => relationships
      .filter(rel => rel.ends[1].profiling.includes(sourceId))
      .map(rel => rel.ends.map(end => end.concept));
    expect(endpoints("ab")).toEqual([["generic", "b1"], ["generic", "b2"], ["other", "b1"], ["other", "b2"]]);
    expect(endpoints("name")).toEqual([["generic", string], ["other", string]]);
    expect(endpoints("self")).toEqual([["generic", "generic"], ["other", "other"]]);

    targetModel.executeOperations.mockClear();
    expect(await profileEntities({ targetModel }, { entities })).toEqual({ classes: [], relationships: [], generalizations: [] });
    expect(targetModel.executeOperations).not.toHaveBeenCalled();
  });

  test("Keeps existing relationship profiles even with unrelated endpoints and only connects new class profiles by generalization.", async () => {
    const source = createDefaultProfileModelBuilder({ baseIdentifier: "s-", baseIri: null });
    const a = source.class({ id: "a" });
    const b = source.class({ id: "b" });
    const c = source.class({ id: "c" });
    source.generalization(a, b);
    source.generalization(b, c);
    const existing = source.property({ id: "existing" }).domain(a).range(b);
    const added = source.property({ id: "added" }).domain(a).range(b);

    const target = createDefaultProfileModelBuilder({ baseIdentifier: "t-", baseIri: null });
    const first = target.class({ id: "first", profiling: ["another", a.identifier] });
    target.class({ id: "second" }).profile(a);
    target.property({ id: "broken" }).domain(first).range("wrong").profile(existing);
    const targetModel = writableTarget(target.build().getEntities());
    const before = structuredClone(targetModel.getEntities());
    const entities = Object.values(source.build().getEntities());
    const result = await profileEntities({ targetModel }, { entities });

    const after = targetModel.getEntities();
    expect(after).toMatchObject(before);
    expect(result.classes).toHaveLength(2);
    const [newB, newC] = result.classes;
    expect(after[newB]).toMatchObject({ profiling: [b.identifier] });
    expect(after[newC]).toMatchObject({ profiling: [c.identifier] });
    expect(result.generalizations).toHaveLength(1);
    expect(after[result.generalizations[0]]).toMatchObject({ child: newC, parent: newB });
    expect(result.relationships.map(id => after[id])).toMatchObject([
      { ends: [{ concept: "first" }, { concept: newB, profiling: [added.identifier] }] },
      { ends: [{ concept: "second" }, { concept: newB, profiling: [added.identifier] }] },
    ]);
  });

  /**
   * When we do not have information about the end, only and identifier
   * we just copy the identifier.
   */
  test("Profile a relation with missing ends representation.", async () => {
    const semantic = createDefaultSemanticModelBuilder({
      baseIdentifier: "semantic",
      baseIri: "http://semantic/"
    });

    const url = semantic.property({ iri: "url" });
    url.domain({ identifier: "url-domain" });
    url.range({ identifier: "url-range" });

    const profileModel = createWritableInMemoryProfileModel({
      identifier: "profile",
      baseIri: "http://profile/",
    });

    const result = await profileEntities(
      { targetModel: profileModel },
      { entities: Object.values(semantic.build().getEntities()) },
    );

    // Check we have created the expected number of entities.
    expect(result.classes.length).toBe(0);
    expect(result.relationships.length).toBe(1);
    expect(result.generalizations.length).toBe(0);

    const entityProfile = profileModel.getEntities()[result.relationships[0]];
    expect(entityProfile).not.toBeUndefined();

    // Check that the relation has same end.
    const urlProfile = entityProfile as ProfileRelationship;
    expect(urlProfile.ends[0].concept).toBe("url-domain");
    expect(urlProfile.ends[1].concept).toBe("url-range");

  });

  test("https://github.com/dataspecer/dataspecer/issues/1354", async () => {
    const semanticModel = createDefaultSemanticModelBuilder({
      baseIdentifier: "semantic-",
      baseIri: "http://semantic/"
    });
    const human = semanticModel.class({ id: "human" });
    const person = semanticModel.class({ id: "person" });
    person.specializationOf({ parent: human });
    //
    const targetModel = createWritableInMemoryProfileModel({
      identifier: "output-",
      baseIri: "http://output/"
    });
    //
    const result = await profileEntities(
      { targetModel: targetModel },
      { entities: Object.values(semanticModel.build().getEntities()) },
    );

    // We just check the numbers here.
    expect(result.classes.length).toBe(2);
    expect(result.generalizations.length).toBe(1);
    // And not the generalization must have different ends.
    const entity = targetModel.getEntities()[result.generalizations[0]];
    expect(entity).toBeDefined();
    const generalization = entity as SemanticModelGeneralization;
    expect(generalization.child).not.toBe(generalization.parent);
  });

  test("https://github.com/dataspecer/dataspecer/issues/1508", async () => {
    const profileModel = createDefaultProfileModelBuilder({
      baseIdentifier: "profile-",
      baseIri: "http://profile/",
    });
    profileModel.class({ externalDocumentationUrl: "http://external-doc" });
    const targetModel = createWritableInMemoryProfileModel({
      identifier: "output-",
      baseIri: "http://output/",
    });
    //
    const result = await profileEntities(
      { targetModel: targetModel },
      { entities: Object.values(profileModel.build().getEntities()) },
    );
    //
    expect(result.classes.length).toBe(1);
    const actual = targetModel.getEntities()[result.classes[0]];
    expect(actual).not.toBeNull();
    expect((actual as SemanticModelClassProfile).externalDocumentationUrl)
      .toBeNull();
  });

});
