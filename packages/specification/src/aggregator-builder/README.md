# @dataspecer/specification/aggregator-builder

Resolves the effective semantic entities of a specification from its model hierarchy and raw entity records.

Choose an entry point according to the consumer:

```ts
// Effective entities at the supplied model state, including source provenance.
const entities = aggregate(specificationId, hierarchy, models, { forcePassThrough: true });

// A view that follows entity changes and provides change notifications.
const view = build(specificationId, hierarchy, models, onChange);

// Concept selection and enrichment while building a structure model.
const editor = buildForEditing(specificationId, hierarchy, models, onChange, executeOperation, {
  canAddEntities: true,
  canModify: true,
  canAddDuplicateProfiles: true,
});
```

These entry points share the implementation in `@dataspecer/specification/hierarchical-semantic-aggregator`. The editor extends the read interface with search and enrichment. Results are entity records: an entity's effective values, type, and identifier are available directly. Profile types and their direct `sources` are defined in `@dataspecer/core-v2/semantic-model/profile/aggregator`. `splitProfileToSingleConcepts` in `@dataspecer/profile-model/aggregation` follows these sources for generators. Profile evolution accepts a function returning effective entity records.

The root specification exposes only its application profile, or its local vocabularies if there is no profile. With `forcePassThrough`, it also exposes its local vocabularies and external dependencies. Referenced specifications always use pass-through, recursively including their profiles, local vocabularies, and external dependencies.

Class search and enrichment stop at each referenced specification’s application profile. Its existing classes can be profiled in the current specification. Its underlying vocabularies still supply inherited values for existing entities. A referenced specification without an application profile exposes its vocabularies for selection.

Only the current specification’s application profile receives `canAddEntities` and `canModify`. Model writes are limited to direct children of the current package, and RDFS snapshots are read-only. A directly owned external cache can load missing entities for profiling. A cache in a referenced specification exposes only its stored entities.

Disabling `canAddDuplicateProfiles` prevents creating another class or relationship profile of an immediate source entity already profiled in the target model. Existing profiles remain available for reuse and modification. This compares source entity identifiers, without following the profiling chain. Creating a profile of an entity in the same model is always rejected; profiles from upstream models can still be profiled.

The data specification editor exposes these permissions in **Configure → Modeling → Editing mode**. It saves the choice in the specification's client preferences and applies it when opening a structure. The default permits creating multiple profiles. The specification adapter applies the same validation to direct profile writes from the editor store, while structure operations remain available in every mode.

Aggregation is a read projection: it resolves effective values and provenance from raw model records. Its output is not the state to persist or validate commands against. `validateApplicationProfileOperations` checks editor policy against raw entities using the semantic operation executor, including earlier operations in a submitted batch. The specification adapter applies that policy at dispatch regardless of how the read view is composed. `canModifyEntity(id)` exposes editability without requiring consumers to know the concrete aggregator class. Pass-through output does not change the target model of profile edits.

`search()` returns `SemanticModelSearchResult` choices with typed actions: `reuse`, `create-profile`, or `load-external-entity`. Call `selectSearchResult(result)` on the aggregator that was searched to execute a choice. Creation actions carry the target model, the source choice, and the identifiers of existing immediate-source profiles. The editor uses these fields for explanations; labels are not part of execution. Existing entities have no action badge.

Search results are transient: their actions reference the aggregator that offered them, so they must not be serialized or carried over to a rebuilt aggregator. Merge aggregators preserve the original action and route selection to its owner. Selection checks current permissions and entity availability again, rather than relying on the state at search time.

Each semantic model is wrapped and subscribed to once per build, even when shared by several dependencies. Entity changes update the aggregation; hierarchy changes require a new build. Cyclic aggregation dependencies are rejected. Empty outputs are supported.

Changes within a model batch are applied in order, with only the final state of each entity projected. Changing a model's base IRI recomputes its effective IRIs from raw entities. An application profile always exposes its own effective entity when its ID also exists in the source. In pass-through mode, deleting the profile entity reveals the current source entity. Merges among source models use the stronger-semantics policy, with ties resolved by the declared model order. Returned live records must be treated as read-only.

Editor selection currently requires operation dispatch to report resulting entity changes synchronously, before the dispatch callback returns. The editor reads the resulting projection immediately to construct dependent operations. An asynchronous command transport needs an explicit completion contract before it can be used here.
