import { expect, test } from "vitest";

import { rdfToDsv } from "./rdf-to-dsv.ts";
import { dsvToRdf } from "./dsv-to-rdf.ts";
import { Cardinality, ClassRole, ApplicationProfile, RequirementLevel } from "./dsv-model.ts";
import { createDefaultApplicationProfileBuilder } from "./default-dsv-model-builder.ts";
import { conceptualModelToEntityListContainer } from "./dsv-to-entity-model.ts";
import { DataTypeURIs, isPrimitiveType } from "@dataspecer/core-v2/semantic-model/datatypes";
import { isSemanticModelClass, isSemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/concepts";
import type { Qualifier } from "@dataspecer/core-v2/semantic-model/profile/concepts";
import { DSV_USAGE_EXPECTATION } from "./vocabulary.ts";
import { parseControlledVocabularyCatalog, type ControlledVocabulary } from "@dataspecer/controlled-vocabulary-model";
import * as N3 from "n3";

test("Round-trips every Cardinality, ClassRole, and RequirementLevel value through RDF.", async () => {

  const cardinalities = Object.values(Cardinality);
  const classRoles = [ClassRole.undefined, ClassRole.main, ClassRole.supportive];
  const requirementLevels = [
    RequirementLevel.undefined,
    RequirementLevel.mandatory,
    RequirementLevel.optional,
    RequirementLevel.recommended,
  ];

  const builder = createDefaultApplicationProfileBuilder({ iri: "http://example.com/model" });
  const domain = builder.classProfile({
    iri: "http://example.com/domain",
    classRole: ClassRole.main,
  });
  classRoles.forEach((classRole, index) => {
    builder.classProfile({ iri: `http://example.com/class-${index}`, classRole });
  });
  cardinalities.forEach((cardinality, cardinalityIndex) => {
    requirementLevels.forEach((requirementLevel, requirementLevelIndex) => {
      builder.objectProperty({
        iri: `http://example.com/property-${cardinalityIndex}-${requirementLevelIndex}`,
        domainIri: domain.identifier,
        cardinality,
        requirementLevel,
        rangeClassIri: [domain.identifier],
      });
    });
  });

  const model = builder.build();

  const rdf = await dsvToRdf(model, {});
  const parsedModels = await rdfToDsv(rdf);
  expect(parsedModels).toHaveLength(1);
  expect(parsedModels[0]).toStrictEqual(model);
});

test.each([
  {
    predicates: "dsv:range :range1, :range2;",
    expected: ["http://example.com/range1", "http://example.com/range2"],
  },
  {
    predicates: "dsv:objectPropertyRange :legacyRange;",
    expected: ["http://example.com/legacyRange"],
  },
  {
    predicates: "dsv:objectPropertyRange :legacyRange; dsv:range :range1, :range2;",
    expected: ["http://example.com/range1", "http://example.com/range2"],
  },
  {
    predicates: 'dsv:range "invalid range"; dsv:objectPropertyRange :legacyRange;',
    expected: [],
  },
  { predicates: "", expected: [] },
])("#1524: Reads object property ranges with legacy fallback: $predicates", async ({ predicates, expected }) => {
  const rdf = `@prefix : <http://example.com/>.
@prefix dct: <http://purl.org/dc/terms/>.
@prefix dsv: <https://w3id.org/dsv#>.

:model a dsv:ApplicationProfile.
:property a dsv:ObjectPropertyProfile;
    dct:isPartOf :model;
    ${predicates}
    dsv:domain :domain.
`;

  const models = await rdfToDsv(rdf);
  expect(models[0]?.objectPropertyProfiles[0]?.rangeClassIri).toStrictEqual(expected);
});

test.each([
  {
    predicates: "dsv:datatype xsd:string, xsd:integer;",
    expected: ["http://www.w3.org/2001/XMLSchema#string", "http://www.w3.org/2001/XMLSchema#integer"],
  },
  {
    predicates: "dsv:datatypePropertyRange xsd:boolean;",
    expected: ["http://www.w3.org/2001/XMLSchema#boolean"],
  },
  {
    predicates: "dsv:datatypePropertyRange xsd:boolean; dsv:datatype xsd:string, xsd:integer;",
    expected: ["http://www.w3.org/2001/XMLSchema#string", "http://www.w3.org/2001/XMLSchema#integer"],
  },
  {
    predicates: 'dsv:datatype "invalid datatype"; dsv:datatypePropertyRange xsd:boolean;',
    expected: [],
  },
  { predicates: "", expected: [] },
])("#1524: Reads datatypes with legacy fallback and exports the standard predicate: $predicates", async ({ predicates, expected }) => {
  const rdf = `@prefix : <http://example.com/>.
@prefix dct: <http://purl.org/dc/terms/>.
@prefix dsv: <https://w3id.org/dsv#>.
@prefix xsd: <http://www.w3.org/2001/XMLSchema#>.

:model a dsv:ApplicationProfile.
:property a dsv:DatatypePropertyProfile;
    dct:isPartOf :model;
    ${predicates}
    dsv:domain :domain.
`;

  const models = await rdfToDsv(rdf);
  expect(models[0]?.datatypePropertyProfiles[0]?.rangeDataTypeIri).toStrictEqual(expected);

  const exportedRdf = await dsvToRdf(models[0]!, {});
  const store = new N3.Store(new N3.Parser().parse(exportedRdf));
  expect(store.getObjects("http://example.com/property", "https://w3id.org/dsv#datatype", null)
    .map(object => object.value)).toStrictEqual(expected);
  expect(store.getQuads(null, "https://w3id.org/dsv#datatypePropertyRange", null, null)).toHaveLength(0);
});

test("Embeds a DCAT catalog of controlled vocabularies in the output when given some, and it round-trips.", async () => {
  const model = createDefaultApplicationProfileBuilder({ iri: "http://example.com/model" }).build();
  const catalogIri = "http://example.com/model/controlled-vocabulary-catalog";
  const vocabulary: ControlledVocabulary = {
    id: "voc-1", type: ["controlled-vocabulary"],
    title: { en: "Dublin Core" }, pattern: null, references: "http://purl.org/dc/terms/",
    conformsToSkos: true,
    documentation: "https://www.dublincore.org/terms/",
    distribution: { downloadUrl: "https://www.dublincore.org/terms.rdf", accessUrl: "https://www.dublincore.org/terms.rdf" },
    iri: null,
  };

  const rdf = await dsvToRdf(model, {
    controlledVocabularies: [vocabulary],
    controlledVocabularyCatalogIri: catalogIri,
  });

  expect(rdf).toContain("dcat:Catalog");
  expect(rdf).toContain("@prefix dcat:");
  expect(rdf).toContain("@prefix sh:");

  const quads = new N3.Parser().parse(rdf);
  const parsedVocabularies = parseControlledVocabularyCatalog(quads);
  expect(parsedVocabularies).toHaveLength(1);
  expect(parsedVocabularies[0]!.title).toStrictEqual(vocabulary.title);
  expect(parsedVocabularies[0]!.references).toBe(vocabulary.references);
  expect(parsedVocabularies[0]!.conformsToSkos).toBe(true);
});

test("Writes no catalog and no dcat/sh prefixes when there are no controlled vocabularies to embed.", async () => {
  const model = createDefaultApplicationProfileBuilder({ iri: "http://example.com/model" }).build();

  const rdf = await dsvToRdf(model, {});

  expect(rdf).not.toContain("dcat:Catalog");
  expect(rdf).not.toContain("@prefix dcat:");
  expect(rdf).not.toContain("@prefix sh:");
});

test("Regression test.", async () => {

  const inputRdf = `@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>.
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#>.
@prefix dct: <http://purl.org/dc/terms/>.
@prefix dsv: <https://w3id.org/dsv#>.
@prefix owl: <http://www.w3.org/2002/07/owl#>.
@prefix skos: <http://www.w3.org/2004/02/skos/core#>.
@prefix vann: <http://purl.org/vocab/vann/>.
@prefix cardinality: <https://w3id.org/dsv/cardinality#>.
@prefix requirement: <https://w3id.org/dsv/requirement-level#>.
@prefix role: <https://w3id.org/dsv/class-role#>.
@prefix prof: <http://www.w3.org/ns/dx/prof/>.
@prefix : <http://dcat-ap-cz/model>.


<http://dcat-ap-cz/model> a prof:Profile, dsv:ApplicationProfile.

<https://dcat-ap/#Dataset> dct:isPartOf <http://dcat-ap-cz/model>;
    a dsv:TermProfile;
    dsv:reusesPropertyValue [
  a dsv:PropertyValueReuse;
  dsv:reusedProperty skos:prefLabel;
  dsv:reusedFromResource <http://www.w3.org/ns/dcat#Dataset>
], [
  a dsv:PropertyValueReuse;
  dsv:reusedProperty skos:scopeNote;
  dsv:reusedFromResource <http://www.w3.org/ns/dcat#Dataset>
];
    dsv:externalDocumentation <http://documentation>;
    a dsv:ClassProfile;
    dsv:class <http://www.w3.org/ns/dcat#Dataset>;
    dsv:classRole role:main.

<http://www.w3.org/ns/dcat#distribution-profile> dsv:domain <https://dcat-ap/#Dataset>;
    dct:isPartOf <http://dcat-ap-cz/model>;
    a dsv:TermProfile;
    dsv:reusesPropertyValue [
  a dsv:PropertyValueReuse;
  dsv:reusedProperty skos:prefLabel;
  dsv:reusedFromResource <http://dcat-ap/ns/dcat#Distribution>
], [
  a dsv:PropertyValueReuse;
  dsv:reusedProperty skos:scopeNote;
  dsv:reusedFromResource <http://dcat-ap/ns/dcat#Distribution>
];
    dsv:cardinality cardinality:0n;
    dsv:property <http://www.w3.org/ns/dcat#distribution>;
    a dsv:ObjectPropertyProfile;
    dsv:objectPropertyRange <http://dcat-ap/ns/dcat#Distribution>.

<https://dcat-ap-cz/#Dataset> dct:isPartOf <http://dcat-ap-cz/model>;
    a dsv:TermProfile;
    dsv:profileOf <https://dcat-ap/#Dataset>;
    a dsv:ClassProfile;
    dsv:classRole role:main.

<http://dcat-ap/ns/dcat#Distribution> dct:isPartOf <http://dcat-ap-cz/model>;
    a dsv:TermProfile, dsv:ClassProfile;
    dsv:class <http://www.w3.org/ns/dcat#Distribution>;
    dsv:classRole role:supportive.
`;

  // Grab the first model.
  const actualModels = await rdfToDsv(inputRdf);
  expect(actualModels.length).toBe(1);

  const expectedModel: ApplicationProfile = {
    "iri": "http://dcat-ap-cz/model",
    "externalDocumentationUrl": null,
    "classProfiles": [{
      "iri": "https://dcat-ap/#Dataset",
      "prefLabel": {},
      "definition": {},
      "usageNote": {},
      "profileOfIri": [],
      "type": ["class-profile"],
      "profiledClassIri": ["http://www.w3.org/ns/dcat#Dataset"],
      "reusesPropertyValue": [{
        "reusedPropertyIri": "http://www.w3.org/2004/02/skos/core#prefLabel",
        "reusedAsPropertyIri": "http://www.w3.org/2004/02/skos/core#prefLabel",
        "propertyReusedFromResourceIri": "http://www.w3.org/ns/dcat#Dataset",
      }, {
        "reusedPropertyIri": "http://www.w3.org/2004/02/skos/core#scopeNote",
        "reusedAsPropertyIri": "http://www.w3.org/2004/02/skos/core#scopeNote",
        "propertyReusedFromResourceIri": "http://www.w3.org/ns/dcat#Dataset",
      }],
      "externalDocumentationUrl": "http://documentation",
      "classRole": ClassRole.main,
      "specializationOfIri": [],
      "controlledVocabularyAssignments": [],
    }, {
      "iri": "https://dcat-ap-cz/#Dataset",
      "prefLabel": {},
      "definition": {},
      "usageNote": {},
      "profileOfIri": ["https://dcat-ap/#Dataset"],
      "type": ["class-profile"],
      "profiledClassIri": [],
      "reusesPropertyValue": [],
      "specializationOfIri": [],
      "externalDocumentationUrl": null,
      "classRole": ClassRole.main,
      "controlledVocabularyAssignments": [],
    }, {
      "iri": "http://dcat-ap/ns/dcat#Distribution",
      "prefLabel": {},
      "definition": {},
      "usageNote": {},
      "profileOfIri": [],
      "type": ["class-profile"],
      "profiledClassIri": ["http://www.w3.org/ns/dcat#Distribution"],
      "reusesPropertyValue": [],
      "specializationOfIri": [],
      "externalDocumentationUrl": null,
      "classRole": ClassRole.supportive,
      "controlledVocabularyAssignments": [],
    }],
    "datatypePropertyProfiles": [],
    "objectPropertyProfiles": [{
      "iri": "http://www.w3.org/ns/dcat#distribution-profile",
      "cardinality": Cardinality.ZeroToMany,
      "prefLabel": {},
      "definition": {},
      "usageNote": {},
      "profileOfIri": [],
      "profiledPropertyIri": ["http://www.w3.org/ns/dcat#distribution"],
      "type": ["object-property-profile"],
      "rangeClassIri": [
        "http://dcat-ap/ns/dcat#Distribution"
      ],
      "reusesPropertyValue": [{
        "reusedPropertyIri": "http://www.w3.org/2004/02/skos/core#prefLabel",
        "reusedAsPropertyIri": "http://www.w3.org/2004/02/skos/core#prefLabel",
        "propertyReusedFromResourceIri": "http://dcat-ap/ns/dcat#Distribution",
      }, {
        "reusedPropertyIri": "http://www.w3.org/2004/02/skos/core#scopeNote",
        "reusedAsPropertyIri": "http://www.w3.org/2004/02/skos/core#scopeNote",
        "propertyReusedFromResourceIri": "http://dcat-ap/ns/dcat#Distribution",
      }],
      "specializationOfIri": [],
      "externalDocumentationUrl": null,
      "requirementLevel": RequirementLevel.undefined,
      "domainIri": "https://dcat-ap/#Dataset",
    }],
  };

  expect(actualModels[0]).toStrictEqual(expectedModel);
});

test("Issue #1238", async () => {
  const inputRdf = `@prefix dct: <http://purl.org/dc/terms/>.
@prefix dsv: <https://w3id.org/dsv#>.
@prefix prof: <http://www.w3.org/ns/dx/prof/>.
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#>.
@prefix skos: <http://www.w3.org/2004/02/skos/core#>.

<https://example.com/profile> a prof:Profile, dsv:ApplicationProfile.

<https://example.com/profile#Dataset>
  a dsv:TermProfile, dsv:ClassProfile;
  dct:isPartOf <https://example.com/profile>;
  dsv:class <http://www.w3.org/ns/dcat#Dataset>;
  dsv:reusesPropertyValue [
    a dsv:PropertyValueReuse;
    dsv:reusedProperty rdfs:label;
    dsv:reusedAsProperty skos:prefLabel;
    dsv:reusedFromResource <http://www.w3.org/ns/dcat#Dataset>
  ], [
    a dsv:PropertyValueReuse;
    dsv:reusedProperty rdfs:comment;
    dsv:reusedAsProperty skos:definition;
    dsv:reusedFromResource <http://www.w3.org/ns/dcat#Dataset>
  ].`;

  const actual = await rdfToDsv(inputRdf);
  expect(actual).toHaveLength(1);
  expect(actual[0]?.classProfiles[0]?.reusesPropertyValue).toStrictEqual([
    {
      reusedPropertyIri: "http://www.w3.org/2000/01/rdf-schema#label",
      reusedAsPropertyIri: "http://www.w3.org/2004/02/skos/core#prefLabel",
      propertyReusedFromResourceIri: "http://www.w3.org/ns/dcat#Dataset",
    },
    {
      reusedPropertyIri: "http://www.w3.org/2000/01/rdf-schema#comment",
      reusedAsPropertyIri: "http://www.w3.org/2004/02/skos/core#definition",
      propertyReusedFromResourceIri: "http://www.w3.org/ns/dcat#Dataset",
    },
  ]);
});

test("Issue #989", async () => {

  const inputRdf = `
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>.
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#>.
@prefix dct: <http://purl.org/dc/terms/>.
@prefix dsv: <https://w3id.org/dsv#>.
@prefix owl: <http://www.w3.org/2002/07/owl#>.
@prefix skos: <http://www.w3.org/2004/02/skos/core#>.

<http://localhost/applicationProfileConceptualModel> a dsv:ApplicationProfile.

<http://localhost/Source[profile]> dct:isPartOf <http://localhost/applicationProfileConceptualModel>;
    a dsv:TermProfile;
    skos:prefLabel "Source [profile]"@en;
    dsv:reusesPropertyValue _:n3-811.
_:n3-811 a dsv:PropertyValueReuse;
    dsv:reusedProperty skos:definition;
    dsv:reusedFromResource <http://localhost/Source>.

<http://localhost/Source[profile]> a dsv:ClassProfile;
    dsv:class <http://localhost/Source>.

<http://localhost/Source[profile].attribute[profile]> dsv:domain <http://localhost/Source[profile]>;
    dct:isPartOf <http://localhost/applicationProfileConceptualModel>;
    a dsv:TermProfile;
    skos:prefLabel "attribute [profile]"@en;
    dsv:reusesPropertyValue _:n3-812.
_:n3-812 a dsv:PropertyValueReuse;
    dsv:reusedProperty skos:definition;
    dsv:reusedFromResource <http://localhost/relation>.

<http://localhost/Source[profile].attribute[profile]> dsv:property <http://localhost/relation>;
    a dsv:DatatypePropertyProfile;
    dsv:datatypePropertyRange rdfs:Literal.

<http://localhost/Target[profile]> dct:isPartOf <http://localhost/applicationProfileConceptualModel>;
    a dsv:TermProfile;
    skos:prefLabel "Target [profile]"@en;
    dsv:reusesPropertyValue _:n3-813.
_:n3-813 a dsv:PropertyValueReuse;
    dsv:reusedProperty skos:definition;
    dsv:reusedFromResource <http://localhost/Target>.

<http://localhost/Target[profile]> a dsv:ClassProfile;
    dsv:class <http://localhost/Target>.
  `;

  const vocabulary = [{
    "id": "eaynf42zsiim7i2cgh5",
    "iri": "http://localhost/Source",
    "type": ["class"],
    "name": { "en": "Source" },
    "description": {}
  }, {
    "id": "mu4tiwoio3dm7i2ctqo",
    "iri": "http://localhost/Target",
    "type": ["class"],
    "name": { "en": "Target" },
    "description": {}
  }, {
    "id": "y8u9pfm70wlm7i2dbug",
    "type": ["relationship"],
    "iri": null,
    "name": {},
    "description": {},
    "ends": [{
      "name": {},
      "description": {},
      "concept": "eaynf42zsiim7i2cgh5",
      "iri": null
    }, {
      "name": { "en": "attribute" },
      "description": {},
      "concept": "http://www.w3.org/2000/01/rdf-schema#Literal",
      "iri": "http://localhost/relation"
    }],
  }, { // We add association after the attribute.
    "id": "as8nbs15bym7i2d4ky",
    "type": ["relationship"],
    "iri": null,
    "name": {},
    "description": {},
    "ends": [{
      "name": {},
      "description": {},
      "cardinality": null,
      "concept": "eaynf42zsiim7i2cgh5",
      "iri": null
    }, {
      "name": { "en": "association" },
      "description": {},
      "cardinality": null,
      "concept": "mu4tiwoio3dm7i2ctqo",
      "iri": "http://localhost/relation"
    }],
  }];

  // Example of building the mapping.

  const knownMapping: Record<string, string> = {};
  // We encode association/profile information here.
  const knownRelationshipMapping: Record<string, string> = {};
  for (const datatype of DataTypeURIs) {
    knownMapping[datatype] = datatype
  }

  for (const entity of vocabulary) {
    if (isSemanticModelClass(entity)) {
      knownMapping[entity.iri!] = entity.id;
    }
    if (isSemanticModelRelationship(entity)) {
      if (entity.iri) {
        knownMapping[entity.iri!] = entity.id;
      }
      for (const end of entity.ends) {
        if (end.iri) {
          //
          const isAttribute = isPrimitiveType(end.concept);
          const key = isAttribute + ":" + end.iri;
          knownRelationshipMapping[key] = entity.id;
        }
      }
    }
  }

  //

  const dsv = await rdfToDsv(inputRdf);
  expect(dsv.length).toBe(1);

  let counter = 0;
  const actualEntities = conceptualModelToEntityListContainer(dsv[0]!, {
    generalizationIdentifier: () => `id-${++counter}`,
    // We use the IRI as an identifier here.
    // Should be good enough for test, do not repeat elsewhere.
    iriToIdentifier: iri => knownMapping[iri] ?? iri,
    //
    iriPropertyToIdentifier: (iri, rangeConcept) => {
      const isAttribute = isPrimitiveType(rangeConcept);
      const key = isAttribute + ":" + iri;
      return knownRelationshipMapping[key] ?? iri;
    },
  });

  expect(actualEntities).toMatchObject({
    "baseIri": "",
    "entities": [{
      "description": {},
      "descriptionFromProfiled": "eaynf42zsiim7i2cgh5",
      "id": "http://localhost/Source[profile]",
      "iri": "http://localhost/Source[profile]",
      "name": { "en": "Source [profile]" },
      "nameFromProfiled": null,
      "profiling": ["eaynf42zsiim7i2cgh5"],
      "type": ["class-profile"],
      "usageNote": {},
      "usageNoteFromProfiled": null,
      "externalDocumentationUrl": null,
      "tags": [],
    }, {
      "description": {},
      "descriptionFromProfiled": "mu4tiwoio3dm7i2ctqo",
      "id": "http://localhost/Target[profile]",
      "iri": "http://localhost/Target[profile]",
      "name": { "en": "Target [profile]" },
      "nameFromProfiled": null,
      "profiling": ["mu4tiwoio3dm7i2ctqo"],
      "type": ["class-profile"],
      "usageNote": {},
      "usageNoteFromProfiled": null,
      "externalDocumentationUrl": null,
      "tags": [],
    }, {
      "ends": [{
        "cardinality": null,
        "concept": "http://localhost/Source[profile]",
        "description": {},
        "descriptionFromProfiled": null,
        "iri": null,
        "name": {},
        "nameFromProfiled": null,
        "profiling": [],
        "usageNote": {},
        "usageNoteFromProfiled": null,
        "externalDocumentationUrl": null,
        "tags": [],
      }, {
        "cardinality": null,
        "concept": "http://www.w3.org/2000/01/rdf-schema#Literal",
        "description": {},
        "descriptionFromProfiled": "y8u9pfm70wlm7i2dbug",
        "iri": "http://localhost/Source[profile].attribute[profile]",
        "name": {
          "en": "attribute [profile]",
        },
        "nameFromProfiled": null,
        "profiling": ["y8u9pfm70wlm7i2dbug"],
        "usageNote": {},
        "usageNoteFromProfiled": null,
        "externalDocumentationUrl": null,
        "tags": [],
      },
      ],
      "id": "http://localhost/Source[profile].attribute[profile]",
      "type": ["relationship-profile",],
    }],
  });

});

test("Ignores unresolved dct:isPartOf, unknown role/requirement-level IRIs, and property profiles without a domain.", async () => {

  const inputRdf = `@prefix dct: <http://purl.org/dc/terms/>.
@prefix dsv: <https://w3id.org/dsv#>.
@prefix prof: <http://www.w3.org/ns/dx/prof/>.

<http://example.com/model> a prof:Profile, dsv:ApplicationProfile.

<http://example.com/orphanClass> a dsv:TermProfile, dsv:ClassProfile;
    dsv:classRole <http://example.com/unknown-role>.

<http://example.com/danglingClass> a dsv:TermProfile, dsv:ClassProfile;
    dct:isPartOf <http://example.com/no-such-model>.

<http://example.com/noDomainObject> a dsv:TermProfile, dsv:ObjectPropertyProfile;
    dct:isPartOf <http://example.com/model>.

<http://example.com/noDomainDatatype> a dsv:TermProfile, dsv:DatatypePropertyProfile;
    dct:isPartOf <http://example.com/model>.

<http://example.com/unknownRequirement> a dsv:TermProfile, dsv:ObjectPropertyProfile;
    dct:isPartOf <http://example.com/model>;
    dsv:domain <http://example.com/domain>;
    dsv:requirementLevel <http://example.com/unknown-requirement>.
`;

  const actualModels = await rdfToDsv(inputRdf);
  expect(actualModels).toHaveLength(1);

  const model = actualModels[0]!;
  // Neither the class without dct:isPartOf, nor the one with a dangling
  // dct:isPartOf, end up attached to the ApplicationProfile.
  expect(model.classProfiles).toStrictEqual([]);
  // Property profiles without dsv:domain are skipped entirely.
  expect(model.datatypePropertyProfiles).toStrictEqual([]);
  expect(model.objectPropertyProfiles).toHaveLength(1);
  expect(model.objectPropertyProfiles[0]?.requirementLevel).toBe(RequirementLevel.undefined);
});

test("Warns and drops a PropertyValueReuse blank node missing reusedProperty or reusedFromResource.", async () => {

  const inputRdf = `@prefix dct: <http://purl.org/dc/terms/>.
@prefix dsv: <https://w3id.org/dsv#>.
@prefix prof: <http://www.w3.org/ns/dx/prof/>.
@prefix skos: <http://www.w3.org/2004/02/skos/core#>.

<http://example.com/model> a prof:Profile, dsv:ApplicationProfile.

<http://example.com/classWithBadReuse> a dsv:TermProfile, dsv:ClassProfile;
    dct:isPartOf <http://example.com/model>;
    dsv:reusesPropertyValue [
      a dsv:PropertyValueReuse;
      dsv:reusedAsProperty skos:prefLabel;
      dsv:reusedFromResource <http://example.com/source>
    ].
`;

  const actualModels = await rdfToDsv(inputRdf);
  expect(actualModels[0]?.classProfiles[0]?.reusesPropertyValue).toStrictEqual([]);
});

test("Migrates a legacy vann:usageNote reusedProperty to skos:scopeNote.", async () => {

  const inputRdf = `@prefix dct: <http://purl.org/dc/terms/>.
@prefix dsv: <https://w3id.org/dsv#>.
@prefix prof: <http://www.w3.org/ns/dx/prof/>.
@prefix skos: <http://www.w3.org/2004/02/skos/core#>.
@prefix vann: <http://purl.org/vocab/vann/>.

<http://example.com/model> a prof:Profile, dsv:ApplicationProfile.

<http://example.com/classWithLegacyReuse> a dsv:TermProfile, dsv:ClassProfile;
    dct:isPartOf <http://example.com/model>;
    dsv:reusesPropertyValue [
      a dsv:PropertyValueReuse;
      dsv:reusedProperty vann:usageNote;
      dsv:reusedAsProperty skos:scopeNote;
      dsv:reusedFromResource <http://example.com/source>
    ].
`;

  const actualModels = await rdfToDsv(inputRdf);
  expect(actualModels[0]?.classProfiles[0]?.reusesPropertyValue).toStrictEqual([{
    "reusedPropertyIri": "http://www.w3.org/2004/02/skos/core#scopeNote",
    "reusedAsPropertyIri": "http://www.w3.org/2004/02/skos/core#scopeNote",
    "propertyReusedFromResourceIri": "http://example.com/source",
  }]);
});

test("Rejects on malformed Turtle input.", async () => {
  await expect(rdfToDsv("this is not : valid < turtle @ syntax")).rejects.toThrow();
});

test("Skips writing a null LanguageString value (defensive handling of malformed input).", async () => {
  const builder = createDefaultApplicationProfileBuilder({ iri: "http://example.com/model" });
  builder.classProfile({ iri: "http://example.com/class" });
  const applicationProfile = builder.build();
  // The builder's typed API can't produce this deliberately-invalid null
  // (ClassProfile.prefLabel is a LanguageString, never null); set it directly.
  (applicationProfile.classProfiles[0] as any).prefLabel = null;

  const rdf = await dsvToRdf(applicationProfile, {});
  expect(rdf).not.toContain("skos:prefLabel");
});

test("Round-trips every controlled vocabulary assignment usage expectation value through RDF.", async () => {
  const usageExpectations: Qualifier[] = ["must", "at-least-one", "recommended", "may"];
  const builder = createDefaultApplicationProfileBuilder({ iri: "http://example.com/model" });
  builder.classProfile({
    iri: "http://example.com/class-1",
    controlledVocabularyAssignments: usageExpectations.map((qualifier, index) => ({
      iri: `http://example.com/class-1/assignment-${index}`,
      controlledVocabularyIri: "http://vocab.example.com/scheme",
      usageExpectationIri: DSV_USAGE_EXPECTATION[qualifier],
      replacesIri: index === 0 ? null : `http://example.com/class-1/assignment-${index - 1}`,
    })),
  });

  const model = builder.build();
  const rdf = await dsvToRdf(model, {});
  const parsedModels = await rdfToDsv(rdf);
  expect(parsedModels).toHaveLength(1);
  expect(parsedModels[0]).toStrictEqual(model);
});

test("Reads a controlled vocabulary assignment as its own IRI-identified resource, discovered via the assignment's backward edge to its class profile.", async () => {
  const inputRdf = `@prefix dct: <http://purl.org/dc/terms/>.
@prefix dsv: <https://w3id.org/dsv#>.
@prefix dsv-cv: <https://w3id.org/dsv/cv#>.
@prefix prof: <http://www.w3.org/ns/dx/prof/>.

<http://example.com/model> a prof:Profile, dsv:ApplicationProfile.

<http://example.com/class-1> a dsv:TermProfile, dsv:ClassProfile;
    dct:isPartOf <http://example.com/model>.

<http://example.com/assignment-1> a dsv-cv:Assignment;
    dsv-cv:classProfile <http://example.com/class-1>;
    dsv-cv:controlledVocabulary <http://vocab.example.com/scheme>;
    dsv-cv:usageExpectation <https://w3id.org/dsv/cv/usage-expectation#must>;
    dct:replaces <http://example.com/assignment-0>.
`;

  const actualModels = await rdfToDsv(inputRdf);
  const assignments = actualModels[0]!.classProfiles[0]!.controlledVocabularyAssignments;
  expect(assignments).toStrictEqual([{
    iri: "http://example.com/assignment-1",
    controlledVocabularyIri: "http://vocab.example.com/scheme",
    usageExpectationIri: "https://w3id.org/dsv/cv/usage-expectation#must",
    replacesIri: "http://example.com/assignment-0",
  }]);
});

test("Warns and skips a controlled vocabulary assignment missing controlledVocabulary or usageExpectation.", async () => {
  const inputRdf = `@prefix dct: <http://purl.org/dc/terms/>.
@prefix dsv: <https://w3id.org/dsv#>.
@prefix dsv-cv: <https://w3id.org/dsv/cv#>.
@prefix prof: <http://www.w3.org/ns/dx/prof/>.

<http://example.com/model> a prof:Profile, dsv:ApplicationProfile.

<http://example.com/class-1> a dsv:TermProfile, dsv:ClassProfile;
    dct:isPartOf <http://example.com/model>.

<http://example.com/missing-vocab> a dsv-cv:Assignment;
    dsv-cv:classProfile <http://example.com/class-1>;
    dsv-cv:usageExpectation <https://w3id.org/dsv/cv/usage-expectation#must>.

<http://example.com/missing-expectation> a dsv-cv:Assignment;
    dsv-cv:classProfile <http://example.com/class-1>;
    dsv-cv:controlledVocabulary <http://vocab.example.com/scheme>.
`;

  const actualModels = await rdfToDsv(inputRdf);
  expect(actualModels[0]!.classProfiles[0]!.controlledVocabularyAssignments).toStrictEqual([]);
});
