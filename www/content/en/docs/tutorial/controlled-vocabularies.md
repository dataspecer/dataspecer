---
title: "Controlled vocabularies"
description: "User manual for working with controlled vocabularies."
lead: "This is a tutorial for working with controlled vocabularies in Dataspecer."
menu:
  docs:
    parent: "tutorial"
weight: 70
toc: true
---

## What are controlled vocabularies?
In the context of data interoperability on the Web, semantic data specifications provide a shared, machine-readable description of data structures and their meaning. They define how data should be structured, interpreted, and validated, enabling different systems and organizations to exchange information in a consistent and semantically precise way.

Controlled vocabularies play a key role in this process. They are commonly used in specifications to define the set of permissible values for properties, ensuring consistency and enabling reliable validation. Without controlled vocabularies, different data providers may use inconsistent identifiers for the same concept, which limits data interoperability.

## Controlled vocabularies in Dataspecer
Dataspecer allows users to search for controlled vocabularies published by known publishers, export controlled vocabulary metadata and save it in Dataspecer, to reference in a specification. The published controlled vocabulary and its values iteslf are not loaded nor saved by Dataspecer, only metadata that is needed to identify and validate the vocabulary.

### Controlled vocabulary metadata {#metadata}
We separate the controlled vocabularies into _SKOS-based_ and _Non-SKOS_. This defines what metadata we store for a controlled vocabulary and how we can validate them.

_SKOS-based_ vocabularies are modeled using the Simple Knowledge Organization System (SKOS) data model. Vocabularies are represented as `skos:ConceptScheme` and individual values as `skos:Concept`. `skos:inScheme` is used to link the individual `skos:Concept` values of the vocabulary to the `skos:ConceptScheme`, which represents the whole controlled vocabulary. It can also be used (in SHACL) to validate that an item belongs to a certain controlled vocabulary.

We save the following metadata for _SKOS-based_ controlled vocabularies.
- Vocabulary name _(required)_ - There can be multiple names in different languages.
- IRI of skos:ConceptScheme _(required)_
- Regex of IRI format (skos:Concept instances) _(optional)_ - This is used for validation to check that values belong to the vocabulary. Vocabularies usually have consistent IRI format for its items.
- Access URL _(required)_ - URL where the controlled vocabulary distribution can be accessed, same as download URL, if a downloadable file exists.
- Downloadable file URL _(optional)_
- Documentation URL _(optional)_
- DCAT dataset IRI _(optional)_ - Controlled vocabulary metadata is saved in Dataspecer as a DCAT dataset, and each dataset is assigned a unique IRI.

Some widely used controlled vocabularies, such as [IANA Media Types](https://www.iana.org/assignments/media-types) are not based on SKOS. For those, `skos:ConceptScheme` IRI does not exist, so we don't save it. Also, `skos:inScheme` cannot be used for validation.

### Controlled Vocabulary Manager {#cv-manager}
Controlled vocabularies are managed separatelly per specification project in the _Controlled Vocabulary Manager_. You can access the Controlled Vocabulary Manager for a selected specification project from the Package Manager by going to _other actions menu_ and navigating to "Controlled Vocabularies" as shown on the screenshot.

In the Controlled Vocabulary Manager, you can see a list of controlled vocabularies identified in this specification project. You can add, edit or remove these. If the specification is profiling another specification, the controlled vocabularies from the profiled specification are also shown, in read-only mode. To change them you need to access the Controlled Vocabulary Manager of the nested package that represents the profilled specification.

{{% tutorial-image "images/tutorial/controlled-vocabularies/pckg-man-cv-option.png" %}}

## Identifying controlled vocabularies
To start working with controlled vocabularies, we first need to identify them and save their metadata. For this, work in the [Controlled Vocabulary Manager]({{< ref "controlled-vocabularies.md#cv-manager" >}}).

Metadata can be entered manually. Select the "Add by URL" option in the top right corner of the Controlled Vocabulary Manager. A form will open, you can fill down vocabulary metadata and save. The metadata fields are explained in the [Metadata section]({{< ref "controlled-vocabularies.md#metadata" >}}).

You can also search and pre-fill metadata of controlled vocabularies published by supported publishers. We currently support following data catalogues through their SPARQL endpoints:
- [Czech National Data Catalogue](https://data.gov.cz/datov%C3%A9-sady) - datasets that conform to the open formal norm (OFN) for codelists, any version (https://ofn.gov.cz/číselníky)
- [European Data Portal](https://data.europa.eu) - datasets with `dct:type` `NAL`, `CODE_LIST`, `TAXONOMY` or `THESAURUS`

To search for vocabularies select the "Add from source" option the Controlled Vocabulary Manager. Select the source (data catalogue) that publishes the vocabulary you are searching for. You can browse the source by publisher or search across the whole catalogue.
When you select a controlled vocabulary, Dataspecer will try to extract all needed metadata and it open the vocabulary metadata form pre-filled. It is explained on the form page, how the metadata is extracted (different per source). Some metadata might be missing on the publisher's side or there can be CORS issues.

## Modeling controlled vocabularies usage

## Structural editor
Controlled vocabularies are assigned to class profiles, not edited in the _Structural editor_. But the editor shows them. If a field of a data structure is an object that corresponds to a class profile with an assigned controlled vocabulary, the field is marked with a list icon instead of the usual object icon.

Open the field detail to see the vocabularies: they are listed in the _Controlled vocabularies_ section of the class part of the detail (see screenshot). Assignments inherited from a profiled class profile are marked as such. The same section also contains the [settings for the _recommended_ usage expectation]({{< ref "controlled-vocabularies.md#usage-expectation" >}}) of the class.

{{% tutorial-image "images/tutorial/controlled-vocabularies/struct-cv-data.png" %}}

## Validation generators - options and settings

Dataspecer can use the controlled vocabularies assigned in a specification to generate validation artifacts, both for the conceptual model of the specification (SHACL shapes for DSV) and for the data structures (JSON Schema, XML Schema and SHACL). This section describes what each of them validates and how to configure it.

### Conceptual-level validation - SHACL
Conceptual model of a specification can be expressed in a machine-readable way in RDF using [Data Specification Vocabulary (DSV)](https://mff-uk.github.io/data-specification-vocabulary/dsv/). This is also the format of the specification export from Dataspecer. DSV has an [extention](https://mff-uk.github.io/data-specification-vocabulary/dsv/cv/) and an [application profile](https://mff-uk.github.io/data-specification-vocabulary/dsv-dap/cv/) for defining controlled vocabularies use in the specification.

Dataspecer can generate SHACL shapes for validating DSV-described specifications. You can configure how controlled vocabulary assignmets are validated in it. The setting is located in the _Structural Editor_: On the title page, under "Generate Artifacts", open the "Configure Artifacts" settings. Navigate to the "SHACL" tab. In the "Application profile" section, select the file you are interested in and open it's drop-down. You will see a "Controlled vocabularies" section (see screenshot).

{{% tutorial-image "images/tutorial/controlled-vocabularies/conceptual-shacl.png" %}}

There are 2 validation options (both turned on by default):
- _Validate IRI pattern_ - validate the IRIs of `skos:Concept` vocabulary items using the provided regex - `sh:pattern`
- _Validate concept scheme of SKOS vocabularies_ - validate if items belong to the correct scheme using `skos:inScheme`

### Data structure validation
Artifacts that describe the structure of the data (JSON Schema, XML Schema and SHACL) can also check values of properties against the controlled vocabularies assigned to the class of the value. These checks are based on the _usage expectation_ of the assignment, and they are the same for all formats. Each format then expresses them in its own way.

A controlled vocabulary can only be checked through what we know about it: the regex of the IRI format and, for _SKOS-based_ vocabularies, the concept scheme. A vocabulary that has neither has nothing to validate.

#### Usage expectation
For each controlled vocabulary assigned to a class, the usage expectation defines what is checked:
- _must_ - every value of the class must be from the vocabulary. Values that do not match are an error.
- _at least one_ - at least one of the values must be from the vocabulary, the others can be anything. Not meeting this is a warning where the format supports it.
- _recommended_ - the vocabulary is recommended, how strictly it is enforced depends on the settings below. Not meeting it is a warning where the format supports it.
- _may_ - the vocabulary can be used, nothing is validated.

The _recommended_ expectation can be made stricter with two settings, both turned off by default:
- _Require a value from the vocabulary with the usage recommended_ - behaves like _at least one_.
- _Allow only values from the vocabulary with the usage recommended_ - behaves like _must_.

If both are turned off, _recommended_ vocabularies are not validated. The settings are set for the whole specification in "Configure Artifacts", and can be overridden for a single class in the class detail in the _Structural editor_.

General settings:
{{% tutorial-image "images/tutorial/controlled-vocabularies/gen-settings.png" %}}

In the class detail:
{{% tutorial-image "images/tutorial/controlled-vocabularies/struct-rec-settings.png" %}}

Assignments are combined as follows. If a class has several vocabularies with the _must_ expectation, the value has to match all of them. The same applies when a class also has its own regex: the IRI must match the regex of the class and the regex of the controlled vocabulary. Each _at least one_ vocabulary needs its own value.

#### JSON Schema
- The IRI pattern is written as `pattern` of the string that holds the IRI. This is the value itself, or the id property (`@id` or its alias) of an object. If there are more patterns, the value has to match all of them (`allOf`).
- _At least one_ is expressed on the property that refers to the class, using `contains` in an array of values. For a property with at most one value, the value must match directly.

#### XML Schema (XSD)
- The IRI pattern becomes a named simple type with `xs:pattern`. Patterns are written in the JavaScript regex dialect, and are automatically converted to the XSD dialect. A pattern that cannot be converted (e.g. lookahead) is skipped and Dataspecer logs a warning.
- When there are several patterns, each pattern gets its own simple type and the types are nested into each other, since several `xs:pattern` in one type mean "any of them".
- _At least one_ cannot be expressed on a simple type, so it is an `xs:assert` on the parent complex type. Assertions are part of XML Schema 1.1, so validators for version 1.0 (e.g. `xmllint`) reject such a schema.

#### SHACL
- The IRI pattern is written as `sh:pattern` and the severity is taken from the usage expectation: `sh:Violation` for _must_ and `sh:Warning` for the other expectations.
- _At least one_ uses `sh:qualifiedValueShape` with `sh:qualifiedMinCount 1`.
- Values without an IRI (blank nodes) are not checked.
- Concept scheme validation (`skos:inScheme`) is available for _SKOS-based_ vocabularies. It is turned off by default, because it requires the data to state the concept scheme of each value. You can turn it on in the SHACL tab of "Configure Artifacts", in the same way as for [conceptual-level validation]({{< ref "controlled-vocabularies.md" >}}) but in "Data Structures" section (see screenshot).

{{% tutorial-image "images/tutorial/controlled-vocabularies/struct-shacl.png" %}}


## Export as dataset catalogue


