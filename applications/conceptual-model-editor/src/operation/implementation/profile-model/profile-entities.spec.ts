import { describe, expect, test } from "vitest";
import { isSemanticModelGeneralization } from "@dataspecer/core-v2/semantic-model/concepts";
import {
  isSemanticModelClassProfile,
  isSemanticModelRelationshipProfile,
  SemanticModelClassProfile,
  SemanticModelRelationshipProfile,
} from "@dataspecer/core-v2/semantic-model/profile/concepts";

import { cmeOperations } from "../../operations";
import {
  addSemanticModel,
  createClass,
  createClassProfile,
  createGeneralization,
  createOperationTestContext,
  createRelationship,
  run,
} from "../operation-test-utilities";

describe("profileEntities", () => {

  test("Classes and relationships get one profile each.", async () => {
    const context = createOperationTestContext();
    const a = await createClass(context, "a");
    const b = await createClass(context, "b");
    const ab = await createRelationship(context, a, b, "a-b");
    const profileModel = addSemanticModel(context);

    const result = await run(context, cmeOperations.profileEntities.create(context.createContext, {
      entities: [a, b, ab],
      profileModel: profileModel.getId(),
    }));

    const entities = Object.values(profileModel.getEntities());
    const classProfiles = entities.filter(isSemanticModelClassProfile);
    const relationshipProfiles = entities.filter(isSemanticModelRelationshipProfile);
    expect(classProfiles).toHaveLength(2);
    expect(relationshipProfiles).toHaveLength(1);
    expect(result.classProfiles.sort()).toEqual(classProfiles.map(item => item.id).sort());
    expect(result.relationshipProfiles).toEqual([relationshipProfiles[0].id]);
  });

  test.each([
    { type: "classes", create: createClass },
    { type: "class profiles", create: createClassProfile },
  ])("Profiling $type twice creates just one pair of profiles and one generalization.", async ({ create }) => {
    const context = createOperationTestContext();
    const child = await create(context, "child");
    const parent = await create(context, "parent");
    await createGeneralization(context, child, parent);
    await createGeneralization(context, child, "outside-source");
    const target = addSemanticModel(context);

    const operation = cmeOperations.profileEntities.create(context.createContext, {
      sourceModel: context.semanticModel.getId(),
      entities: Object.keys(context.semanticModel.getEntities()),
      profileModel: target.getId(),
    });
    const result = await run(context, operation);
    expect(result.classProfiles).toHaveLength(2);
    expect(result.generalizationProfiles).toHaveLength(1);

    const entities = structuredClone(target.getEntities());
    const generalizations = Object.values(entities).filter(isSemanticModelGeneralization);
    expect(generalizations).toHaveLength(1);
    const [copy] = generalizations;
    expect(entities[copy.child]).toMatchObject({ profiling: [child] });
    expect(entities[copy.parent]).toMatchObject({ profiling: [parent] });

    const repeated = await run(context, operation);
    expect(repeated).toMatchObject({ classProfiles: [], relationshipProfiles: [], generalizationProfiles: [] });
    expect(target.getEntities()).toEqual(entities);
  });

  test("A relationship added later connects the existing class profiles.", async () => {
    const context = createOperationTestContext();
    const a = await createClass(context, "a");
    const b = await createClass(context, "b");
    const profileModel = addSemanticModel(context);

    const profileModelContents = () => run(context, cmeOperations.profileEntities.create(context.createContext, {
      sourceModel: context.semanticModel.getId(),
      entities: Object.keys(context.semanticModel.getEntities()),
      profileModel: profileModel.getId(),
    }));
    const initial = await profileModelContents();
    const ab = await createRelationship(context, a, b, "a-b");
    const result = await profileModelContents();
    expect(result.classProfiles).toEqual([]);
    expect(result.relationshipProfiles).toHaveLength(1);
    const entities = profileModel.getEntities();
    const profileOf = (identifier: string) =>
      (entities[identifier] as SemanticModelClassProfile).profiling[0];
    const relationship = entities[result.relationshipProfiles[0]] as SemanticModelRelationshipProfile;
    expect(relationship.ends.map(end => end.concept)).toEqual(initial.classProfiles);
    expect(relationship.ends[1].profiling).toEqual([ab]);
    expect(profileOf(relationship.ends[0].concept)).toBe(a);
    expect(profileOf(relationship.ends[1].concept)).toBe(b);
    expect((await profileModelContents()).relationshipProfiles).toEqual([]);
  });

});
