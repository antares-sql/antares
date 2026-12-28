import { DiffObject, SchemaDiff } from 'common/interfaces/schemaDiff';

/** What is not the same, a line for each thing */
export const describeDiff = ({ objects }: SchemaDiff) => objects
   .filter(({ status }) => status !== 'equal')
   .flatMap(({ type, name, status, risk, changes, properties }: DiffObject) => [
      [type, name, status, risk, ...properties.map(property => property.name)].join(' '),
      ...changes.map(change => ['  ' + change.kind, change.name, change.status, change.risk, ...change.properties.map(property => property.name)].join(' '))
   ]);
