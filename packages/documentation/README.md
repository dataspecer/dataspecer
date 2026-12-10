# @dataspecer/documentation

Generates the HTML documentation of a specification from its semantic models, application profiles and generated artifacts. The documentation is rendered with Handlebars ([handlebars-adapter](../handlebars-adapter)) from templates that can be configured.

## How it works

- [generator.ts](src/documentation-generator/generator.ts) takes the semantic models, aggregates them (so that profiles see the entities they profile), sorts the entities and builds the data for the templates. It then renders the entry template and formats the HTML.
- [default-configuration.ts](src/default-configuration.ts) holds the default templates as Handlebars partials. The entry template is the `specification` partial and it is built from smaller partials, such as `class-profile` and `relationship-profile`. A specification can replace or remove any of them, see [configuration.ts](src/configuration.ts).
- The [specification](../specification) package runs the generator and merges the partials of the other generators into the configuration.

## Common generators

The package uses [`@dataspecer/generators`](../generators/README.md) for the part of the documentation that comes from the generated artifacts, such as the JSON Schema or the XML Schema of a data structure.

- [views](src/views) prepare the data from the generator context: the conceptual model filtered to the data structures of the specification, and the structure models.
- The artifacts of a specification are available to templates, with their titles and links. A template can ask an artifact for its content or for its documentation, see [artifacts.ts](src/views/artifacts.ts).
- To get the documentation of an artifact, the generator of the artifact is created through the context and asked for a documentation view model (part of the common generator interface). Each generator package ships the partials that render its own view model, for example the [json](../json) package.

## Controlled vocabularies

The documentation lists the controlled vocabularies of the specification and shows where they are used. The models are described in [controlled-vocabulary-model](../controlled-vocabulary-model/README.md). The templates for them are in [default-configuration.ts](src/default-configuration.ts), the data is prepared in [generator.ts](src/documentation-generator/generator.ts).

- **Class profiles.** A class profile lists its controlled vocabularies with the qualifier of the expected usage (*must*, *at least one*, *recommended* or *may*). The assignments are taken from the aggregated class profile, so the inherited ones are included.
- **Properties.** A property does not have assignments of its own. It takes those of the class profile that is its range.
- **List of vocabularies.** A table of all controlled vocabularies that are assigned in the specification, with a link to the access URL and to the documentation. Vocabularies that are not assigned anywhere are not listed.
- **Usage tables.** The properties with controlled vocabularies are also listed grouped by the qualifier, one row per property and range.
- **Links and names.** All links to a vocabulary go to its row in the list. The title is shown in the language of the documentation, or in another language if there is none, and the anchors are made unique from the titles.
- **Template helpers.** Templates get the data about vocabularies (the list, the usage by qualifier), the replaced assignments, and the helpers for the label of a qualifier, the name and the anchor of a vocabulary.

## Build and test

```bash
npm run build   # tsc into lib/
npm test        # vitest
```
