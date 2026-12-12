import { describe, expect, it } from 'vitest';

import { scriptContextOf, withScriptContext } from '../../../src/main/libs/db/core/scriptError';

const context = { statementIndex: 2, statementCount: 3, statement: 'SELECT * FROM flim', results: [] as never[] };

describe('withScriptContext', () => {
   it('attaches where the script stopped to the original error, which keeps its message and properties', () => {
      const original = Object.assign(new Error('relation "flim" does not exist'), { code: '42P01' });
      const err = withScriptContext(original, context);

      expect(err).toBe(original);
      expect(err.toString()).toBe('Error: relation "flim" does not exist');
      expect((err as Error & { code: string }).code).toBe('42P01');
      expect(scriptContextOf(err)).toEqual(context);
   });

   it('keeps the text of errors thrown as strings', () => {
      const err = withScriptContext('Invalid object name', context);
      expect(err.toString()).toBe('Invalid object name');
      expect(scriptContextOf(err)).toEqual(context);
   });

   it('keeps the context of the first statement that failed', () => {
      const err = withScriptContext(withScriptContext(new Error('x'), context), { ...context, statementIndex: 3 });
      expect(scriptContextOf(err).statementIndex).toBe(2);
   });

   it('finds no context on other errors', () => {
      expect(scriptContextOf(new Error('x'))).toBeNull();
      expect(scriptContextOf('x')).toBeNull();
   });
});
