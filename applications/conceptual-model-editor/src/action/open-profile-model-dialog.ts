import { VisualModel } from "@dataspecer/visual-model";

import { ModelDsIdentifier } from "../dataspecer/entity-model";
import { DialogApiContextType } from "../dialog/dialog-service";
import { UseNotificationServiceWriterType } from "../notification/notification-service-context";
import { ClassesContext } from "../context/classes-context";
import {
  createProfileModelDialog,
  createProfileModelDialogState,
  ProfileModelState,
} from "../dialog/profile-model/profile-model";
import { Options } from "../application";
import { CmeOperationExecutor, cmeOperations } from "../operation";
import { reportFailure } from "./utilities/report-failure";

export function openProfileModelDialogAction(
  executor: CmeOperationExecutor,
  options: Options,
  dialogs: DialogApiContextType,
  notifications: UseNotificationServiceWriterType,
  classes: ClassesContext,
  visualModel: VisualModel | null,
  model: ModelDsIdentifier,
) {
  const initialState = createProfileModelDialogState(
    classes.semanticModels, visualModel, options.language, model);

  const onConfirm = async (state: ProfileModelState) => {
    const semanticModel = classes.semanticModels.get(state.sourceModel.identifier);
    if (semanticModel === undefined) {
      notifications.error("Invalid semantic source model");
      return;
    }
    const outcome = await executor.execute(cmeOperations.profileEntities.create(
      executor.createContext, {
        sourceModel: state.sourceModel.identifier,
        entities: Object.keys(semanticModel.getEntities()),
        profileModel: state.targetModel.identifier,
      }));
    if (reportFailure(notifications, outcome, "Can not create profiles.")) {
      return;
    }
    if (outcome.classProfiles.length || outcome.relationshipProfiles.length || outcome.generalizationProfiles.length) {
      notifications.success("Profiles have been created.");
    }
  };

  dialogs.openDialog(createProfileModelDialog(initialState, onConfirm));
}
