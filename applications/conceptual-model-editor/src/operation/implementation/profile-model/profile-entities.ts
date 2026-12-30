import {
  EntityDsIdentifier,
  ModelDsIdentifier,
} from "../../../dataspecer/entity-model";
import { SemanticProfileModelOperations } from "@dataspecer/profile-model";

import { findProfileModel, findSemanticModel } from "../operation-utilities";
import {
  CmeExecutionContext,
  CmeOperation,
  CmeOperationArguments,
  CmeOperationResult,
  ModelIsNotWritable,
} from "../../operation";
import { isInMemoryProfileModel } from "../../../dataspecer/profile-model";

export interface ProfileEntitiesArguments extends CmeOperationArguments {

  type: typeof ProfileEntitiesType;

  /**
   * Restrict lookup to the selected model when profiling a whole model.
   */
  sourceModel?: ModelDsIdentifier;

  /**
   * Entities to profile.
   */
  entities: EntityDsIdentifier[];

  /**
   * Model to place the profiles into.
   */
  profileModel: ModelDsIdentifier;

}

const ProfileEntitiesType = "profile-entities-operation";

interface ProfileEntitiesResult
  extends CmeOperationResult<ProfileEntitiesArguments> {

  classProfiles: EntityDsIdentifier[];

  relationshipProfiles: EntityDsIdentifier[];

  generalizationProfiles: EntityDsIdentifier[];

};

export const profileEntitiesOperation: CmeOperation<
  ProfileEntitiesArguments, ProfileEntitiesResult> = {
  metadata: {
    type: ProfileEntitiesType,
  },
  create: (_context, parameters) => ({
    type: ProfileEntitiesType,
    ...parameters,
  }),
  execute: createProfilesExecutor,
};

async function createProfilesExecutor(
  context: CmeExecutionContext,
  args: ProfileEntitiesArguments,
): Promise<ProfileEntitiesResult> {

  const models = args.sourceModel === undefined
    ? Object.values({ ...context.semanticModels, ...context.profileModels })
    : [findSemanticModel(context, args.sourceModel)];
  const entities = models.flatMap(model => {
    const source = model.getEntities();
    return args.entities.map(id => source[id]).filter(entity => entity !== undefined);
  });

  // Obtain model to save profiles into.
  const targetModel = findProfileModel(context, args.profileModel);
  if (!isInMemoryProfileModel(targetModel)) {
    throw new ModelIsNotWritable();
  }

  // Execute operation.
  const result = await SemanticProfileModelOperations.profileEntities(
    { targetModel }, { entities });

  // Return result.
  return {
    args,
    classProfiles: result.classes,
    relationshipProfiles: result.relationships,
    generalizationProfiles: result.generalizations,
  };
}
