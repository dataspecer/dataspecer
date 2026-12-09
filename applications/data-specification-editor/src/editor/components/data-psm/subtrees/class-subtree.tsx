import { DataPsmClass } from "@dataspecer/core/data-psm/model";
import { useFederatedObservableStore } from "@dataspecer/federated-observable-store-react/store";
import { useResource } from "@dataspecer/federated-observable-store-react/use-resource";
import { Collapse } from "@mui/material";
import React, { memo, useCallback, useId } from "react";
import { Draggable, Droppable } from "@hello-pangea/dnd";
import { TransitionGroup } from "react-transition-group";
import { DeleteProperty } from "../../../operations/delete-property";
import { DataPsmDeleteButton } from "../class/DataPsmDeleteButton";
import { InheritanceOrTree } from "../common/use-inheritance-or";
import { DataPsmPropertyType, ObjectContext, ORContext } from "../data-psm-row";
import { DataPsmSpecializationItem } from "../entities/specialization";
import { useIsPsmEntityEditable } from "../../../hooks/use-is-psm-entity-editable";
import { usePropertyMovementActions } from "../common/use-property-movement-actions";

/**
 * Renders class parts (or class in specialization OR) as a subtree.
 *
 * Each property:
 *   1. can be removed by delete button
 *   2. can be moved by drag-and-drop
 */
export const DataPsmClassSubtree: React.FC<{iri: string, parentDataPsmClassIri: string, isOpen: boolean, inheritanceOrTree?: InheritanceOrTree, parentContainerId: string} & ObjectContext> = memo(({iri, isOpen, ...props}) => {
  const objectContext = props as ObjectContext;

  const store = useFederatedObservableStore();
  const {resource} = useResource<DataPsmClass>(iri);
  const readOnly = !useIsPsmEntityEditable(iri);

  const deleteProperty = useCallback(async (partIri: string) =>
    store.executeComplexOperation(new DeleteProperty(iri, partIri)), [iri, store]);

  const localDNDType = ` ${useId()}`;

  const parentAnchorId = objectContext.contextType === "association"
    ? objectContext.parentDataPsmAssociationEndIri
    : objectContext.contextType === undefined ? iri : undefined;

  return <Collapse in={isOpen} unmountOnExit>
    <Droppable droppableId={iri + localDNDType} type={iri + localDNDType} isDropDisabled={readOnly}>
      {provided =>
        <ul ref={provided.innerRef} {...provided.droppableProps}>
          <TransitionGroup exit={false}>
            {resource?.dataPsmParts?.map((part, index) => part !== props.inheritanceOrTree?.hidePropertyIri ? <Collapse key={part}><Draggable isDragDisabled={readOnly} index={index} draggableId={part + localDNDType}>
              {provided =>
                <div ref={provided.innerRef} {...provided.draggableProps}>
                  <ClassProperty
                      iri={part}
                      dragHandleProps={readOnly ? undefined : provided.dragHandleProps}
                      parentDataPsmClassIri={props.parentDataPsmClassIri}
                      nearestContainerIri={iri}
                      index={index}
                      menu={[
                        !readOnly && <DataPsmDeleteButton onClick={() => deleteProperty(part)} />
                      ]}
                      parentId={props.parentContainerId}
                      parentAnchorId={parentAnchorId}
                      nextSiblingId={resource.dataPsmParts[index + 1]}
                  />
                </div>
              }
            </Draggable></Collapse> : null)}
            {provided.placeholder}
          </TransitionGroup>
        </ul>
      }
    </Droppable>
    {props.inheritanceOrTree && <ul>
      {props.inheritanceOrTree.children.map(child => <DataPsmSpecializationItem contextType={"or"} parentDataPsmOrIri={(props as ORContext).parentDataPsmOrIri} iri={child.dataPsmObjectIri} inheritanceOrTree={child} />)}
    </ul>}
  </Collapse>;
});

const ClassProperty: React.FC<React.ComponentProps<typeof DataPsmPropertyType> & {
  parentId?: string;
  parentAnchorId?: string;
  nextSiblingId?: string;
}> = ({ parentId, parentAnchorId, nextSiblingId, ...props }) => {
  const movementActions = usePropertyMovementActions({
    sourceId: props.nearestContainerIri,
    propertyId: props.iri,
    parentId,
    parentAnchorId,
    nextSiblingId,
  });

  return <DataPsmPropertyType {...props} hiddenMenu={[...props.hiddenMenu ?? [], ...movementActions]} />;
};
