import type { SemanticModelSearchAction } from "@dataspecer/specification/hierarchical-semantic-aggregator";
import { isSemanticModelClassProfile } from "@dataspecer/core-v2/semantic-model/profile/concepts";
import { useTranslation } from "react-i18next";
import { ProfileCreationBadge } from "../profile-creation-badge";

export function SearchResultAction({ action }: { action: SemanticModelSearchAction }) {
  const { t } = useTranslation("search-dialog");
  if (action.type !== "create-profile") {
    return null;
  }

  const existingCount = action.existingProfileIds.length;
  const label = existingCount > 0 ? t("action.create another profile") : t("action.create profile");
  const explanation = isSemanticModelClassProfile(action.source)
    ? t("action.profile upstream explanation")
    : t("action.profile class explanation");

  return (
    <ProfileCreationBadge
      label={label}
      explanation={<>
        {explanation}
        {existingCount > 0 && <> {t("action.existing profiles", { count: existingCount })}</>}
      </>}
    />
  );
}
