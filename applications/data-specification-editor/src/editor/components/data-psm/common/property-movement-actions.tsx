import { DataPsmAssociationEnd, DataPsmContainer } from "@dataspecer/core/data-psm/model";
import { useFederatedObservableStore } from "@dataspecer/federated-observable-store-react/store";
import { useResource } from "@dataspecer/federated-observable-store-react/use-resource";
import { ListItemIcon, MenuItem } from "@mui/material";
import NorthWestIcon from "@mui/icons-material/NorthWest";
import SouthEastIcon from "@mui/icons-material/SouthEast";
import { useTranslation } from "react-i18next";
import { useIsPsmEntityEditable } from "../../../hooks/use-is-psm-entity-editable";
import { MoveProperty } from "../../../operations/move-property";
import { canMoveProperty } from "../../../utils/property-movement";

export function PropertyMovementActions({ sourceId, propertyId, parentId, parentAnchorId, nextSiblingId, close }: {
  sourceId: string;
  propertyId: string;
  parentId?: string;
  parentAnchorId?: string;
  nextSiblingId?: string;
  close: () => void;
}) {
  const { t } = useTranslation("psm");
  const store = useFederatedObservableStore();
  const editable = useIsPsmEntityEditable(propertyId);
  const { resource: parent } = useResource<DataPsmContainer>(parentId ?? null);
  const { resource: sibling } = useResource(nextSiblingId ?? null);
  const targetId = DataPsmAssociationEnd.is(sibling) ? sibling.dataPsmPart : DataPsmContainer.is(sibling) ? nextSiblingId : null;
  useResource(targetId);
  const parentIndex = parent?.dataPsmParts?.indexOf(parentAnchorId) ?? -1;

  const move = (target: string, index: number) => {
    close();
    store.executeComplexOperation(new MoveProperty(sourceId, propertyId, target, index));
  };

  return <>
    {editable && parentIndex >= 0 && canMoveProperty(store, sourceId, propertyId, parentId) &&
      <MenuItem onClick={() => move(parentId, parentIndex)} title={t("button move to parent")}>
        <ListItemIcon><NorthWestIcon /></ListItemIcon>
        {t("button move to parent")}
      </MenuItem>}
    {editable && canMoveProperty(store, sourceId, propertyId, targetId) &&
      <MenuItem onClick={() => move(targetId, 0)} title={t("button move under next sibling")}>
        <ListItemIcon><SouthEastIcon /></ListItemIcon>
        {t("button move under next sibling")}
      </MenuItem>}
  </>;
}
