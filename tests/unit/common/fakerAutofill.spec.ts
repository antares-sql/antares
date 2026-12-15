import FakerMethods from 'common/FakerMethods';
import { suggestGenerator } from 'common/libs/fakerAutofill';
import { describe, expect, it } from 'vitest';

describe('suggestGenerator', () => {
   it('picks a generator from the column name', () => {
      expect(suggestGenerator({ name: 'email', type: 'VARCHAR' })).toEqual({ group: 'internet', method: 'email' });
      expect(suggestGenerator({ name: 'customer_email', type: 'VARCHAR' })).toEqual({ group: 'internet', method: 'email' });
      expect(suggestGenerator({ name: 'first_name', type: 'VARCHAR' })).toEqual({ group: 'name', method: 'firstName' });
      expect(suggestGenerator({ name: 'LastName', type: 'VARCHAR' })).toEqual({ group: 'name', method: 'lastName' });
      expect(suggestGenerator({ name: 'phone', type: 'VARCHAR' })).toEqual({ group: 'phone', method: 'phoneNumber' });
      expect(suggestGenerator({ name: 'postal_code', type: 'VARCHAR' })).toEqual({ group: 'address', method: 'zipCode' });
   });

   it('matches whole words only', () => {
      expect(suggestGenerator({ name: 'caption', type: 'VARCHAR', nullable: true })).toBeNull();
   });

   it('falls back to the column type when the name rule does not fit it', () => {
      expect(suggestGenerator({ name: 'email', type: 'INT', nullable: false })).toEqual({ group: 'random', method: 'number' });
   });

   it('fills required columns by type', () => {
      expect(suggestGenerator({ name: 'create_date', type: 'DATETIME', nullable: false })).toEqual({ group: 'date', method: 'past' });
      expect(suggestGenerator({ name: 'misc', type: 'VARCHAR', nullable: false })).toEqual({ group: 'lorem', method: 'word' });
   });

   it('leaves optional columns without a matching name alone', () => {
      expect(suggestGenerator({ name: 'misc', type: 'VARCHAR', nullable: true })).toBeNull();
   });

   it('returns nothing for types without generators', () => {
      expect(suggestGenerator({ name: 'rating', type: 'ENUM', nullable: false })).toBeNull();
   });

   it('suggests only generators of the catalog that fit the column type', () => {
      const names = ['email', 'first_name', 'last_name', 'name', 'username', 'phone', 'city', 'country', 'zip', 'address',
         'url', 'company', 'title', 'description', 'price', 'uuid', 'misc'];
      const types = ['VARCHAR', 'INT', 'DECIMAL', 'DATETIME', 'TIME', 'UUID'];

      for (const name of names) {
         for (const type of types) {
            const suggestion = suggestGenerator({ name, type, nullable: false });
            if (!suggestion) continue;
            const method = FakerMethods._methods.find(m => m.group === suggestion.group && m.name === suggestion.method);
            expect(method, `${name} ${type}`).toBeDefined();
         }
      }
   });
});
