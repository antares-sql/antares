/** The comments of routines and events are read from the text of the server: they can have quotes, or the words of its syntax */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { getTestEngines } from './helpers/engines';
import { openPlace, Place } from './helpers/places';

const SCHEMA = 'it_comments';
const COMMENTS = [
   'It\'s \'quoted\'',
   'C:\\new "dir"\\',
   'two\nlines\r\n\tand a tab',
   'DETERMINISTIC NO SQL, SQL SECURITY INVOKER',
   'ENABLE TO DO that, EVERY 2 DAY STARTS \'now\''
];

for (const engine of getTestEngines().filter(({ name }) => ['mysql', 'maria'].includes(name))) {
   describe.sequential(`${engine.name} comments`, () => {
      let place: Place;
      const literal = (text: string) => place.client.dialect.quoteString(text);
      const raw = async (sql: string) => (await place.client.raw(sql, { split: false })).rows;
      const stored = async (table: string, column: string, name: string) =>
         (await raw(`SELECT ${column}_COMMENT AS note FROM information_schema.${table} WHERE ${column}_SCHEMA = '${SCHEMA}' AND ${column}_NAME = '${name}'`))[0].note;

      const objects = {
         procedure: {
            create: (name: string, comment: string) => `CREATE PROCEDURE ${SCHEMA}.${name} () COMMENT ${literal(comment)} SELECT 1 AS a`,
            read: (routine: string) => place.client.getRoutineInformations({ schema: SCHEMA, routine }),
            save: (routine: unknown) => place.client.alterRoutine({ routine }),
            stored: (name: string) => stored('ROUTINES', 'ROUTINE', name)
         },
         function: {
            create: (name: string, comment: string) => `CREATE FUNCTION ${SCHEMA}.${name} () RETURNS INT READS SQL DATA COMMENT ${literal(comment)} RETURN 1`,
            read: (func: string) => place.client.getFunctionInformations({ schema: SCHEMA, func }),
            save: (func: unknown) => place.client.alterFunction({ func }),
            stored: (name: string) => stored('ROUTINES', 'ROUTINE', name)
         },
         event: {
            create: (name: string, comment: string) => `CREATE EVENT ${SCHEMA}.${name} ON SCHEDULE AT '2037-01-01 00:00:00' DISABLE COMMENT ${literal(comment)} DO SELECT 'a DO b'`,
            read: (scheduler: string) => place.client.getEventInformations({ schema: SCHEMA, scheduler }),
            save: (scheduler: unknown) => place.client.alterEvent({ scheduler }),
            stored: (name: string) => stored('EVENTS', 'EVENT', name)
         }
      };

      beforeAll(async () => {
         place = await openPlace(engine, SCHEMA);
         await place.reset();
      });
      afterAll(() => place?.close());

      it.each(Object.keys(objects).flatMap(type => COMMENTS.map((comment, i) => ({ type, comment, name: `${type}_${i}` }))))('$type: $comment', async ({ type, comment, name }) => {
         const object = objects[type as keyof typeof objects];
         await raw(object.create('plain', 'plain'));
         const plain = await object.read('plain');
         await raw(`DROP ${type} ${SCHEMA}.plain`);

         await raw(object.create(name, comment));
         const infos = await object.read(name);
         expect.soft(infos).toEqual({ ...plain, name, comment });
         await object.save({ ...infos, schema: SCHEMA, oldName: name });
         expect.soft(await object.stored(name)).toBe(comment);
         expect(await object.read(name)).toEqual({ ...plain, name, comment });
      });
   });
}
