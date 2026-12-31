import { flattenMessages, translationCoverage } from '../src/renderer/i18n/coverage';
import { enUS } from '../src/renderer/i18n/en-US';
import { localesNames } from '../src/renderer/i18n/supported-locales';
const locale = process.argv[2];

const messagesOf = (code: string): object => require(`../src/renderer/i18n/${code}`)[code.replace('-', '')];

if (!locale) {
   console.log('Please specify locale code as first argument (all = the missing strings of every language).');
   process.exit();
}

if (locale === 'all') {
   for (const code of Object.keys(localesNames).filter(code => code !== 'en-US')) {
      const { missing } = translationCoverage(enUS, messagesOf(code));
      console.log(`${code}: ${missing.length} missing`, missing.join(' '));
   }
   process.exit();
}

if (!Object.keys(localesNames).includes(locale)) {
   console.log(`Translation ${locale} not found in supported locales.`);
   process.exit();
}

console.log('Checking missing translations for:', locale);

const translated = flattenMessages(messagesOf(locale));

for (const [key, text] of Object.entries(flattenMessages(enUS))) {
   if (!(key in translated))
      console.log(`Translation "\u001b[33m${key}\u001b[0m" missing!`);
   else if (translated[key] === text)
      console.log(`Term "\u001b[36m${key}\u001b[0m" not translated!`);
}

const { total, present, percentage } = translationCoverage(enUS, messagesOf(locale));
console.log(present, 'of', total, 'strings are present in', locale, `(\u001b[32m${percentage.toFixed(1)}%\u001b[0m)`);
