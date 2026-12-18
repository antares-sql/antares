type Messages = Record<string, Record<string, unknown>>;

/** Strings of the reference language (en-US) present in a translation: the missing ones are shown in English */
export const translationCoverage = (reference: Messages, translation: Messages) => {
   let total = 0;
   let present = 0;

   for (const [group, terms] of Object.entries(reference)) {
      for (const term of Object.keys(terms)) {
         total++;
         if (translation[group] && term in translation[group]) present++;
      }
   }

   return { total, present, percentage: total ? present * 100 / total : 0 };
};
