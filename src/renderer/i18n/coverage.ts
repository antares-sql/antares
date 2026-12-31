type Messages = { [key: string]: unknown };

/** Texts of a language by their full key, also the ones of the groups inside a group (`database.comparison.yes`) */
export const flattenMessages = (messages: object, prefix = ''): Record<string, string> => {
   const texts: Record<string, string> = {};

   for (const [key, value] of Object.entries(messages as Messages)) {
      if (value && typeof value === 'object') Object.assign(texts, flattenMessages(value, `${prefix}${key}.`));
      else texts[`${prefix}${key}`] = value as string;
   }

   return texts;
};

/** Strings of the reference language (en-US) present in a translation: the missing ones are shown in English */
export const translationCoverage = (reference: object, translation: object) => {
   const translated = flattenMessages(translation);
   const keys = Object.keys(flattenMessages(reference));
   const missing = keys.filter(key => !(key in translated));
   const total = keys.length;
   const present = total - missing.length;

   return { total, present, missing, percentage: total ? present * 100 / total : 0 };
};
