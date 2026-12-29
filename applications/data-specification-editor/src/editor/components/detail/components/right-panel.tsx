import { useReadOnly } from "../../helper/read-only-context";
import { ExtendedSemanticModelClass, ExtendedSemanticModelRelationship, ExtendedSemanticModelRelationshipEnd } from "@dataspecer/core-v2/semantic-model/concepts";
import { DataPsmAssociationEnd, DataPsmAttribute, DataPsmClass, DataPsmContainer, DataPsmOr } from "@dataspecer/core/data-psm/model";
import { useFederatedObservableStore } from "@dataspecer/federated-observable-store-react/store";
import {
    Alert,
    Box,
    Card,
    Checkbox,
    Collapse,
    FormControl,
    FormControlLabel,
    Radio, RadioGroup,
    TextField,
    Typography,
} from "@mui/material";
import { deepEqual } from "@dataspecer/utilities";
import React, { memo, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { InfoHelp } from "../../../../components/info-help";
import { useDataPsmAndInterpretedPim } from "../../../hooks/use-data-psm-and-interpreted-pim";
import { useIsSemanticEntityEditable } from "../../../hooks/use-is-semantic-entity-editable";
import { CardContent } from "../../../mui-overrides";
import { SetCardinality, SetCardinalityPsm } from "../../../operations/set-cardinality";
import { SetDataPsmDatatype } from "../../../operations/set-data-psm-datatype";
import { SetDematerialize } from "../../../operations/set-dematerialize";
import { SetExample } from "../../../operations/set-example";
import { SetInstancesHaveIdentity } from "../../../operations/set-inastances-have-identity";
import { SetIsClosed } from "../../../operations/set-is-closed";
import { SetRecommendedControlledVocabularyUsage } from "../../../operations/set-recommended-controlled-vocabulary-usage";
import { SetPimDatatype } from "../../../operations/set-pim-datatype";
import { SetRegex } from "../../../operations/set-regex";
import { SetTechnicalLabel } from "../../../operations/set-technical-label";
import { getControlledVocabularyAssignmentIds } from "../../../utils/controlled-vocabularies";
import { knownDatatypes } from "../../../utils/known-datatypes";
import { ControlledVocabularies } from "./controlled-vocabularies";
import { RecommendedControlledVocabularyUsage } from "./recommended-controlled-vocabulary-usage";
import { Cardinality, CardinalitySelector, cardinalityFromPim, cardinalityFromPsm, defaultCardinality } from "../../helper/cardinality-selector";
import { DatatypeSelector, DatatypeSelectorValueType, getIriFromDatatypeSelectorValue } from "../../helper/datatype-selector";
import { RegexField } from "../../helper/regex-field";
import { useSaveHandler } from "../../helper/save-handler";
import { StringExamplesField } from "../../helper/string-examples-field";
import { DataPsmXmlPropertyExtension } from "@dataspecer/core/data-psm/xml-extension/model";
import { DataPsmJsonPropertyExtension } from "@dataspecer/core/data-psm/json-extension/model";
import { SetXmlIsAttribute } from "../../../operations/set-xml-is-attribute";
import { SetJsonKeyValueForLangString } from "../../../operations/set-json-key-value-for-lang-string";
import { SetEmptyAsComplex } from "../../../operations/set-is-primitive";
import {
    DataPsmXmlBoundingShapeType,
    DataPsmXmlEnvelopeType,
    DataPsmXmlGeometryPropertyType,
    getDataPsmXmlGmlType,
} from "@dataspecer/core/data-psm/xml-extension/model/data-psm-property-extension";
import { SetXmlGmlType } from "@/editor/operations/set-xml-gml-type";

export const RightPanel: React.FC<{ iri: string, close: () => void }> = memo(({iri}) => {
    const store = useFederatedObservableStore();
    const {dataPsmResource: resource, pimResource} = useDataPsmAndInterpretedPim<DataPsmAttribute | DataPsmAssociationEnd | DataPsmClass, ExtendedSemanticModelRelationship | ExtendedSemanticModelClass | null>(iri);
    // pim resource may not exist if the entity has no interpretation

    const isAttribute = DataPsmAttribute.is(resource);
    const isAssociationEnd = DataPsmAssociationEnd.is(resource);
    const isClass = DataPsmClass.is(resource);
    const isContainer = DataPsmContainer.is(resource);
    const isInterpreted = resource.dataPsmInterpretation !== null;
    const isOr = DataPsmOr.is(resource);
    const controlledVocabularyAssignmentIds = getControlledVocabularyAssignmentIds(pimResource);

    const readOnly = useReadOnly();
    const semanticEditable = useIsSemanticEntityEditable(pimResource?.id);
    const pimReadOnly = readOnly || !semanticEditable;

    const [technicalLabel, setTechnicalLabel] = useState<string>("");
    const [regex, setRegex] = useState<string>("");
    const [examples, setExamples] = useState<string[]|null>([]);
    const [datatype, setDatatype] = useState<DatatypeSelectorValueType>("");

    /**
     * The correct end of the relationship that is being edited.
     * For attributes, this is the second end.
     * For associations this depends on the direction of the association.
     */
    let semanticRelationshipEnd: ExtendedSemanticModelRelationshipEnd | null = null;
    let semanticRelationshipEndIndex: number | null = null;
    if (isAttribute) {
        semanticRelationshipEndIndex = 1;
        semanticRelationshipEnd = (pimResource as ExtendedSemanticModelRelationship)?.ends[semanticRelationshipEndIndex] ?? null;
    } else if (isAssociationEnd) {
        semanticRelationshipEndIndex = resource.dataPsmIsReverse === true ? 0 : 1;
        semanticRelationshipEnd = (pimResource as ExtendedSemanticModelRelationship)?.ends[semanticRelationshipEndIndex] ?? null;
    }

    useEffect(() => {
        setTechnicalLabel(resource?.dataPsmTechnicalLabel ?? "");

        if (isAttribute) {
            const datatype = resource?.dataPsmDatatype ?? "";
            const foundDatatype = knownDatatypes.find(type => type.iri === datatype);
            setDatatype(foundDatatype ?? datatype);
        }
    }, [resource, isAttribute]);

    useEffect(() => {
        const entity = semanticRelationshipEnd ?? pimResource as ExtendedSemanticModelClass;
        if ((isAttribute || isClass) && entity && isInterpreted) {
            setRegex(entity!.regex ?? "");
            setExamples(entity!.example ?? null);
        }
    }, [semanticRelationshipEnd, pimResource, isAttribute, isClass]);

    const {t} = useTranslation("detail");

    useSaveHandler(
        resource !== null && (resource.dataPsmTechnicalLabel ?? "") !== technicalLabel,
        useCallback(async () => resource && await store.executeComplexOperation(new SetTechnicalLabel(resource.iri as string, technicalLabel)), [resource, store, technicalLabel]),
    );

    const [datatypeLangsText, setDatatypeLangsText] = useState<string>("");
    const setDatatypeLangs = (langs: string[]) => {
        setDatatypeLangsText(langs.join(","));
    }
    const datatypeLangsArray = useMemo(() => datatypeLangsText.split(",").map(lang => lang.trim()).filter(lang => lang.length > 0), [datatypeLangsText]);
    useEffect(() => {
        if (isAttribute) {
            const attr = semanticRelationshipEnd;
            if (attr?.concept === "https://ofn.gov.cz/zdroj/základní-datové-typy/2020-07-01/text") {
                setDatatypeLangs((attr?.languageStringRequiredLanguages ?? []));
            }
        }
    }, [semanticRelationshipEnd, isAttribute]);

    const isLanguageStringDatatype = isAttribute && getIriFromDatatypeSelectorValue(datatype) === "https://ofn.gov.cz/zdroj/základní-datové-typy/2020-07-01/text";
    useSaveHandler(
        resource !== null &&
        isAttribute &&
        (resource.dataPsmDatatype !== getIriFromDatatypeSelectorValue(datatype) ||
        (
            !pimReadOnly && isLanguageStringDatatype &&
            new Set(semanticRelationshipEnd.languageStringRequiredLanguages ?? []).symmetricDifference(new Set(datatypeLangsArray)).size > 0
        )
        ),
        useCallback(async () => {
            if (resource) {
                await store.executeComplexOperation(new SetDataPsmDatatype(resource.iri as string, getIriFromDatatypeSelectorValue(datatype)));
                // Todo: let user choose where to set the datatype
                if (pimResource && !pimReadOnly) {
                    await store.executeComplexOperation(new SetPimDatatype(pimResource.id as string, getIriFromDatatypeSelectorValue(datatype), datatypeLangsArray));
                }
            }
        }, [resource, store, datatype, pimResource, datatypeLangsArray, pimReadOnly]),
    );

    // region json key value for lang string
    const jsonKeyValueForLangStringAvailable = isAttribute && (getIriFromDatatypeSelectorValue(datatype) === "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString");
    const dataPsmJsonPropertyExtension = isAttribute ? DataPsmJsonPropertyExtension.getExtensionData(resource as DataPsmAttribute) : null;
    const [jsonKeyValueForLangString, setJsonKeyValueForLangString] = useState<boolean>(dataPsmJsonPropertyExtension?.useKeyValueForLangString ?? false);
    useEffect(() => {
        if (isAttribute) {
            setJsonKeyValueForLangString(dataPsmJsonPropertyExtension?.useKeyValueForLangString ?? false);
        }
    }, [resource, isAttribute, dataPsmJsonPropertyExtension?.useKeyValueForLangString ?? false]);
    useSaveHandler(
        jsonKeyValueForLangStringAvailable && jsonKeyValueForLangString !== dataPsmJsonPropertyExtension?.useKeyValueForLangString,
        async () => resource && await store.executeComplexOperation(new SetJsonKeyValueForLangString(resource.iri as string, jsonKeyValueForLangString)),
    );
    // endregion json key value for lang string

    // region association end dematerialization

    const [isAssociationDematerialized, setIsAssociationDematerialized] = useState<boolean>(false);

    useEffect(() => {
        if (isAssociationEnd) {
            setIsAssociationDematerialized(!!(resource as DataPsmAssociationEnd).dataPsmIsDematerialize);
        }
    }, [resource, isAssociationEnd]);

    useSaveHandler(
        isAssociationEnd && isAssociationDematerialized !== !!(resource as DataPsmAssociationEnd).dataPsmIsDematerialize,
        useCallback(
            async () => resource && await store.executeComplexOperation(new SetDematerialize(resource.iri as string, isAssociationDematerialized)),
            [resource, store, isAssociationDematerialized]
        ),
    );

    // endregion association end dematerialization

    // region regex and examples

    const isStringDatatype = isAttribute && [
        "http://www.w3.org/2001/XMLSchema#string",
        "http://www.w3.org/2001/XMLSchema#anyURI"
    ].includes(getIriFromDatatypeSelectorValue(datatype));

    let currentRegex = null;
    let currentExamples = null;
    if ((isStringDatatype || isClass) && isInterpreted) {
        if (isClass) {
            currentRegex = (pimResource as ExtendedSemanticModelClass)?.regex ?? null;
            currentExamples = (pimResource as ExtendedSemanticModelClass)?.example ?? null;
        } else if (isAttribute) {
            currentRegex = semanticRelationshipEnd.regex ?? null;
            currentExamples = semanticRelationshipEnd.example ?? null;
        }
    }

    const normalizedRegex = regex === "" ? null : regex;
    useSaveHandler(
        !pimReadOnly && ((isStringDatatype || isClass) && isInterpreted) && normalizedRegex !== currentRegex,
        useCallback(async () => {
            await store.executeComplexOperation(new SetRegex(pimResource?.id as string, normalizedRegex));
        }, [normalizedRegex, pimResource?.id, store])
    );

    const normalizedExamples = examples === null || examples.length === 0 ? null : examples;
    useSaveHandler(
        !pimReadOnly && ((isStringDatatype || isClass) && isInterpreted) && !deepEqual(normalizedExamples, currentExamples),
        useCallback(async () => {
            await store.executeComplexOperation(new SetExample(pimResource?.id as string, normalizedExamples));
        }, [normalizedExamples, pimResource?.id, store])
    );

    // endregion regex and examples

    const [psmCardinality, setPsmCardinality] = useState<Cardinality | null>(null);
    const [semanticCardinality, setSemanticCardinality] = useState<Cardinality>(defaultCardinality);
    const usesSemanticCardinality = (isAttribute || isAssociationEnd) && isInterpreted;

    const effectiveCardinality = psmCardinality ?? semanticCardinality ?? defaultCardinality;

    const storedPsmCardinality = (isAttribute || isAssociationEnd || isContainer) ? (isInterpreted ? cardinalityFromPsm(resource as DataPsmAttribute | DataPsmAssociationEnd) : (cardinalityFromPsm(resource as DataPsmAttribute | DataPsmAssociationEnd) ?? defaultCardinality)) : defaultCardinality;

    useEffect(() => {
        if (isAttribute || isAssociationEnd || isContainer) {
            if (isInterpreted) {
                setSemanticCardinality(cardinalityFromPim(semanticRelationshipEnd));
                setPsmCardinality(cardinalityFromPsm(resource as DataPsmAttribute | DataPsmAssociationEnd));
            } else {
                setPsmCardinality(storedPsmCardinality);
            }
        }
    }, [semanticRelationshipEnd, isAttribute, isAssociationEnd, isInterpreted]);

    const saveCardinalityPim =
        async () => (isAttribute || isAssociationEnd) && pimResource && await store.executeComplexOperation(new SetCardinality(pimResource.id as string, semanticRelationshipEndIndex, semanticCardinality.cardinalityMin, semanticCardinality.cardinalityMax));
    const saveCardinalityPsm =
        async () => (isAttribute || isAssociationEnd || isContainer) && resource && await store.executeComplexOperation(new SetCardinalityPsm(resource.iri as string, psmCardinality));

    useSaveHandler(!pimReadOnly && usesSemanticCardinality && !deepEqual(semanticCardinality, cardinalityFromPim(semanticRelationshipEnd)), saveCardinalityPim);
    useSaveHandler((isAttribute || isAssociationEnd || isContainer) && !deepEqual(psmCardinality, storedPsmCardinality), saveCardinalityPsm);

    // region xml is attribute

    const currentXmlIsAttribute = DataPsmXmlPropertyExtension.getExtensionData(resource).isAttribute;
    const [xmlIsAttribute, setXmlIsAttribute] = useState<boolean>(currentXmlIsAttribute);
    useEffect(() => setXmlIsAttribute(currentXmlIsAttribute), [currentXmlIsAttribute]);
    useSaveHandler(
        xmlIsAttribute !== currentXmlIsAttribute,
        useCallback(
            async () => resource && await store.executeComplexOperation(new SetXmlIsAttribute(resource.iri as string, xmlIsAttribute)),
            [resource, store, xmlIsAttribute]
        ),
    );

    // endregion xml is attribute

    // region xml gml type

    const xmlGmlTypeIsRelevant = isAttribute && getIriFromDatatypeSelectorValue(datatype) === "http://www.opengis.net/ont/geosparql#gmlLiteral";
    const currentGmlType = DataPsmXmlPropertyExtension.getExtensionData(resource).gmlType;
    const [xmlGmlType, setXmlGmlType] = useState(getDataPsmXmlGmlType(currentGmlType));
    useEffect(() => setXmlGmlType(getDataPsmXmlGmlType(currentGmlType)), [currentGmlType]);
    useSaveHandler(
        xmlGmlType !== getDataPsmXmlGmlType(currentGmlType),
        useCallback(
            () => resource && store.executeComplexOperation(new SetXmlGmlType(resource.iri as string, xmlGmlType as string)),
            [resource, store, xmlGmlType]
        ),
    );

    // endregion xml gml type

    // region class is closed

    const [isClassClosed, setIsClassClosed] = useState<boolean | null>(null);
    let isSourceClassClosed: boolean | null = null;
    if (isClass) {
        isSourceClassClosed = (resource as unknown as DataPsmClass).dataPsmIsClosed ?? null;
    }

    useEffect(() => {
        if (isClass) {
            setIsClassClosed(isSourceClassClosed);
        }
    }, [isSourceClassClosed, isClass]);

    useSaveHandler(
        isClass && isSourceClassClosed !== isClassClosed,
        useCallback(
            async () => resource && await store.executeComplexOperation(new SetIsClosed(resource.iri as string, isClassClosed)),
            [resource, store, isClassClosed]
        ),
    );

    // endregion class is closed

    // region instances have identity

    const [instancesHaveIdentity, setInstancesHaveIdentity] = useState<"ALWAYS" | "OPTIONAL" | "NEVER" | undefined>(undefined);
    const currentInstancesHaveIdentity = (resource as DataPsmClass).instancesHaveIdentity;
    useEffect(() => {
        if (isClass) {
            setInstancesHaveIdentity(currentInstancesHaveIdentity);
        }
    }, [isClass, resource, currentInstancesHaveIdentity]);

    useSaveHandler(
        isClass && currentInstancesHaveIdentity !== instancesHaveIdentity,
        useCallback(
            async () => resource && await store.executeComplexOperation(new SetInstancesHaveIdentity(resource.iri as string, instancesHaveIdentity)),
            [resource, store, instancesHaveIdentity]
        )
    );

    // endregion instances have identity

    // region recommended controlled vocabulary usage

    const sourceRecommendedUsage = {
        requireValue: (resource as DataPsmClass).requireRecommendedControlledVocabularyValue ?? null,
        restrictValues: (resource as DataPsmClass).restrictToRecommendedControlledVocabulary ?? null,
    };
    const [recommendedUsage, setRecommendedUsage] = useState(sourceRecommendedUsage);
    useEffect(() => {
        if (isClass) {
            setRecommendedUsage({
                requireValue: sourceRecommendedUsage.requireValue,
                restrictValues: sourceRecommendedUsage.restrictValues,
            });
        }
    }, [isClass, resource, sourceRecommendedUsage.requireValue, sourceRecommendedUsage.restrictValues]);

    useSaveHandler(
        isClass && !deepEqual(sourceRecommendedUsage, recommendedUsage),
        useCallback(
            async () => resource && await store.executeComplexOperation(new SetRecommendedControlledVocabularyUsage(
                resource.iri as string, recommendedUsage.requireValue, recommendedUsage.restrictValues)),
            [resource, store, recommendedUsage]
        )
    );

    // endregion recommended controlled vocabulary usage

    // region empty as complex
    const [emptyAsComplex, setEmptyAsComplex] = useState<boolean>(false);
    const currentEmptyAsComplex = isClass && resource.dataPsmEmptyAsComplex === true;
    useEffect(() => setEmptyAsComplex(currentEmptyAsComplex), [isClass, resource, currentEmptyAsComplex]);
    useSaveHandler(
        isClass && emptyAsComplex !== currentEmptyAsComplex,
        async () => resource && await store.executeComplexOperation(new SetEmptyAsComplex(iri, emptyAsComplex))
    );
    // endregion empty as complex

    return <>
        {(isClass || isAttribute || isAssociationEnd || isOr) &&
            <Box sx={{mb: 3}}>
                <Typography variant="subtitle1" component="h2">
                    {t('label technical label')}
                </Typography>
                <TextField
                    autoFocus
                    disabled={readOnly}
                    margin="dense"
                    //label={t('label technical label')}
                    hiddenLabel
                    fullWidth
                    variant="filled"
                    value={technicalLabel}
                    onChange={event => setTechnicalLabel(event.target.value)}
                /* onKeyDown={event => {
                        if (event.key === "Enter") {
                            event.preventDefault();
                            onConfirm().then();
                        }
                    }}*/
                />
            </Box>
        }

        {isClass &&
            <Box sx={{mb: 3}}>
                <Typography variant="subtitle1" component="h2">
                    {t('empty as complex.title')} <InfoHelp text={t('empty as complex.help')} />
                </Typography>

                <FormControlLabel
                    control={<Checkbox disabled={readOnly} checked={!emptyAsComplex} onChange={e => setEmptyAsComplex(!e.target.checked)} />}
                    label={t('empty as complex.checkbox')}
                />
            </Box>
        }

        {isClass && controlledVocabularyAssignmentIds.length > 0 &&
            <Box sx={{mb: 3}}>
                <Typography variant="subtitle1" component="h2">
                    {t('controlled vocabularies.title')} <InfoHelp text={t('controlled vocabularies.help')} />
                </Typography>

                <ControlledVocabularies classProfileId={pimResource!.id} assignmentIds={controlledVocabularyAssignmentIds} />

                <RecommendedControlledVocabularyUsage disabled={readOnly} value={recommendedUsage} onChange={setRecommendedUsage} />
            </Box>
        }

        {isAttribute && <>
            <Box sx={{mb: 3}}>
                <Typography variant="subtitle1" component="h2">
                    {t('title data type')}
                </Typography>

                <DatatypeSelector disabled={readOnly} value={datatype} onChange={setDatatype} options={knownDatatypes}/>
                {isLanguageStringDatatype &&
                    <TextField
                        margin="dense"
                        label="Required languages"
                        disabled={pimReadOnly}
                        fullWidth
                        variant="filled"
                        value={datatypeLangsText}
                        onChange={e => setDatatypeLangsText(e.target.value)}
                        helperText={<>Comma separated list of languages, for example <code>cs,en</code></>}
                    />
                }
                {/* This handles langString different representation in JSON Schema */}
                <Collapse in={jsonKeyValueForLangStringAvailable}>
                    <FormControlLabel
                        control={<Checkbox disabled={readOnly}
                            checked={jsonKeyValueForLangString}
                            onChange={event => setJsonKeyValueForLangString(event.target.checked)}
                        />}
                        label={t('json.use key value for lang string')}
                    />
                </Collapse>
            </Box>
        </>}

        {xmlGmlTypeIsRelevant && <Box sx={{mb: 3}}>
            <Typography variant="subtitle1" component="h2">
                {t('mapping to xml type.title')}
            </Typography>

            <FormControl component="fieldset" sx={{mt: 1}}>
                <RadioGroup value={xmlGmlType} onChange={(_, value) => setXmlGmlType(value as ReturnType<typeof getDataPsmXmlGmlType>)}>
                    <FormControlLabel
                        value={DataPsmXmlBoundingShapeType}
                        control={<Radio disabled={readOnly} />}
                        label={
                            <Box>
                                <Typography variant="body1">gml:BoundingShapeType</Typography>
                                <Typography variant="body2" color="text.secondary">
                                    {t('mapping to xml type.gml:BoundingShapeType')}
                                </Typography>
                            </Box>
                        }
                    />
                    <FormControlLabel
                        value={DataPsmXmlEnvelopeType}
                        control={<Radio disabled={readOnly} />}
                        label={
                            <Box>
                                <Typography variant="body1">gml:EnvelopeType</Typography>
                                <Typography variant="body2" color="text.secondary">
                                    {t('mapping to xml type.gml:EnvelopeType')}
                                </Typography>
                            </Box>
                        }
                    />
                    <FormControlLabel
                        value={DataPsmXmlGeometryPropertyType}
                        control={<Radio disabled={readOnly} />}
                        label={
                            <Box>
                                <Typography variant="body1">gml:GeometryPropertyType</Typography>
                                <Typography variant="body2" color="text.secondary">
                                    {t('mapping to xml type.gml:GeometryPropertyType')}
                                </Typography>
                            </Box>
                        }
                    />
                </RadioGroup>
            </FormControl>
        </Box>}

        {isClass && <>
             <Typography variant="subtitle1" component="h2">
                {t('instancesHaveIdentity.title')} <InfoHelp text={t('iri parameters help')} />
            </Typography>
            <RadioGroup
                row
                value={instancesHaveIdentity ?? "DEFAULT"}
                onChange={el => setInstancesHaveIdentity(el.target.value === "DEFAULT" ? undefined : el.target.value as "ALWAYS" | "OPTIONAL" | "NEVER" | undefined)}
            >
                <FormControlLabel value="ALWAYS" control={<Radio disabled={readOnly} />} label={t('instancesHaveIdentity.value.always')} />
                <FormControlLabel value="OPTIONAL" control={<Radio disabled={readOnly} />} label={t('instancesHaveIdentity.value.optional')} />
                <FormControlLabel value="NEVER" control={<Radio disabled={readOnly} />} label={t('instancesHaveIdentity.value.never')} />
                <FormControlLabel value="DEFAULT" control={<Radio disabled={readOnly} />} label={t('instancesHaveIdentity.value.default')} />
            </RadioGroup>
        </>}

        {isContainer && <>
            <Box sx={{mb: 3}}>
                <Typography variant="subtitle1" component="h2">
                    {t('title cardinality')}
                </Typography>

                {psmCardinality && <CardinalitySelector disabled={readOnly} value={psmCardinality} onChange={setPsmCardinality} />}
            </Box>
        </>}

        {(!isClass || (isClass && instancesHaveIdentity !== "NEVER")) &&
         <>
            {(isStringDatatype || isClass) &&
                <RegexField disabled={pimReadOnly} value={regex} onChange={setRegex} forIri={isClass} />
            }

            {(isAttribute || isAssociationEnd) &&
                <Box sx={{mb: 3}}>
                    <Typography variant="subtitle1" component="h2">
                        {t('title cardinality')}
                    </Typography>

                    <CardinalitySelector disabled={readOnly} value={psmCardinality} onChange={setPsmCardinality} inherit={usesSemanticCardinality} />

                    {usesSemanticCardinality && <Card sx={{background: "#00000020"}}><CardContent>
                        <Typography variant="subtitle1" component="h2">
                            {t('title cardinality semantic')}
                        </Typography>

                        <CardinalitySelector value={semanticCardinality} onChange={setSemanticCardinality} disabled={pimReadOnly} color="default" />
                    </CardContent></Card>}

                </Box>
            }

            {(isAttribute || isAssociationEnd) &&
                <Box sx={{mb: 3}}>
                    <Typography variant="subtitle1" component="h2">
                        {t('title xml attribute')}
                    </Typography>

                    <FormControlLabel control={<Checkbox disabled={readOnly} checked={xmlIsAttribute} onChange={e => setXmlIsAttribute(e.target.checked)} />} label={t('title checkbox xml attribute')} />
                </Box>
            }

            {isAssociationEnd &&
                <Box sx={{mb: 3}}>
                    <Typography variant="subtitle1" component="h2">
                      {t('dematerialization.title')}
                    </Typography>

                    <Alert severity="info">{t('dematerialization.help')}</Alert>
                    <Alert severity={
                        isClassClosed ? (
                            (effectiveCardinality?.cardinalityMax ?? 2) > 1 ? "error" : "success"
                        ): "info"
                    }>{t('dematerialization.cardinality restriction')}</Alert>

                    {/* "Set dematerialized" checkbox */}
                    <FormControlLabel
                        control={<Checkbox disabled={readOnly}
                            checked={isAssociationDematerialized}
                            onChange={event => setIsAssociationDematerialized(event.target.checked)}
                        />}
                        label={t('dematerialization.checkbox') as string}
                    />
              </Box>
            }

            {(isStringDatatype || isClass) &&
                <StringExamplesField value={examples} onChange={setExamples} disabled={pimReadOnly} regex={regex} />
            }

         </>
        }


        {isClass && <FormControl>
            <Typography variant="subtitle1" component="h2">
                {t('class-closed.title')} <InfoHelp text={t('class-closed.help')} />
            </Typography>
            <RadioGroup
                row
                value={isClassClosed === true ? "true" : isClassClosed === false ? "false" : "null"}
                onChange={el => setIsClassClosed(el.target.value === "true" ? true : el.target.value === "false" ? false : null)}
            >
                <FormControlLabel value="true" control={<Radio disabled={readOnly} />} label={t('class-closed.yes')} />
                <FormControlLabel value="false" control={<Radio disabled={readOnly} />} label={t('class-closed.no')} />
                <FormControlLabel value="null" control={<Radio disabled={readOnly} />} label={t('class-closed.implicit')} />
            </RadioGroup>
        </FormControl>}
    </>
});
