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
  { code: 'hi', label: 'Hindi (\u0939\u093F\u0928\u094D\u0926\u0940)', dir: 'ltr' },
  { code: 'bn', label: 'Bengali (\u09AC\u09BE\u0982\u09B2\u09BE)', dir: 'ltr' },
  { code: 'ta', label: 'Tamil (\u0BA4\u0BAE\u0BBF\u0BB4\u0BCD)', dir: 'ltr' },
  { code: 'te', label: 'Telugu (\u0C24\u0C46\u0C32\u0C41\u0C17\u0C41)', dir: 'ltr' },
  { code: 'kn', label: 'Kannada (\u0C95\u0CA8\u0CCD\u0CA8\u0CA1)', dir: 'ltr' },
  { code: 'ml', label: 'Malayalam (\u0D2E\u0D32\u0D2F\u0D3E\u0D33\u0D02)', dir: 'ltr' },
  { code: 'gu', label: 'Gujarati (\u0A97\u0AC1\u0A9C\u0AB0\u0ABE\u0AA4\u0AC0)', dir: 'ltr' },
  { code: 'pa', label: 'Punjabi (\u0A2A\u0A70\u0A1C\u0A3E\u0A2C\u0A40)', dir: 'ltr' },
  { code: 'mr', label: 'Marathi (\u092E\u0930\u093E\u0920\u0940)', dir: 'ltr' },
  { code: 'ar', label: 'Arabic (\u0627\u0644\u0639\u0631\u0628\u064A\u0629)', dir: 'rtl' },
  { code: 'he', label: 'Hebrew (\u05E2\u05D1\u05E8\u05D9\u05EA)', dir: 'rtl' },
  { code: 'ja', label: 'Japanese (\u65E5\u672C\u8A9E)', dir: 'ltr' },
  { code: 'zh', label: 'Chinese (\u4E2D\u6587)', dir: 'ltr' },
  { code: 'ko', label: 'Korean (\uD55C\uAD6D\uC5B4)', dir: 'ltr' },
  { code: 'th', label: 'Thai (\u0E44\u0E17\u0E22)', dir: 'ltr' },
  { code: 'fr', label: 'French', dir: 'ltr' },
  { code: 'es', label: 'Spanish', dir: 'ltr' },
  { code: 'de', label: 'German', dir: 'ltr' },
  { code: 'ru', label: 'Russian', dir: 'ltr' },
];
// i18n-ignore-end
