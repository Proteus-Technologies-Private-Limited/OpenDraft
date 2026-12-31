/**
 * Display text for element types. The ids (`sceneHeading`, `action` …) are what
 * documents store and never change; only the label shown in the UI is translated.
 * Calls t() at call time (never at import), so callers must re-render on a
 * language change — i.e. be inside a component that uses useTranslation().
 */
import { t } from '../i18n';
import { findRevisionColor } from './revisionColors';
import { ELEMENT_LABELS } from '../stores/editorStore';
import {
  CHOICE_ID, CHOICE_LABEL, ELEMENT_DESCRIPTIONS, ENDING_ID, ENDING_LABEL, GO_TO_ID, GO_TO_LABEL, TEXT_MESSAGE_ID, TEXT_MESSAGE_LABEL,
} from '../stores/formattingTypes';

/** Translated label for a built-in element id; the English constant for anything else. */
export function elementLabel(id: string, fallback?: string): string {
  try {
    switch (id) {
      case 'sceneHeading': return t('editor:elements.sceneHeading');
      case 'action': return t('editor:elements.action');
      case 'character': return t('editor:elements.character');
      case 'dialogue': return t('editor:elements.dialogue');
      case 'parenthetical': return t('editor:elements.parenthetical');
      case 'transition': return t('editor:elements.transition');
      case 'general': return t('editor:elements.general');
      case 'shot': return t('editor:elements.shot');
      case 'newAct': return t('editor:elements.newAct');
      case 'endOfAct': return t('editor:elements.endOfAct');
      case 'lyrics': return t('editor:elements.lyrics');
      case 'showEpisode': return t('editor:elements.showEpisode');
      case 'castList': return t('editor:elements.castList');
      case 'section': return t('editor:elements.section');
      case 'note': return t('editor:elements.note');
      case 'titlePage': return t('editor:elements.titlePage');
      // A template can rename it, as it can any element of its own.
      case TEXT_MESSAGE_ID:
        return !fallback || fallback === TEXT_MESSAGE_LABEL || fallback === id ? t('editor:elements.textMessage') : fallback;
      case CHOICE_ID:
        return !fallback || fallback === CHOICE_LABEL || fallback === id ? t('editor:elements.choice') : fallback;
      case GO_TO_ID:
        return !fallback || fallback === GO_TO_LABEL || fallback === id ? t('editor:elements.goTo') : fallback;
      case ENDING_ID:
        return !fallback || fallback === ENDING_LABEL || fallback === id ? t('editor:elements.ending') : fallback;
      default: return fallback ?? ELEMENT_LABELS[id] ?? id;
    }
  } catch (err) {
    console.warn('[i18n] element label lookup failed', id, err);
    return fallback ?? ELEMENT_LABELS[id] ?? id;
  }
}

/** Translated one-line description (tooltip) for an element id, if it has one. */
export function elementDescription(id: string): string | undefined {
  try {
    switch (id) {
      case 'general': return t('editor:elementDescriptions.general');
      case 'shot': return t('editor:elementDescriptions.shot');
      case 'lyrics': return t('editor:elementDescriptions.lyrics');
      case 'castList': return t('editor:elementDescriptions.castList');
      case 'showEpisode': return t('editor:elementDescriptions.showEpisode');
      case 'newAct': return t('editor:elementDescriptions.newAct');
      case 'endOfAct': return t('editor:elementDescriptions.endOfAct');
      case 'parenthetical': return t('editor:elementDescriptions.parenthetical');
      case 'transition': return t('editor:elementDescriptions.transition');
      case 'sceneHeading': return t('editor:elementDescriptions.sceneHeading');
      case 'section': return t('editor:elementDescriptions.section');
      case 'note': return t('editor:elementDescriptions.note');
      case 'avBlock': return t('editor:elementDescriptions.avBlock');
      case TEXT_MESSAGE_ID: return t('editor:elementDescriptions.textMessage');
      case CHOICE_ID: return t('editor:elementDescriptions.choice');
      case GO_TO_ID: return t('editor:elementDescriptions.goTo');
      case ENDING_ID: return t('editor:elementDescriptions.ending');
      default: return ELEMENT_DESCRIPTIONS[id];
    }
  } catch (err) {
    console.warn('[i18n] element description lookup failed', id, err);
    return ELEMENT_DESCRIPTIONS[id];
  }
}

/** Translated display name of a revision colour (the stored name, e.g. "2nd Blue", never changes). */
export function revisionColorLabel(name: string): string {
  const color = findRevisionColor(name);
  if (!color) return name;
  try {
    switch (color.slug) {
      case '2nd-blue': return t('editor:revisionColors.secondBlue');
      case '2nd-pink': return t('editor:revisionColors.secondPink');
      case '2nd-yellow': return t('editor:revisionColors.secondYellow');
      case '2nd-green': return t('editor:revisionColors.secondGreen');
    }
    const base = baseColorLabel(color.base);
    if (!base) return color.name;
    if (color.round === 2) return t('editor:revisionColors.double', { color: base });
    if (color.round === 3) return t('editor:revisionColors.triple', { color: base });
    return base;
  } catch (err) {
    console.warn('[i18n] revision colour lookup failed', name, err);
    return color.name;
  }
}

function baseColorLabel(slug: string): string | null {
  switch (slug) {
    case 'white': return t('editor:revisionColors.white');
    case 'blue': return t('editor:revisionColors.blue');
    case 'pink': return t('editor:revisionColors.pink');
    case 'yellow': return t('editor:revisionColors.yellow');
    case 'green': return t('editor:revisionColors.green');
    case 'goldenrod': return t('editor:revisionColors.goldenrod');
    case 'buff': return t('editor:revisionColors.buff');
    case 'salmon': return t('editor:revisionColors.salmon');
    case 'cherry': return t('editor:revisionColors.cherry');
    case 'tan': return t('editor:revisionColors.tan');
    default: return null;
  }
}

/**
 * A template's placeholder hint, in the interface language when it is one of
 * the built-in descriptive hints. The templates keep these in English as data;
 * the format hints in capitals (CHARACTER NAME, CUT TO:) are screenplay
 * vocabulary and are shown as they are. Anything the writer typed is shown verbatim.
 */
export function templatePlaceholder(raw: string): string {
  try {
    switch (raw) {
      case 'Describe the action...': return t('editor:placeholders.describeAction');
      case 'Action description...': return t('editor:placeholders.actionDescription');
      case 'Dialogue...': return t('editor:placeholders.dialogue');
      case 'Text...': return t('editor:placeholders.general');
      case 'Lyrics...': return t('editor:placeholders.lyrics');
      case 'NAME: Message...': return t('editor:placeholders.textMessage');
      case 'What the player can choose...': return t('editor:placeholders.choice');
      case 'Go to...': return t('editor:placeholders.goTo');
      case 'Cast...': return t('editor:placeholders.castList');
      case 'Body text...': return t('editor:placeholders.bodyText');
      case 'Prose...': return t('editor:placeholders.prose');
      case 'Pre-roll text...': return t('editor:placeholders.preRoll');
      case 'Section name (outline only)': return t('editor:placeholders.section');
      case 'Note (not printed)': return t('editor:placeholders.note');
      case 'What the artist draws in this panel...': return t('editor:placeholders.panelDescription');
      case 'NAME, age. Description.': return t('editor:placeholders.castEntry');
      case 'Setting: where the scene takes place': return t('editor:placeholders.setting');
      case 'At Rise: who is on stage, doing what': return t('editor:placeholders.atRise');
      default: return raw;
    }
  } catch (err) {
    console.warn('[i18n] placeholder lookup failed', err);
    return raw;
  }
}
