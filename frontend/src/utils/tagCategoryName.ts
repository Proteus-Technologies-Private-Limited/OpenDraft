import type { TFunction } from 'i18next';

/** Built-in categories are stored under their English name; only the label shown is looked up by id. */
export function builtInCategoryName(t: TFunction<['story', 'common']>, cat: { id: string; name: string; isBuiltIn?: boolean }): string {
  if (!cat.isBuiltIn) return cat.name;
  switch (cat.id) {
    case 'cast': return t('tags.category.cast');
    case 'extras': return t('tags.category.extras');
    case 'stunts': return t('tags.category.stunts');
    case 'intimacy': return t('tags.category.intimacy');
    case 'vehicles': return t('tags.category.vehicles');
    case 'props': return t('tags.category.props');
    case 'special-effects': return t('tags.category.specialEffects');
    case 'costumes': return t('tags.category.costumes');
    case 'makeup': return t('tags.category.makeup');
    case 'animals': return t('tags.category.animals');
    case 'animal-handler': return t('tags.category.animalHandler');
    case 'music': return t('tags.category.music');
    case 'sound': return t('tags.category.sound');
    case 'set-dressing': return t('tags.category.setDressing');
    case 'greenery': return t('tags.category.greenery');
    case 'special-equipment': return t('tags.category.specialEquipment');
    case 'security': return t('tags.category.security');
    case 'additional-labor': return t('tags.category.additionalLabor');
    case 'vfx': return t('tags.category.vfx');
    case 'optical-fx': return t('tags.category.opticalFx');
    case 'mechanical-fx': return t('tags.category.mechanicalFx');
    default: return cat.name;
  }
}
