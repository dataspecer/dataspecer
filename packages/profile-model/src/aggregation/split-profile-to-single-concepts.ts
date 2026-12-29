import { isSemanticModelClass, isSemanticModelRelationship, type SemanticModelClass, type SemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/concepts";
import { isSemanticModelClassProfile, isSemanticModelRelationshipProfile, type SemanticModelClassProfile, type SemanticModelRelationshipProfile } from "@dataspecer/core-v2/semantic-model/profile/concepts";
import { isAggregatedProfiledSemanticModelClass, isAggregatedProfiledSemanticModelRelationship, type AggregatedProfiledSemanticModelClass, type AggregatedProfiledSemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/profile/aggregator";

type ClassConcept = SemanticModelClass | SemanticModelClassProfile | AggregatedProfiledSemanticModelClass;
type RelationshipConcept = SemanticModelRelationship | SemanticModelRelationshipProfile | AggregatedProfiledSemanticModelRelationship;

/**
 * Finds the nearest sources that each represent a single concept. A profile
 * combining several concepts is followed through its direct sources so that
 * generators can describe each of those concepts separately.
 */
export function splitProfileToSingleConcepts(profile: ClassConcept): ClassConcept[];
export function splitProfileToSingleConcepts(profile: RelationshipConcept): RelationshipConcept[];
export function splitProfileToSingleConcepts(profile: ClassConcept | RelationshipConcept): (ClassConcept | RelationshipConcept)[] {
  if (isAggregatedProfiledSemanticModelClass(profile)) {
    return new Set(profile.conceptIris).size === 1
      ? [profile]
      : profile.sources.flatMap(source => splitProfileToSingleConcepts(source));
  }
  if (isAggregatedProfiledSemanticModelRelationship(profile)) {
    return profile.ends.every(end => new Set(end.conceptIris).size <= 1)
      ? [profile]
      : profile.sources.flatMap(source => splitProfileToSingleConcepts(source));
  }
  if ((isSemanticModelClass(profile) && !isSemanticModelClassProfile(profile)) ||
      (isSemanticModelRelationship(profile) && !isSemanticModelRelationshipProfile(profile))) {
    return [profile];
  }
  throw new Error("Expected an aggregated profile or a vocabulary concept.");
}
