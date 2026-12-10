# @dataspecer/json

Dataspecer generator for JSON Schema, JSON-LD Context and their (Handlebars) documentation from structure model.

## Common generators

The package is built on top of [`@dataspecer/generators`](../generators/README.md), which prepares the data modelled conceptually for all generators of technical artefacts. The JSON package does not read the semantic model itself, it works with what the common package gives it.

- **Generator contract.** `JsonSchemaGenerator` ([json-schema-generator.ts](src/json-schema/json-schema-generator.ts)) and `JsonLdGenerator` ([json-ld-generator.ts](src/json-ld/json-ld-generator.ts)) implement the `ArtefactGenerator` interface and receive an `ArtefactGeneratorContext`, both from `@dataspecer/generators/generator`. The context holds the conceptual model and the structure model of the specification.
- **Structure model.** The input of the generators is the `StructureModel` from `@dataspecer/generators/structure-model/model`. The JSON package extends it with JSON-specific keys (`JsonStructureModelClass` in [json-structure-model](src/json-structure-model/)).
- **Shared transformations.** Both generators first run the transformations of the common package: the default transformation of the structure model, then the default values from the configuration of the data specification. Only after that do they apply their own steps, for example adding the `@id` and `@type` properties.
- **Generator-specific model.** The structure model is then converted to the JSON Schema model ([json-schema-model-adapter.ts](src/json-schema/json-schema-model-adapter.ts)) and written out, and JSON-LD has its own adapter ([json-ld-adapter.ts](src/json-ld/json-ld-adapter.ts)).
- **Documentation.** The documentation view model ([documentation](src/documentation/)) is built from the structure model and the conceptual model of the common package, and the Handlebars templates are rendered by the [documentation](../documentation) package.

Anything that is the same for every generator belongs in `@dataspecer/generators`, only what is specific to JSON belongs here.

## Controlled vocabularies

A class profile can have controlled vocabularies assigned, with a qualifier of the expected usage (*must*, *at least one*, *recommended* or *may*). The JSON Schema generator expresses the rules, the JSON-LD generator does not use them.

- **Every value must match** (*must*, and *recommended* when the specification restricts to the recommended controlled vocabulary). The `string` of the IRI gets a `pattern`. With more rules the value has to match all of them, so each pattern is a separate schema inside `allOf`.
- **At least one value must match** (*at least one*, and *recommended* when the specification requires a recommended value). The rule belongs to the property that refers to the class. A property with one value must satisfy it. A property with many values, an array, gets a `contains` schema, so at least one item has to match. 
- *May* and vocabularies without a pattern create no rules.
- **Objects with an `@id`.** A value can be an object that holds its IRI in the id property, then the rules apply to that property. Because of this, the id of every instance gets the rules for every value, while the *at least one* rules stay with the referring property.
- **Documentation.** The controlled vocabulary a pattern comes from is saved in the schema model (`controlledVocabularyId`) and passed to the view model, so the generated documentation names the vocabulary and links to it instead of printing the bare pattern.

