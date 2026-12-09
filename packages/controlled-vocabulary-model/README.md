# Controlled vocabulary model

Entity model for **controlled vocabularies** in Dataspecer. A controlled vocabulary entity holds *metadata about* an external code list or SKOS concept scheme (name, where to find it, how to download it), not the values themselves. Any functionality that works with controlled vocabularies should use this package, so that operations stay unified.

## Data model

Each controlled vocabulary is registered as a **separate model with exactly one entity**; the entity ID equals the model ID.

The entity is `ControlledVocabulary` (type constant `CONTROLLED_VOCABULARY_TYPE = "controlled-vocabulary"`, with a type guard), defined in `src/concepts/controlled-vocabulary.ts`:

| Field | Meaning |
|---|---|
| `title` | Name per language tag |
| `pattern` | Regex of the IRIs of the vocabulary values, `null` if unknown |
| `references` | Main reference to the vocabulary: IRI of its `skos:ConceptScheme` if `conformsToSkos`, otherwise its download or documentation URL |
| `conformsToSkos` | Whether the values are `skos:Concept`s of the scheme |
| `documentation` | Documentation URL, `null` if none |
| `distribution` | `accessUrl` (required, may be an endpoint) and `downloadUrl` (`null` unless the data is downloadable) |
| `iri` | IRI of the vocabulary's DCAT dataset record, `null` until it is imported from RDF (export then generates one deterministically) |

### Assigning to class profiles

A controlled vocabulary is assigned to a class profile by a separate `ControlledVocabularyAssignment` entity. It links the controlled vocabulary entity with the `ClassProfile` entity and carries a usage expectation qualifier (`must`, `at-least-one`, `recommended` or `may`). Assignments are part of the semantic model, not of this package; their interfaces are in [controlled-vocabulary-assignment.ts](../core-v2/src/semantic-model/profile/concepts/controlled-vocabulary-assignment.ts).

## Files

- `src/concepts/` - the entity, its type constant and defaults.
- `src/serialization.ts` - conversion between the stored JSON and the model's entities.
- `src/metadata.ts` - provides the model label (the `title`).
- `src/dcat-rdf.ts` - writing and parsing controlled vocabularies as DCAT in RDF.
- `src/operations/` - catalog-style create/modify/delete operations. **Currently unused**: controlled vocabulary models change only through the generic Set/Update/Remove-entity operations.

## Connection to the rest of Dataspecer

- The model type is registered as `CONTROLLED_VOCABULARY_MODEL` (`packages/core-v2/src/model/known-models`).
- Backend: `services/backend/src/models/model-types.ts` uses the converters from `src/serialization.ts` to load and save the model. The stored JSON is the entity without `id` and `type`.
- Frontend store: `packages/model-store/src/implementation/controlled-vocabulary-model.ts`.
- Other consumers: `data-specification-vocabulary` (RDF export/import), `specification`, `documentation`, `generators`, `shacl-v2`, `core-v2` and the `data-specification-editor`.

## RDF serialization (DCAT)

Controlled vocabularies of a package can be serialized as a DCAT catalog according to the [DSV-DAP-CV application profile](https://mff-uk.github.io/data-specification-vocabulary/dsv-dap/cv/). One controlled vocabulary entity is one `dcat:Dataset` in the catalog.

| Field | RDF |
|---|---|
| `title` | `dct:title` (language-tagged) |
| `references` | `dct:references` |
| `conformsToSkos` | `dct:conformsTo <http://www.w3.org/2004/02/skos/core>` |
| `pattern` | `sh:pattern` |
| `documentation` | `dcat:landingPage` |
| `distribution` | blank node `dcat:Distribution` with `dcat:accessURL`, `dcat:downloadURL` |

- Writing goes into an **existing** N3 writer and does not finalize it, so the caller can merge it into a larger document. `packages/data-specification-vocabulary` uses it to include controlled vocabularies in the DSV export (`dsv.ttl`).
- The dataset IRI is the entity's `iri`, or a deterministic IRI derived from the catalog IRI and the entity id if `iri` is `null`. The catalog IRI is derived from the base IRI of the specifications and the package id.
- Parsing is the import direction. Each dataset gets a fresh UUID as the entity id and keeps its source IRI in `iri`. Titles without a language tag are read as `en`; a missing `accessURL` falls back to `downloadURL`.

## How to change

**Adding a field to a controlled vocabulary:**
1. Add it to the `ControlledVocabulary` interface and to `DEFAULT_CONTROLLED_VOCABULARY`.
2. Handle it in `serialization.ts` if it needs special treatment when loading stored data.
3. Add it to both the writing and the parsing in `dcat-rdf.ts` (and to the RDF mapping above).
4. Update the tests and the editor UI.

**Changing the RDF output:** edit `dcat-rdf.ts`, keeping the writer and the parser symmetric.

## Build and test

```bash
npm run build   # tsc into lib/, consumers import the built lib
npm test        # vitest: serialization.spec.ts, dcat-rdf.spec.ts
```

Rebuild this package before dependent packages can see your changes.
