import { SemanticModelClass, SemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/concepts";
import { AggregatedProfiledSemanticModelClass } from "@dataspecer/core-v2/semantic-model/profile/aggregator";

export interface NoProfileAggregator {
  aggregateSemanticModelClass(
    entity: SemanticModelClass,
  ) : SemanticModelClass & Pick<AggregatedProfiledSemanticModelClass, "conceptIris">;

  aggregateSemanticModelRelationship(
    entity: SemanticModelRelationship,
  ): SemanticModelRelationship;
}

class DefaultNoProfileAggregator implements NoProfileAggregator {
  aggregateSemanticModelClass(entity: SemanticModelClass): SemanticModelClass & Pick<AggregatedProfiledSemanticModelClass, "conceptIris"> {
    return {
      ...entity,
      conceptIris: entity.iri === null ? [] : [entity.iri],
    };
  }

  aggregateSemanticModelRelationship(entity: SemanticModelRelationship): SemanticModelRelationship {
    return {
      ...entity,
      ends: entity.ends.map(end => ({
        ...end,
        conceptIris: [end.iri],
      })),
    };
  }
}

export function createDefaultNoProfileAggregator(): NoProfileAggregator {
  return new DefaultNoProfileAggregator();
}
