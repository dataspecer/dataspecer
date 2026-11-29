/**
 * This file contains internal vocabulary for use in data-specification-vocabulary
 * package. The vocabulary is provided as 'n3' package IRI so they can be
 * easily used with 'n3'.
 */
import { DataFactory } from "n3";
import type { Qualifier } from "@dataspecer/core-v2/semantic-model/profile/concepts";

const IRI = DataFactory.namedNode;

const RDF_PREFIX = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";

export const RDF = {
  "type": IRI(RDF_PREFIX + "type"),
  "Property": IRI(RDF_PREFIX + "Property"),
};

const RDFS_PREFIX = "http://www.w3.org/2000/01/rdf-schema#";

export const RDFS = {
  "Class": IRI(RDFS_PREFIX + "Class"),
  "isDefinedBy": IRI(RDFS_PREFIX + "isDefinedBy"),
  "label": IRI(RDFS_PREFIX + "label"),
  "domain": IRI(RDFS_PREFIX + "domain"),
  "range": IRI(RDFS_PREFIX + "range"),
};

const DCT_PREFIX = "http://purl.org/dc/terms/";

export const DCT = {
  "Standard": IRI(DCT_PREFIX + "Standard"),
  "isPartOf": IRI(DCT_PREFIX + "isPartOf"),
  "replaces": IRI(DCT_PREFIX + "replaces"),
};

const PROF_PREFIX = "http://www.w3.org/ns/dx/prof/";

export const PROF = {
  "Profile": IRI(PROF_PREFIX + "Profile"),
  "isProfileOf": IRI(PROF_PREFIX + "isProfileOf"),
};

const DSV_PREFIX = "https://w3id.org/dsv#";

export const DSV = {
  "ApplicationProfileV1": IRI(DSV_PREFIX + "ConceptualModel"),
  "ApplicationProfile": IRI(DSV_PREFIX + "ApplicationProfile"),
  "TermProfileV1": IRI(DSV_PREFIX + "Profile"),
  "TermProfile": IRI(DSV_PREFIX + "TermProfile"),
  "ClassProfile": IRI(DSV_PREFIX + "ClassProfile"),
  "class": IRI(DSV_PREFIX + "class"),
  "domain": IRI(DSV_PREFIX + "domain"),
  "model": IRI(DSV_PREFIX + "model"),
  "ObjectPropertyProfile": IRI(DSV_PREFIX + "ObjectPropertyProfile"),
  "DatatypePropertyProfile": IRI(DSV_PREFIX + "DatatypePropertyProfile"),
  "property": IRI(DSV_PREFIX + "property"),
  "range": IRI(DSV_PREFIX + "range"),
  "datatype": IRI(DSV_PREFIX + "datatype"),
  "profileOf": IRI(DSV_PREFIX + "profileOf"),
  "cardinality": IRI(DSV_PREFIX + "cardinality"),
  "reusesPropertyValue": IRI(DSV_PREFIX + "reusesPropertyValue"),
  "PropertyValueReuse": IRI(DSV_PREFIX + "PropertyValueReuse"),
  "reusedProperty": IRI(DSV_PREFIX + "reusedProperty"),
  "reusedAsProperty": IRI(DSV_PREFIX + "reusedAsProperty"),
  "reusedFromResource": IRI(DSV_PREFIX + "reusedFromResource"),
  "ManyToMany": IRI(DSV_PREFIX + "nn"),
  "ManyToOne": IRI(DSV_PREFIX + "n1"),
  "ManyToZero": IRI(DSV_PREFIX + "n0"),
  "OneToManyV1": IRI(DSV_PREFIX + "1n"),
  "OneToOneV1": IRI(DSV_PREFIX + "11"),
  "OneToZero": IRI(DSV_PREFIX + "10"),
  "ZeroToManyV1": IRI(DSV_PREFIX + "0n"),
  "ZeroToOneV1": IRI(DSV_PREFIX + "01"),
  "ZeroToZero": IRI(DSV_PREFIX + "00"),
  "OneToMany": IRI("https://w3id.org/dsv/cardinality#1n"),
  "OneToOne": IRI("https://w3id.org/dsv/cardinality#11"),
  "ZeroToMany": IRI("https://w3id.org/dsv/cardinality#0n"),
  "ZeroToOne": IRI("https://w3id.org/dsv/cardinality#01"),
  "specializationOf": IRI(DSV_PREFIX + "specializes"),
  "classRole": IRI(DSV_PREFIX + "classRole"),
  "requirementLevel": IRI(DSV_PREFIX + "requirementLevel"),
  "externalDocumentation": IRI(DSV_PREFIX + "externalDocumentation"),
  // Controlled vocabulary assignment - placeholders, not yet part of the
  // published dsv namespace, to be swapped once agreed.
  "ControlledVocabularyAssignment": IRI(DSV_PREFIX + "ControlledVocabularyAssignment"),
  "classProfile": IRI(DSV_PREFIX + "classProfile"),
  "controlledVocabulary": IRI(DSV_PREFIX + "controlledVocabulary"),
  "controlledVocabularies": IRI(DSV_PREFIX + "controlledVocabularies"),
  "usageExpectation": IRI(DSV_PREFIX + "usageExpectation"),
  "replaces": IRI(DSV_PREFIX + "replaces"),
};

export const DSV_CV_PREFIX = "https://w3id.org/dsv/cv#";

/**
 * DSV extension for controlled vocabularies.
 */
export const DSV_CV = {
  "Assignment": IRI(DSV_CV_PREFIX + "Assignment"),
  "classProfile": IRI(DSV_CV_PREFIX + "classProfile"),
  "controlledVocabulary": IRI(DSV_CV_PREFIX + "controlledVocabulary"),
  "usageExpectation": IRI(DSV_CV_PREFIX + "usageExpectation"),
};

export const DSV_CLASS_ROLE = {
  "main": "https://w3id.org/dsv/class-role#main",
  "supportive": "https://w3id.org/dsv/class-role#supportive",
};

export const DSV_MANDATORY_LEVEL = {
  "mandatory": "https://w3id.org/dsv/requirement-level#mandatory",
  "optional": "https://w3id.org/dsv/requirement-level#optional",
  "recommended": "https://w3id.org/dsv/requirement-level#recommended",
};

/**
 * The four usage expectation individuals.
 */
export const DSV_USAGE_EXPECTATION: Record<Qualifier, string> = {
  "must": "https://w3id.org/dsv/cv/usage-expectation#must",
  "at-least-one": "https://w3id.org/dsv/cv/usage-expectation#at-least-1",
  "recommended": "https://w3id.org/dsv/cv/usage-expectation#recommended",
  "may": "https://w3id.org/dsv/cv/usage-expectation#may",
};

const DSV_USAGE_EXPECTATION_REVERSE: Record<string, Qualifier> =
  Object.fromEntries(
    Object.entries(DSV_USAGE_EXPECTATION).map(([qualifier, iri]) => [iri, qualifier]),
  ) as Record<string, Qualifier>;

/**
 * @returns The Qualifier for a known usage expectation IRI, or null if
 * the IRI is missing or does not match any of the four known individuals.
 */
export function iriToUsageExpectation(iri: string | null): Qualifier | null {
  if (iri === null) {
    return null;
  }
  return DSV_USAGE_EXPECTATION_REVERSE[iri] ?? null;
}

const OWL_PREFIX = "http://www.w3.org/2002/07/owl#";

export const OWL = {
  "Ontology": IRI(OWL_PREFIX + "Ontology"),
  "DatatypeProperty": IRI(OWL_PREFIX + "DatatypeProperty"),
  "ObjectProperty": IRI(OWL_PREFIX + "ObjectProperty"),
};

const SKOS_PREFIX = "http://www.w3.org/2004/02/skos/core#";

export const SKOS = {
  "prefLabel": IRI(SKOS_PREFIX + "prefLabel"),
  "definition": IRI(SKOS_PREFIX + "definition"),
  "scopeNote": IRI(SKOS_PREFIX + "scopeNote"),
};

const VANN_PREFIX = "http://purl.org/vocab/vann/";

export const VANN = {
  "usageNote": IRI(VANN_PREFIX + "usageNote"),
};

const PAV_PREFIX = "http://purl.org/pav/";

export const PAV = {
  "derivedFrom": IRI(PAV_PREFIX + "derivedFrom"),
};
