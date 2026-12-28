import { isSymbol, Token } from './tokens';

/**
 * MySQL writes every parenthesis of an expression, MariaDB only the ones it needs: `((a > 0) and (b > 0))` and
 * `a > 0 and b > 0`. The ones that change nothing are left out, by the precedence of the operators around them.
 */

type Node = Token | Node[];

const isGroup = (node: Node | undefined): node is Node[] => Array.isArray(node);
const isOneOf = (node: Node | undefined, words: string[]): node is Token => !!node && !isGroup(node) && node.type === 'word' && words.includes(node.text.toLowerCase());
const symbolOf = (node: Node | undefined) => node && !isGroup(node) && node.type === 'symbol' ? node.text : '';

const OR = 1;
const AND = 3;
const WORDS: Record<string, number> = {
   or: OR, xor: 2, and: AND, not: 4, between: 5, is: 6, like: 6, regexp: 6, rlike: 6, in: 6, escape: 6, div: 11, mod: 11, binary: 15, collate: 15
};
const SYMBOLS: Record<string, number> = { '=': 6, '<': 6, '>': 6, '!': 6, '|': 7, '&': 8, '-': 10, '+': 10, '*': 11, '/': 11, '%': 11, '^': 12, '~': 13 };
const UNARY = 13;

/** An expression starts after these, and ends before the others */
const BEFORE = ['select', 'distinct', 'where', 'on', 'having', 'by', 'when', 'then', 'else', 'case'];
const AFTER = ['as', 'from', 'where', 'group', 'order', 'having', 'limit', 'when', 'then', 'else', 'end', 'join', 'left', 'right', 'inner', 'cross', 'union', 'asc', 'desc'];

/** Precedence of the operator at a position, null if it's not one */
function precedenceAt (nodes: Node[], i: number): number | null {
   const node = nodes[i];
   if (!node || isGroup(node)) return null;
   if (node.type === 'word') {
      const word = node.text.toLowerCase();
      // IS NOT NULL, NOT IN, NOT LIKE
      if (word === 'not' && (isOneOf(nodes[i - 1], ['is']) || isOneOf(nodes[i + 1], ['in', 'like', 'between', 'regexp', 'rlike']))) return WORDS.is;
      return Object.hasOwn(WORDS, word) ? WORDS[word] : null;
   }
   const symbol = symbolOf(node);
   if (!Object.hasOwn(SYMBOLS, symbol)) return null;
   const isDouble = symbolOf(nodes[i - 1]) === symbol || symbolOf(nodes[i + 1]) === symbol;
   if (isDouble && symbol === '|') return OR;
   if (isDouble && symbol === '&') return AND;
   if (isDouble && (symbol === '<' || symbol === '>')) return 9;
   if (symbol === '-' || symbol === '+') {
      const previous = nodes[i - 1];
      const isBinary = isGroup(previous) || (!!previous && previous.type !== 'symbol' && precedenceAt(nodes, i - 1) === null && !isOneOf(previous, BEFORE));
      return isBinary ? SYMBOLS[symbol] : UNARY;
   }
   return SYMBOLS[symbol];
}

/** The weakest operator of a group, null if it's not only an expression */
function weakest (nodes: Node[]): number | null {
   if (!nodes.length || isOneOf(nodes[0], ['select', 'with', 'values'])) return null;
   let result = Infinity;
   let cases = 0; // What is between CASE and END is closed in it
   for (const [i, node] of nodes.entries()) {
      if (symbolOf(node) === ',') return null;
      if (isOneOf(node, ['case'])) cases++;
      else if (isOneOf(node, ['end'])) cases--;
      else if (!cases) {
         if (isOneOf(node, ['join', 'on', 'as', 'from'])) return null;
         result = Math.min(result, precedenceAt(nodes, i) ?? Infinity);
      }
   }
   return result;
}

function isRedundant (nodes: Node[], i: number): boolean {
   const inside = weakest(nodes[i] as Node[]);
   if (inside === null) return false;

   const [before, after] = [nodes[i - 1], nodes[i + 1]];
   const left = !before || symbolOf(before) === ',' || isOneOf(before, BEFORE) ? 0 : isOneOf(before, ['in']) ? null : precedenceAt(nodes, i - 1);
   const right = !after || symbolOf(after) === ',' || isOneOf(after, AFTER) ? 0 : precedenceAt(nodes, i + 1);
   if (left === null || right === null) return false; // f(a), IN (1): they are something else

   // a AND (b AND c), but not in a BETWEEN, that has an AND of its own. Any other operator goes from left to right
   const isAssociative = (inside === AND || inside === OR) && !nodes.some(node => isOneOf(node, ['between'])) && !(nodes[i] as Node[]).some(node => isOneOf(node, ['between']));
   return (inside > left || (isAssociative && inside === left)) && inside >= right;
}

function simplify (nodes: Node[]): Node[] {
   const result = nodes.map(node => isGroup(node) ? simplify(node) : node);
   for (let i = 0; i < result.length; i++)
      if (isGroup(result[i]) && isRedundant(result, i)) result.splice(i, 1, ...result[i] as Node[]);
   return result;
}

function toTree (tokens: Token[]): Node[] | null {
   const root: Node[] = [];
   const open = [root];
   for (const token of tokens) {
      if (isSymbol(token, '(')) {
         const group: Node[] = [];
         open[open.length - 1].push(group);
         open.push(group);
      }
      else if (isSymbol(token, ')')) {
         open.pop();
         if (!open.length) return null;
      }
      else open[open.length - 1].push(token);
   }
   return open.length === 1 ? root : null;
}

/** The ones written again are not in the text */
const parenthesis = (text: string): Token => ({ type: 'symbol', text, start: 0, end: 0 });
const flatten = (nodes: Node[]): Token[] => nodes.flatMap((node): Token[] => isGroup(node) ? [parenthesis('('), ...flatten(node), parenthesis(')')] : [node]);

export function withoutRedundantParentheses (tokens: Token[]): Token[] {
   const tree = toTree(tokens);
   return tree ? flatten(simplify(tree)) : tokens;
}
