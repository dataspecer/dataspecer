import { isSemanticModelRelationPrimitive, isSemanticModelRelationship, SemanticModelClass, SemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/concepts";
import { DataPsmClass } from "@dataspecer/core/data-psm/model";
import { StoreContext } from "@dataspecer/federated-observable-store-react/store";
import InfoTwoToneIcon from '@mui/icons-material/InfoTwoTone';
import { Alert, Button, Checkbox, DialogActions, Grid, IconButton, ListItem, ListItemIcon, ListItemText, Typography } from "@mui/material";
import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { dialog } from "../../../dialog";
import { useDataPsmAndInterpretedPim } from "../../../hooks/use-data-psm-and-interpreted-pim";
import { useDialog } from "../../../hooks/use-dialog";
import { useNewFederatedObservableStoreFromSemanticEntities } from "../../../hooks/use-new-federated-observable-store-from-semantic-entities";
import { groupClassHierarchy, type ExternalSemanticEntity } from "@dataspecer/specification/hierarchical-semantic-aggregator";
import { ConfigurationContext } from "../../App";
import { DialogContent, DialogTitle } from "../../detail/common";
import { PimAssociationToClassDetailDialog } from "../../detail/pim-association-to-class-detail-dialog";
import { PimAttributeDetailDialog } from "../../detail/pim-attribute-detail-dialog";
import { translateFrom } from "../../helper/LanguageStringComponents";
import { LoadingDialog } from "../../helper/LoadingDialog";
import { SlovnikGovCzGlossary } from "../../slovnik.gov.cz/SlovnikGovCzGlossary";
import { AncestorSelectorPanel } from "./ancestor-selector-panel";
import { AssociationItem } from "./association-item";
import { ProfileCreationBadge } from "../../profile-creation-badge";

export interface AddInterpretedSurroundingDialogProperties {
    isOpen: boolean,
    close: () => void,

    dataPsmClassIri: string,
    // If it actually goes for another PIM class than the class is interpreted to
    forPimClassIri?: string,

    selected: (operation: {
        resourcesToAdd: [string, boolean][],
        forDataPsmClass: DataPsmClass,
    }) => void,
}

export const AddInterpretedSurroundingsDialog: React.FC<AddInterpretedSurroundingDialogProperties> = dialog({fullWidth: true, maxWidth: "lg"}, ({isOpen, close, selected, dataPsmClassIri, forPimClassIri}) => {
    const {t, i18n} = useTranslation("interpretedSurrounding");

    const {dataPsmResource: dataPsmClass} = useDataPsmAndInterpretedPim<DataPsmClass, SemanticModelClass>(dataPsmClassIri);

    const {semanticModelAggregator} = React.useContext(ConfigurationContext);

    const [currentClassId, setCurrentClassId] = useState<string>("");
    const [surroundings, setSurroundings] = useState<Record<string, ExternalSemanticEntity[] | undefined>>({});

    const AttributeDetailDialog = useDialog(PimAttributeDetailDialog, ["iri"]);
    const AssociationToClassDetailDialog = useDialog(PimAssociationToClassDetailDialog, ["iri", "parentIri", "orientation"]);

    const [hierarchyStore, setHierarchyStore] = useState<ExternalSemanticEntity[] | null>(null);

    const [loadError, setLoadError] = useState(false);
    const hierarchyGroups = useMemo(() => hierarchyStore === null ? null : groupClassHierarchy(
        forPimClassIri,
        hierarchyStore,
        semanticModelAggregator.getAggregatedEntities(),
    ), [hierarchyStore, forPimClassIri, semanticModelAggregator]);
    const currentGroup = hierarchyGroups?.find(group => group.entity.id === currentClassId);
    const currentClassIds = useMemo(() => new Set(currentGroup?.classIds ?? []), [currentGroup]);

    /**
     * List of selected resources is an array of the selected resource iris and orientation.
     * true = the orientation is outgoing
     */
    const [selectedResources, setSelectedResources] = useState<[string, boolean][]>([]);
    const toggleSelectedResources = (pimResourceIri: string, orientation: boolean) => () => {
        if (selectedResources.some(([i, o]) => i === pimResourceIri && o === orientation)) {
            setSelectedResources(selectedResources.filter(([i, o]) => i !== pimResourceIri || o !== orientation));
        } else {
            setSelectedResources([...selectedResources, [pimResourceIri, orientation]]);
        }
    };

    useEffect(() => {
        let active = true;
        setSelectedResources([]);
        setSurroundings({});
        setHierarchyStore(null);
        setCurrentClassId(forPimClassIri ?? "");
        setLoadError(false);
        if (isOpen && forPimClassIri) {
            semanticModelAggregator.getHierarchyForLookup(forPimClassIri).then(hierarchy => {
                if (active) setHierarchyStore(hierarchy ?? []);
            }).catch(error => {
                if (active) {
                    console.error("Loading class hierarchy failed.", error);
                    setLoadError(true);
                }
            });
        }
        return () => { active = false; };
    }, [isOpen, forPimClassIri, semanticModelAggregator]);

    useEffect(() => {
        if (!isOpen || !currentGroup) return;
        setLoadError(false);
        if (surroundings[currentClassId] !== undefined) return;
        let active = true;
        Promise.all(currentGroup.classIds.map(id => semanticModelAggregator.getSurroundings(id))).then(results => {
            if (!active) return;
            const entities = new Map<string, ExternalSemanticEntity>();
            for (const entity of results.flat()) {
                if (!entities.has(entity.id)) entities.set(entity.id, entity);
            }
            setSurroundings(previous => ({ ...previous, [currentClassId]: [...entities.values()] }));
        }).catch(error => {
            if (active) {
                console.error("Loading class surroundings failed.", error);
                setLoadError(true);
            }
        });
        return () => { active = false; };
    }, [isOpen, currentGroup, currentClassId, semanticModelAggregator, surroundings]);

    const flatSurroundings = useMemo(() => ([...Object.values(surroundings).filter(e => e).flat(1) as ExternalSemanticEntity[], ...(hierarchyStore ?? [])]), [surroundings, hierarchyStore]);
    const newStore = useNewFederatedObservableStoreFromSemanticEntities(flatSurroundings);

    const currentSurroundings = surroundings[currentClassId];

    const attributes = useMemo(() => currentSurroundings
        ?.filter((entity => isSemanticModelRelationship(entity)) as (entity) => entity is ExternalSemanticEntity<SemanticModelRelationship>)
        .filter(entity => isSemanticModelRelationPrimitive(entity))
        .filter(r => currentClassIds.has(r.ends[0].concept))
        ?? [], [currentSurroundings, currentClassIds]);
    const forwardAssociations = useMemo(() => currentSurroundings
        ?.filter((entity => isSemanticModelRelationship(entity)) as (entity) => entity is ExternalSemanticEntity<SemanticModelRelationship>)
        .filter(r => !isSemanticModelRelationPrimitive(r))
        .filter(r => currentClassIds.has(r.ends[0].concept))
        ?? [], [currentSurroundings, currentClassIds]);
    const backwardAssociations = useMemo(() => currentSurroundings
        ?.filter((entity => isSemanticModelRelationship(entity)) as (entity) => entity is ExternalSemanticEntity<SemanticModelRelationship>)
        .filter(r => !isSemanticModelRelationPrimitive(r))
        .filter(r => currentClassIds.has(r.ends[1].concept))
        ?? [], [currentSurroundings, currentClassIds]);

    return <StoreContext.Provider value={newStore}>
        <DialogTitle id="customized-dialog-title" close={close}>
            {t("title")}
        </DialogTitle>

        <DialogContent dividers>
            {loadError && <Alert severity="error" sx={{ mb: 2 }}>{t("loading failed")}</Alert>}
            <Grid container spacing={3}>
                <Grid item xs={3} sx={{borderRight: theme => "1px solid " + theme.palette.divider}}>
                    <AncestorSelectorPanel selectedClassId={currentClassId} selectClass={setCurrentClassId} groups={loadError && hierarchyGroups === null ? [] : hierarchyGroups} />
                </Grid>
                <Grid item xs={9}>
                    {!loadError && (hierarchyGroups === null || currentGroup && currentSurroundings === undefined) && <LoadingDialog />}

                    {currentSurroundings !== undefined &&
                        <>
                            <Typography variant="subtitle1" component="h2">{t('attributes')}</Typography>
                            {attributes && attributes.map((entity: ExternalSemanticEntity<SemanticModelRelationship>) =>
                                <ListItem key={entity.id} role={undefined} dense button onClick={toggleSelectedResources(entity.id as string, true)}>
                                    <ListItemIcon>
                                        <Checkbox
                                            edge="start"
                                            checked={selectedResources.some(([i, o]) => i === entity.id as string && o)}
                                            tabIndex={-1}
                                            disableRipple
                                        />
                                    </ListItemIcon>
                                    <ListItemText secondary={<Typography variant="body2" color="textSecondary" noWrap title={translateFrom(entity.ends[1].description, i18n.languages)}>{translateFrom(entity.ends[1].description, i18n.languages)}</Typography>}>
                                        <strong>{translateFrom(entity.ends[1].name, i18n.languages)}</strong>
                                        {" "}
                                        <SlovnikGovCzGlossary cimResourceIri={entity.iri as string} />
                                        {!semanticModelAggregator.getLocalEntity(entity.id) && <ProfileCreationBadge
                                            label={t("create profile")}
                                            explanation={t("create profile explanation")}
                                        />}
                                    </ListItemText>

                                    <IconButton size="small" onClick={event => {AttributeDetailDialog.open({iri: entity.id as string}); event.stopPropagation();}}><InfoTwoToneIcon fontSize="inherit" /></IconButton>
                                </ListItem>
                            )}
                            {attributes && attributes.length === 0 &&
                            <Typography color={"textSecondary"}>{t("no attributes")}</Typography>
                            }

                            <Typography variant="subtitle1" component="h2">{t('associations')}</Typography>
                            {forwardAssociations && forwardAssociations.map((entity: ExternalSemanticEntity<SemanticModelRelationship>) =>
                                <AssociationItem
                                    key={entity.id}
                                    relationship={entity}
                                    createsProfile={!semanticModelAggregator.getLocalEntity(entity.id)}
                                    onClick={toggleSelectedResources(entity.id as string, true)}
                                    selected={selectedResources.some(([i, o]) => i === entity.id as string && o)}
                                    onDetail={() => AssociationToClassDetailDialog.open({iri: entity.id as string, parentIri: "todo", orientation: true})}
                                    orientation={true}
                                    allEntities={currentSurroundings}
                                />
                            )}

                            {(!forwardAssociations || forwardAssociations.length === 0) &&
                            <Typography color={"textSecondary"}>{t("no associations")}</Typography>
                            }

                            <Typography variant="subtitle1" component="h2">{t('backward associations')}</Typography>
                            {backwardAssociations && backwardAssociations.map((entity: ExternalSemanticEntity<SemanticModelRelationship>) =>
                                <AssociationItem
                                    key={entity.id}
                                    relationship={entity}
                                    createsProfile={!semanticModelAggregator.getLocalEntity(entity.id)}
                                    onClick={toggleSelectedResources(entity.id as string, false)}
                                    selected={selectedResources.some(([i, o]) => i === entity.id as string && !o)}
                                    onDetail={() => AssociationToClassDetailDialog.open({iri: entity.id as string, parentIri: "todo", orientation: false})}
                                    orientation={false}
                                    allEntities={currentSurroundings}
                                />
                            )}

                            {(!backwardAssociations || backwardAssociations.length === 0) &&
                            <Typography color={"textSecondary"}>{t("no backward associations")}</Typography>
                            }

                        </>
                    }
                </Grid>
            </Grid>
        </DialogContent>
        <DialogActions>
            <Button onClick={close}>{t("close button")}</Button>
            <Button
                onClick={async () => {
                    const transformedEntities: [string, boolean][] = [];
                    for (const [resource, direction] of selectedResources) {
                        const transformedRelationship = semanticModelAggregator.externalEntityToLocalForSurroundings(
                            forPimClassIri,
                            flatSurroundings.find(e => e.id === resource) as ExternalSemanticEntity<SemanticModelRelationship>,
                            direction,
                            flatSurroundings
                        );
                        transformedEntities.push([transformedRelationship.id, direction]);
                    }
                    selected({
                        resourcesToAdd: transformedEntities,
                        forDataPsmClass: dataPsmClass as DataPsmClass,
                    });
                    close();
                }}
                disabled={selectedResources.length === 0}>
                {t("confirm button")} ({selectedResources.length})
            </Button>
        </DialogActions>

        <AttributeDetailDialog.Component />
        <AssociationToClassDetailDialog.Component />
    </StoreContext.Provider>;
});
