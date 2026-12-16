/** Languages a script's dialogue and passages can be marked as, with their own-script names. */
export interface LanguageOption {
  code: string | null;
  label: string;
  dir: 'ltr' | 'rtl';
}

// i18n-ignore-start: dialogue-line language names are shown in their own script (autonyms) on purpose, so a writer finds their language whatever the interface language is
export const SCRIPT_LANGUAGES: LanguageOption[] = [
  { code: null, label: 'Default', dir: 'ltr' }, // shown as common:default
  { code: 'en', label: 'English', dir: 'ltr' },
  { code: 'hi', label: 'Hindi (हिन्दी)', dir: 'ltr' },
  { code: 'bn', label: 'Bengali (বাংলা)', dir: 'ltr' },
  { code: 'ta', label: 'Tamil (தமிழ்)', dir: 'ltr' },
  { code: 'te', label: 'Telugu (తెలుగు)', dir: 'ltr' },
  { code: 'kn', label: 'Kannada (ಕನ್ನಡ)', dir: 'ltr' },
  { code: 'ml', label: 'Malayalam (മലയാളം)', dir: 'ltr' },
  { code: 'gu', label: 'Gujarati (ગુજરાતી)', dir: 'ltr' },
  { code: 'pa', label: 'Punjabi (ਪੰਜਾਬੀ)', dir: 'ltr' },
  { code: 'mr', label: 'Marathi (मराठी)', dir: 'ltr' },
  { code: 'or', label: 'Odia (ଓଡ଼ିଆ)', dir: 'ltr' },
  { code: 'ur', label: 'Urdu (اردو)', dir: 'rtl' },
  { code: 'ar', label: 'Arabic (العربية)', dir: 'rtl' },
  { code: 'fa', label: 'Persian (فارسی)', dir: 'rtl' },
  { code: 'he', label: 'Hebrew (עברית)', dir: 'rtl' },
  { code: 'ja', label: 'Japanese (日本語)', dir: 'ltr' },
  { code: 'zh', label: 'Chinese (中文)', dir: 'ltr' },
  { code: 'ko', label: 'Korean (한국어)', dir: 'ltr' },
  { code: 'th', label: 'Thai (ไทย)', dir: 'ltr' },
  { code: 'fr', label: 'French', dir: 'ltr' },
  { code: 'es', label: 'Spanish', dir: 'ltr' },
  { code: 'pt', label: 'Portuguese', dir: 'ltr' },
  { code: 'de', label: 'German', dir: 'ltr' },
  { code: 'it', label: 'Italian', dir: 'ltr' },
  { code: 'nl', label: 'Dutch', dir: 'ltr' },
  { code: 'sv', label: 'Swedish', dir: 'ltr' },
  { code: 'pl', label: 'Polish', dir: 'ltr' },
  { code: 'tr', label: 'Turkish', dir: 'ltr' },
  { code: 'ru', label: 'Russian', dir: 'ltr' },
];
// i18n-ignore-end
