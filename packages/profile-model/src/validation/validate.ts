import type { Entity, EntityRecord } from "@dataspecer/core/entity-model";
import { isSemanticModelClass, isSemanticModelRelationship } from "@dataspecer/core-v2/semantic-model/concepts";
import { isSemanticModelClassProfile, isSemanticModelRelationshipProfile } from "@dataspecer/core-v2/semantic-model/profile/concepts";
import { indexSemanticEntities, semanticEntityKind } from "@dataspecer/semantic-model/validation";
import { createValidationReporter, hasPath, type ModelValidator, type ValidationResult } from "@dataspecer/validation";

function profileSources(entity: Entity) {
  if (isSemanticModelClassProfile(entity)) return [entity];
  if (isSemanticModelRelationshipProfile(entity)) return entity.ends?.filter(Boolean) ?? [];
  return [];
}

function profiledIdentifiers(entity: Entity) {
  return new Set(profileSources(entity).flatMap(source => source.profiling ?? []));
}

export const validateProfileModels: ModelValidator = (models, modelIdentifiers) => {
  const entities = indexSemanticEntities(models);
  const results: EntityRecord<ValidationResult> = {};
  for (const modelId of modelIdentifiers) {
    const model = models[modelId];
    const resolve = (id: string) => model[id] ?? entities.get(id);
    const report = createValidationReporter(results, modelId);
    for (const entity of Object.values(model)) {
      const classProfile = isSemanticModelClassProfile(entity);
      if (!classProfile && !isSemanticModelRelationshipProfile(entity)) continue;
      const targets = profiledIdentifiers(entity);
      if (!targets.size) {
        report("profile.empty", entity.id, {
          en: "The profile does not profile any entity.",
          cs: "Profil neprofiluje žádnou entitu.",
        });
      }
      const kinds = new Set<string>();
      for (const id of targets) {
        const target = resolve(id);
        const link = { property: "profiling", reference: { entityIdentifier: id } };
        if (!target) {
          report("profile.missing-target", entity.id, {
            en: `The profiled entity ${id} is missing.`,
            cs: `Profilovaná entita ${id} chybí.`,
          }, link);
        } else if (classProfile) {
          if (!isSemanticModelClass(target) && !isSemanticModelClassProfile(target)) {
            report("profile.invalid-class-target", entity.id, {
              en: `A class profile must refer to a class or class profile. Check ${id}.`,
              cs: `Profil třídy musí odkazovat na třídu nebo profil třídy. Zkontrolujte ${id}.`,
            }, link);
          }
        } else if (!isSemanticModelRelationship(target) && !isSemanticModelRelationshipProfile(target)) {
          report("profile.invalid-relationship-target", entity.id, {
            en: `A relationship profile must refer to a relationship or relationship profile. Check ${id}.`,
            cs: `Profil vztahu musí odkazovat na vztah nebo profil vztahu. Zkontrolujte ${id}.`,
          }, link);
        } else {
          const kind = semanticEntityKind(target);
          if (kind) kinds.add(kind);
        }
      }
      if (kinds.has("attribute") && kinds.has("association")) {
        report("profile.mixed-relationships", entity.id, {
          en: "The profile combines attributes and associations.",
          cs: "Profil kombinuje atributy a asociace.",
        });
      }
      if ([...targets].some(id => hasPath(id, entity.id, current => {
        const target = resolve(current);
        return target ? profiledIdentifiers(target) : [];
      }))) {
        report("profile.cycle", entity.id, {
          en: "The profile directly or indirectly profiles itself.",
          cs: "Profil přímo nebo nepřímo profiluje sám sebe.",
        });
      }
      for (const source of profileSources(entity)) {
        const id = source.usageNoteFromProfiled;
        if (!id) continue;
        const target = resolve(id);
        if (!target || (!isSemanticModelClassProfile(target) && !isSemanticModelRelationshipProfile(target))) {
          report("profile.invalid-usage-note-source", entity.id, {
            en: `Cannot reuse the usage note from ${id}. Only a profile can provide a usage note.`,
            cs: `Z entity ${id} nelze převzít usage note. Zdrojem může být pouze profil.`,
          }, { property: "usageNoteFromProfiled", reference: { entityIdentifier: id } });
        }
      }
    }
  }
  return results;
};
