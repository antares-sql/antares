import { PlanDetail, PlanNode, QueryPlan } from '../../interfaces/explain';

/**
 * Plan of Firebird as the driver gives it: the legacy text, one "PLAN ..." line per query block (subqueries first).
 * No rows, costs or timings: only the joins, sorts and table accesses.
 *
 *    plan   := PLAN expr
 *    expr   := (JOIN | SORT | MERGE | HASH) ( expr, ... ) | ( expr, ... ) | access
 *    access := name... (NATURAL | INDEX (index, ...) | ORDER index [INDEX (index, ...)])
 */

const OPERATORS: Record<string, string> = {
   JOIN: 'Nested loop join',
   HASH: 'Hash join',
   MERGE: 'Merge join',
   SORT: 'Sort'
};

type Token = { text: string; quoted?: boolean };

function tokenize (text: string): Token[] {
   const tokens: Token[] = [];
   const re = /\s*(?:"((?:[^"]|"")*)"|([(),])|([^\s(),"]+))/y;
   let match: RegExpExecArray;
   while (re.lastIndex < text.length && (match = re.exec(text))) {
      if (match[1] !== undefined) tokens.push({ text: match[1].replace(/""/g, '"'), quoted: true });
      else if (match[2] || match[3]) tokens.push({ text: match[2] || match[3] });
   }
   if (re.lastIndex < text.trimEnd().length) throw new Error('Unexpected plan text');
   return tokens;
}

function parseLine (tokens: Token[]): PlanNode {
   let pos = 0;
   const peek = (offset = 0) => tokens[pos + offset];
   const isWord = (word: string, offset = 0) => peek(offset) && !peek(offset).quoted && peek(offset).text.toUpperCase() === word;
   const expect = (text: string) => {
      if (!isWord(text)) throw new Error(`Expected ${text}`);
      pos++;
   };
   const name = () => {
      const token = peek();
      if (!token || (!token.quoted && /^[(),]$/.test(token.text))) throw new Error('Expected a name');
      pos++;
      return token.text;
   };
   const names = () => {
      const list: string[] = [];
      expect('(');
      do list.push(name()); while (isWord(',') && ++pos);
      expect(')');
      return list;
   };
   const list = () => {
      const items: PlanNode[] = [];
      expect('(');
      do items.push(expr()); while (isWord(',') && ++pos);
      expect(')');
      return items;
   };

   const access = (): PlanNode => {
      const object: string[] = [];
      while (peek() && !(['NATURAL', 'INDEX', 'ORDER'].some(word => isWord(word)) && object.length))
         object.push(name());
      const details: PlanDetail[] = [];
      const node: PlanNode = { operation: '', object: object.join(' '), details, children: [] };

      if (isWord('NATURAL')) {
         pos++;
         node.operation = 'Full table scan';
      }
      else if (isWord('INDEX')) {
         pos++;
         node.operation = 'Index lookup';
         node.index = names().join(', ');
      }
      else {
         expect('ORDER');
         node.operation = 'Index order scan';
         node.index = name();
         if (isWord('INDEX')) {
            pos++;
            details.push({ label: 'Filter indexes', value: names().join(', ') });
         }
      }
      return node;
   };

   function expr (): PlanNode {
      const operator = peek() && !peek().quoted && OPERATORS[peek().text.toUpperCase()];
      if (operator && isWord('(', 1)) {
         pos++;
         return { operation: operator, details: [], children: list() };
      }
      if (isWord('(')) {
         const items = list();
         return items.length === 1 ? items[0] : { operation: OPERATORS.JOIN, details: [], children: items };
      }
      return access();
   }

   expect('PLAN');
   const node = expr();
   if (pos < tokens.length) throw new Error('Unexpected plan text');
   return node;
}

export function parseFirebirdPlan (text: string): QueryPlan {
   const lines = String(text ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
   const root: PlanNode = { operation: 'Query', details: [{ label: 'Plan', value: lines.join('\n') }], children: [] };

   for (const line of lines) {
      try {
         root.children.push(parseLine(tokenize(line)));
      }
      catch {
         root.children.push({ operation: line, details: [], children: [] });
      }
   }

   return { root, analyzed: false };
}
