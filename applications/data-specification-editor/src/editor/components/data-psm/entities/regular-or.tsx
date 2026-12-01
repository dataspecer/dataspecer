import { DataPsmEntityContent } from "../common/entity-content";
import { useIsPsmEntityEditable } from "../../../hooks/use-is-psm-entity-editable";
import { DataPsmOr } from "@dataspecer/core/data-psm/model";
import { useFederatedObservableStore } from "@dataspecer/federated-observable-store-react/store";
import { useResource } from "@dataspecer/federated-observable-store-react/use-resource";
import AddIcon from "@mui/icons-material/Add";
import CallSplitIcon from "@mui/icons-material/CallSplit";
import { MenuItem } from "@mui/material";
import React, { memo, useCallback, useContext, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useDialog } from "../../../dialog";
import { useToggle } from "../../../hooks/use-toggle";
import { CreateNewClassInOr } from "../../../operations/create-new-class-in-or";
import { UnwrapOr } from "../../../operations/unwrap-or";
import { ConfigurationContext } from "../../App";
import { SearchDialog } from "../../cim-search/search-dialog";
import { AddToOrDialog } from "../add-to-or/add-to-or-dialog";
import { DataPsmBaseRow, RowSlots } from "../base-row";
import { ObjectContext } from "../data-psm-row";
import { Span, sxStyles } from "../styles";
import { DataPsmOrSubtree } from "../subtrees/or-subtree";
import { ProfileInformation } from "../profiling/profile-information";

/**
 * Represents a regular PSM OR entity (not the inheritance OR visualization)
 */
export const RegularOr: React.FC<{ iri: string } & ObjectContext & RowSlots> = memo((props) => {
  const { t } = useTranslation("psm");
  const store = useFederatedObservableStore();
  const { semanticModelAggregator } = useContext(ConfigurationContext);
  const { operationContext } = useContext(ConfigurationContext);

  const { resource } = useResource<DataPsmOr>(props.iri);
  const editable = useIsPsmEntityEditable(props.iri);

  const collapseSubtree = useToggle(props.contextType !== "reference");

  // Unwrapping the OR: All references to this OR will be replaced with the single class that is in the OR.
  const unwrap = useCallback(() =>
    store.executeComplexOperation(new UnwrapOr(props.iri))
    , [store, props.iri]);

  const AddToOr = useDialog(AddToOrDialog, ["typePimClassIri", "onSelected"]);
  const SearchToOr = useDialog(SearchDialog, ["selected"]);

  // When user selects class to add to OR that is in context of Association
  const onAddClass = useCallback(async (semanticClassId: string) => {
    if (props.iri) {
      const op = new CreateNewClassInOr(props.iri, semanticClassId);
      op.setContext(operationContext);
      op.setSemanticStore(semanticModelAggregator);
      store.executeComplexOperation(op);
      AddToOr.close();
    }
  }, [AddToOr, props.iri, store, operationContext]);

  const onSearchClass = useCallback((semanticClassId: string) => {
    if (semanticClassId) {
      const op = new CreateNewClassInOr(props.iri, semanticClassId);
      op.setContext(operationContext);
      op.setSemanticStore(semanticModelAggregator);
      store.executeComplexOperation(op);
      SearchToOr.close();
    }
  }, [SearchToOr, props.iri, store, operationContext, semanticModelAggregator]);

  const thisStartRow = <DataPsmEntityContent iri={props.iri}>
    <Span sx={sxStyles.or}>{t("OR")}</Span>
    {typeof resource.dataPsmTechnicalLabel === "string" && resource.dataPsmTechnicalLabel.length > 0 &&
      <> (<Span sx={sxStyles.technicalLabel}>{resource.dataPsmTechnicalLabel}</Span>)</>
    }

    <ProfileInformation id={props.iri} />
  </DataPsmEntityContent>;

  const thisMenu = editable && <>
    {props.contextType === "association" && <MenuItem onClick={() => AddToOr.open({})} title={t("button add")}><AddIcon /></MenuItem>}
    {props.contextType === "root" && <MenuItem onClick={() => SearchToOr.open({})} title={t("button add")}><AddIcon /></MenuItem>}
  </>;

  const thisHiddenMenu = (close: () => void) => editable && <>
    {resource && resource.dataPsmChoices.length === 1 &&
      <MenuItem
        onClick={() => {
          close();
          unwrap();
        }}>
        {t("Unwrap")}
      </MenuItem>
    }
  </>;

  const startRow = props.startRow ? [...props.startRow, thisStartRow] : [thisStartRow];
  const menu = props.menu ? [...props.menu, thisMenu] : [thisMenu];
  const hiddenMenu = [...props.hiddenMenu ?? [], ...(editable ? [thisHiddenMenu] : [])];

  const iris = useMemo(() => [...props.iris ?? [], props.iri as string], [props.iris, props.iri]);

  return <>
    <DataPsmBaseRow
      {...props}
      icon={props.icon ?? <DataPsmEntityContent iri={props.iri}><CallSplitIcon style={{ verticalAlign: "middle" }} /></DataPsmEntityContent>}
      startRow={startRow}
      subtree={<DataPsmOrSubtree iri={props.iri} isOpen={collapseSubtree.isOpen} />}
      collapseToggle={collapseSubtree}
      menu={menu}
      hiddenMenu={hiddenMenu}
      iris={iris}
    />

    {props.contextType === "association" && <AddToOr.Component typePimClassIri={props.parentTypePimIri} onSelected={onAddClass} />}
    {props.contextType === "root" && <SearchToOr.Component selected={onSearchClass} />}
  </>;
});
