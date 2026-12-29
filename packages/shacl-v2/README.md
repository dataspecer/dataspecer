# @dataspecer/shacl-v2

Generates SHACL shapes from semantic models and application profiles, and writes them as RDF. It is used by the [specification](../specification) package to produce the SHACL artifact.

Unlike the legacy generators, it does not work with the structure model of [`@dataspecer/generators`](../generators/README.md). It builds its own model from the semantic models.

## How it works

1. **Input.** The semantic models, the profile models, the profile the SHACL is generated for (it must be one of the profiles) and, optionally, the controlled vocabulary models.
2. **Structure model.** [shacl-semantic-adapter.ts](src/semantic-adapter/shacl-semantic-adapter.ts) converts the semantic models to Lightweight OWL and the profiles to the Data Specification Vocabulary. [structure-model-factory.ts](src/semantic-adapter/structure-model/structure-model-factory.ts) combines these into a simple model of classes and properties ([structure-model.ts](src/semantic-adapter/structure-model/structure-model.ts)).
3. **SHACL model.** The adapter builds the shapes, named by a [policy](src/semantic-adapter/shacl-semantic-policy.ts), into the SHACL model ([shacl-model.ts](src/shacl-model.ts)). [shacl-transformer.ts](src/shacl-transformer.ts) then applies the options that change the shapes, such as the languages or leaving out class constraints.
4. **RDF.** [shacl-to-rdf.ts](src/shacl-to-rdf.ts) writes the SHACL model as RDF.

The generator is configured by [configuration.ts](src/configuration.ts), under the key `shacl-v2`. The options of a SHACL file are described in [shacl-semantic-configuration.ts](src/semantic-adapter/shacl-semantic-configuration.ts).

## Controlled vocabularies

A class profile can have controlled vocabularies assigned. An assignment says which vocabulary it is and the expected usage (*must*, *at least one*, *recommended* or *may*). The models are described in [controlled-vocabulary-model](../controlled-vocabulary-model/README.md).

- **Special node shape.** Each effective assignment of a class gets a separate node shape that targets the class, so the constraints of a vocabulary do not mix with the other shapes of the class.
- **Inheritance.** The effective controlled vocabulary assignments of a class profile are its own and those of its ancestors (profiled). If an assignment is replaced by another one, the metadata of the closest replacement in the hierarchy is applied.
- **Pattern.** The IRIs of the instances have to match the pattern of the vocabulary (`sh:pattern`). This is enabled by default.
- **Scheme.** For a vocabulary that conforms to SKOS, the instance has to be in its concept scheme (`skos:inScheme`). This is disabled by default.
- **Severity.** *Must* is a violation, the other qualifiers are warnings.
- **Options.** The checks are switched by `controlledVocabularyPattern` and `controlledVocabularyScheme` in the configuration.
- **IRIs.** The IRI of a vocabulary can be relative to the base IRI of its model, so it is resolved to an absolute one before the shapes are built.

## Build and test

```bash
npm run build   # tsc into lib/
npm test        # vitest
```
