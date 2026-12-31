export const localesNames: Record<string, string> = {
   'en-US': 'English',
   'it-IT': 'Italiano',
   'ar-SA': 'العربية',
   'es-ES': 'Español',
   'fr-FR': 'Français',
   'pt-BR': 'Português (Brasil)',
   'de-DE': 'Deutsch (Deutschland)',
   'vi-VN': 'Tiếng Việt',
   'ja-JP': '日本語',
   'zh-CN': '简体中文',
   'zh-TW': '正體中文',
   'ru-RU': 'Русский',
   'id-ID': 'Bahasa Indonesia',
   'ko-KR': '한국어',
   'nl-NL': 'Nederlands',
   'ca-ES': 'Català',
   'cs-CZ': 'Čeština',
   'uk-UA': 'Українська',
   'uz-UZ': 'O`zbek',
   'he-IL': 'עברית',
   'pl-PL': 'Polski'
};

/**
 * Languages with some texts translated automatically and not reviewed by a person: the settings say it.
 * Remove a language from here once a speaker of it has reviewed all its texts.
 */
export const partiallyAutomaticLocales: string[] = ['fr-FR', 'de-DE', 'es-ES', 'pt-BR', 'zh-CN', 'zh-TW', 'nl-NL', 'pl-PL', 'ru-RU', 'uk-UA', 'cs-CZ', 'ca-ES', 'ja-JP', 'ko-KR', 'vi-VN', 'id-ID', 'uz-UZ', 'he-IL', 'ar-SA'];

/** Languages written right to left (the UI is mirrored for them) */
const rtlLanguages = ['ar', 'fa', 'he', 'ur'];

export const localeDirection = (locale: string): 'rtl' | 'ltr' =>
   rtlLanguages.includes(locale.split('-')[0]) ? 'rtl' : 'ltr';
