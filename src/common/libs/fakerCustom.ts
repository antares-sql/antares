import { type Faker, faker as englishFaker } from '@faker-js/faker';
import { formatDateTime } from 'common/libs/dates';

type FakerParams = Record<string, number>;
export type FakeValue = string | number | boolean | Date;
type FakerGenerator = (faker: Faker, params?: FakerParams) => FakeValue;

const time = (date: Date) => formatDateTime(date, 'HH:mm:ss');

// Faker 6 defaults (0-99999): from Faker 8 the maximum is Number.MAX_SAFE_INTEGER, too big for INT columns
const numberRange = (params?: FakerParams) => {
   const min = params?.min ?? 0;
   return { min, max: params?.max ?? Math.max(min, 99999) };
};

/**
 * Fake value generators by group and method, as listed in common/FakerMethods.ts.
 * Group and method names are Antares' own (they are also the i18n keys of `faker.*`)
 * and stay stable across Faker versions: only this map follows the Faker API.
 */
export const fakerGenerators: Record<string, Record<string, FakerGenerator>> = {
   address: {
      zipCode: f => f.location.zipCode(),
      city: f => f.location.city(),
      streetName: f => f.location.street(),
      streetAddress: f => f.location.streetAddress(),
      secondaryAddress: f => f.location.secondaryAddress(),
      county: f => f.location.county(),
      country: f => f.location.country(),
      countryCode: f => f.location.countryCode(),
      state: f => f.location.state(),
      stateAbbr: f => f.location.state({ abbreviated: true }),
      latitude: f => String(f.location.latitude()),
      longitude: f => String(f.location.longitude()),
      direction: f => f.location.direction(),
      cardinalDirection: f => f.location.cardinalDirection(),
      ordinalDirection: f => f.location.ordinalDirection(),
      timeZone: f => f.location.timeZone()
   },
   commerce: {
      color: f => f.color.human(),
      department: f => f.commerce.department(),
      productName: f => f.commerce.productName(),
      price: f => f.commerce.price(),
      productAdjective: f => f.commerce.productAdjective(),
      productMaterial: f => f.commerce.productMaterial(),
      product: f => f.commerce.product(),
      productDescription: f => f.commerce.productDescription()
   },
   company: {
      companyName: f => f.company.name(),
      catchPhrase: f => f.company.catchPhrase(),
      bs: f => f.company.buzzPhrase(),
      catchPhraseAdjective: f => f.company.catchPhraseAdjective(),
      catchPhraseDescriptor: f => f.company.catchPhraseDescriptor(),
      catchPhraseNoun: f => f.company.catchPhraseNoun(),
      bsAdjective: f => f.company.buzzAdjective(),
      bsBuzz: f => f.company.buzzVerb(),
      bsNoun: f => f.company.buzzNoun()
   },
   database: {
      column: f => f.database.column(),
      type: f => f.database.type(),
      collation: f => f.database.collation(),
      engine: f => f.database.engine()
   },
   date: {
      now: () => formatDateTime(new Date(), 'YYYY-MM-DD HH:mm:ss'),
      past: f => f.date.past(),
      future: f => f.date.future(),
      recent: f => f.date.recent(),
      soon: f => f.date.soon(),
      month: f => f.date.month(),
      weekday: f => f.date.weekday()
   },
   finance: {
      account: f => f.finance.accountNumber(),
      accountName: f => f.finance.accountName(),
      routingNumber: f => f.finance.routingNumber(),
      mask: f => f.string.numeric(4),
      amount: f => f.finance.amount(),
      transactionType: f => f.finance.transactionType(),
      currencyCode: f => f.finance.currencyCode(),
      currencyName: f => f.finance.currencyName(),
      currencySymbol: f => f.finance.currencySymbol(),
      bitcoinAddress: f => f.finance.bitcoinAddress(),
      litecoinAddress: f => f.finance.litecoinAddress(),
      creditCardNumber: f => f.finance.creditCardNumber(),
      creditCardCVV: f => f.finance.creditCardCVV(),
      ethereumAddress: f => f.finance.ethereumAddress(),
      iban: f => f.finance.iban(),
      bic: f => f.finance.bic(),
      transactionDescription: f => f.finance.transactionDescription()
   },
   git: {
      branch: f => f.git.branch(),
      commitEntry: f => f.git.commitEntry(),
      commitMessage: f => f.git.commitMessage(),
      commitSha: f => f.git.commitSha(),
      shortSha: f => f.git.commitSha({ length: 7 })
   },
   hacker: {
      abbreviation: f => f.hacker.abbreviation(),
      adjective: f => f.hacker.adjective(),
      noun: f => f.hacker.noun(),
      verb: f => f.hacker.verb(),
      ingverb: f => f.hacker.ingverb(),
      phrase: f => f.hacker.phrase()
   },
   internet: {
      email: f => f.internet.email(),
      exampleEmail: f => f.internet.exampleEmail(),
      userName: f => f.internet.username(),
      protocol: f => f.internet.protocol(),
      url: f => f.internet.url(),
      domainName: f => f.internet.domainName(),
      domainSuffix: f => f.internet.domainSuffix(),
      domainWord: f => f.internet.domainWord(),
      ip: f => f.internet.ip(),
      ipv6: f => f.internet.ipv6(),
      userAgent: f => f.internet.userAgent(),
      color: f => f.color.rgb(),
      mac: f => f.internet.mac(),
      password: f => f.internet.password()
   },
   lorem: {
      word: f => f.lorem.word(),
      words: f => f.lorem.words(),
      sentence: f => f.lorem.sentence(),
      slug: f => f.lorem.slug(),
      sentences: f => f.lorem.sentences(),
      paragraph: f => f.lorem.paragraph(),
      paragraphs: f => f.lorem.paragraphs(),
      text: f => f.lorem.text(),
      lines: f => f.lorem.lines()
   },
   music: {
      genre: f => f.music.genre()
   },
   name: {
      firstName: f => f.person.firstName(),
      lastName: f => f.person.lastName(),
      middleName: f => f.person.middleName(),
      findName: f => f.person.fullName(),
      jobTitle: f => f.person.jobTitle(),
      gender: f => f.person.gender(),
      prefix: f => f.person.prefix(),
      suffix: f => f.person.suffix(),
      jobDescriptor: f => f.person.jobDescriptor(),
      jobArea: f => f.person.jobArea(),
      jobType: f => f.person.jobType()
   },
   phone: {
      phoneNumber: f => f.phone.number()
   },
   random: {
      number: (f, params) => f.number.int(numberRange(params)),
      float: (f, params) => f.number.float({ ...numberRange(params), fractionDigits: 2 }),
      uuid: f => f.string.uuid(),
      boolean: f => f.datatype.boolean(),
      word: f => f.word.sample(),
      words: f => f.word.words(),
      alpha: f => f.string.alpha(),
      alphaNumeric: f => f.string.alphanumeric(),
      hexaDecimal: f => f.string.hexadecimal()
   },
   system: {
      fileName: f => f.system.fileName(),
      commonFileName: f => f.system.commonFileName(),
      mimeType: f => f.system.mimeType(),
      commonFileType: f => f.system.commonFileType(),
      commonFileExt: f => f.system.commonFileExt(),
      fileType: f => f.system.fileType(),
      fileExt: f => f.system.fileExt(),
      directoryPath: f => f.system.directoryPath(),
      filePath: f => f.system.filePath(),
      semver: f => f.system.semver()
   },
   time: {
      now: () => time(new Date()),
      recent: f => time(f.date.recent()),
      random: f => time(f.date.anytime())
   },
   vehicle: {
      vehicle: f => f.vehicle.vehicle(),
      manufacturer: f => f.vehicle.manufacturer(),
      model: f => f.vehicle.model(),
      type: f => f.vehicle.type(),
      fuel: f => f.vehicle.fuel(),
      vin: f => f.vehicle.vin(),
      color: f => f.vehicle.color()
   }
};

export const fakeValue = (faker: Faker, group: string, method: string, params?: FakerParams): FakeValue => {
   const generator = fakerGenerators[group]?.[method];
   if (!generator) throw new Error(`Unknown fake data method: ${group}.${method}`);

   try {
      return generator(faker, params);
   }
   catch (err) {
      // Some locales mark data as not applicable (e.g. person.suffix in Italian) and Faker throws:
      // fall back to English, as Faker 6 did
      if (faker !== englishFaker && /aren't applicable to this locale/.test(err?.message))
         return generator(englishFaker, params);
      throw err;
   }
};
