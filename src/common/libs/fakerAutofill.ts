import FakerMethods from 'common/FakerMethods';
import { BINARY, BLOB, DATE, DATETIME, FLOAT, LONG_TEXT, NUMBER, TEXT, TIME, UUID } from 'common/fieldTypes';

interface ColumnLike {
   name: string;
   type: string;
   nullable?: boolean;
   key?: string;
}

export interface GeneratorRef {
   group: string;
   method: string;
}

/** Kind of value of a column, as the fake data catalog (`FakerMethods`) classifies methods */
export function fakerType (field: { type: string; key?: string }): string {
   if ([...TEXT, ...LONG_TEXT].includes(field.type)) return 'string';
   if (NUMBER.includes(field.type)) return 'number';
   if (FLOAT.includes(field.type)) return 'float';
   if ([...DATE, ...DATETIME].includes(field.type)) return 'datetime';
   if (TIME.includes(field.type)) return 'time';
   if (UUID.includes(field.type) || ([...BLOB, ...BINARY].includes(field.type) && field.key === 'pri')) return 'uuid';
   return 'none';
}

/**
 * Generators guessed from the column name, in order. Patterns match whole words of the name
 * (`first_name`, `firstName` and `FIRST-NAME` are all `_first_name_`).
 */
const nameRules: [RegExp, string][] = [
   [/_e_?mail_/, 'internet.email'],
   [/_(first_?name|given_?name|forename)_/, 'name.firstName'],
   [/_(last_?name|surname|family_?name)_/, 'name.lastName'],
   [/_(user_?name|login)_/, 'internet.userName'],
   [/^_name_$|_(full_?name|display_?name)_/, 'name.findName'],
   [/_(phone|mobile|tel|telephone)_/, 'phone.phoneNumber'],
   [/_(city|town)_/, 'address.city'],
   [/_country_/, 'address.country'],
   [/_(zip|postal|post_?code|cap)_/, 'address.zipCode'],
   [/_(address|street)_/, 'address.streetAddress'],
   [/_(url|website|homepage)_/, 'internet.url'],
   [/_company_/, 'company.companyName'],
   [/_(title|subject)_/, 'lorem.sentence'],
   [/_(description|notes?|comment|body)_/, 'lorem.paragraph'],
   [/_(price|amount|total|cost)_/, 'commerce.price'],
   [/_(uuid|guid)_/, 'random.uuid']
];

/** Generator of each kind of value, for required columns whose name says nothing */
const typeFallbacks: Record<string, string> = {
   string: 'lorem.word',
   number: 'random.number',
   float: 'random.float',
   datetime: 'date.past',
   time: 'time.recent',
   uuid: 'random.uuid'
};

const words = (name: string) => '_' + name
   .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
   .toLowerCase()
   .split(/[^a-z0-9]+/)
   .filter(Boolean)
   .join('_') + '_';

const fits = (generator: string, type: string) => {
   const [group, method] = generator.split('.');
   return FakerMethods._methods.some(m => m.group === group && m.name === method && m.types.includes(type));
};

const toRef = (generator: string): GeneratorRef => {
   const [group, method] = generator.split('.');
   return { group, method };
};

/**
 * Fake data generator for a column, from its name (`email`, `first_name`...) or, for required columns, from its type.
 * `null` when nothing fits: the column is left as it is.
 */
export function suggestGenerator (field: ColumnLike): GeneratorRef | null {
   const type = fakerType(field);
   const name = words(field.name);

   for (const [pattern, generator] of nameRules) {
      if (pattern.test(name) && fits(generator, type))
         return toRef(generator);
   }

   if (!field.nullable && typeFallbacks[type] && fits(typeFallbacks[type], type))
      return toRef(typeFallbacks[type]);

   return null;
}
