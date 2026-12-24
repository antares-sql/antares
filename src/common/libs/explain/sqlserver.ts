import { PlanDetail, PlanNode, QueryPlan } from '../../interfaces/explain';

/**
 * Showplan XML of SQL Server: SET SHOWPLAN_XML (estimated) or SET STATISTICS XML (with the real counters). Each RelOp
 * is a step: its physical operator, the estimated rows of one execution, the cost of its subtree, the object it reads
 * and, with the counters, the rows, executions and elapsed time of every thread.
 */

interface XmlElement {
   name: string;
   attributes: Record<string, string>;
   children: XmlElement[];
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: '\'' };
const decode = (text: string) => text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (match, entity: string) => entity[0] === '#'
   ? String.fromCodePoint(entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1)))
   : ENTITIES[entity] ?? match);

/** Elements and attributes of a well-formed document; text, comments and declarations are skipped */
function parseXml (xml: string): XmlElement {
   const root: XmlElement = { name: '', attributes: {}, children: [] };
   const stack = [root];
   const tags = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;

   for (const [, closing, name, attributes, selfClosing] of xml.matchAll(tags)) {
      if (!name) continue;
      if (closing) {
         if (stack.length > 1) stack.pop();
         continue;
      }
      const element: XmlElement = { name: name.replace(/^.*:/, ''), attributes: {}, children: [] };
      for (const [, key, double, single] of attributes.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
         element.attributes[key] = decode(double ?? single);
      stack[stack.length - 1].children.push(element);
      if (!selfClosing) stack.push(element);
   }
   return root;
}

/** Descendants with a name, not looking inside the elements named in `stop` */
function descendants (element: XmlElement, name: string, stop: string[] = []): XmlElement[] {
   return element.children.flatMap(child => child.name === name
      ? [child]
      : stop.includes(child.name) ? [] : descendants(child, name, stop));
}

const num = (value: string | undefined) => (value === undefined || value === '' || Number.isNaN(Number(value)) ? undefined : Number(value));
const unbracket = (name: string | undefined) => name?.replace(/^\[|\]$/g, '').replace(/\]\]/g, ']');

/** The conditions of the step itself (not of the steps under it), as SQL Server writes them */
function conditions (relOp: XmlElement, element: string): string | undefined {
   const strings = descendants(relOp, element, ['RelOp'])
      // The outer expression only: the ones inside it are its parts
      .flatMap(found => [found, ...descendants(found, 'ScalarOperator', ['RelOp', 'ScalarOperator'])])
      .map(found => found.attributes.ScalarString)
      .filter(Boolean);
   return strings.length ? [...new Set(strings)].join(' AND ') : undefined;
}

const COMPARISONS: Record<string, string> = { EQ: '=', GT: '>', GE: '>=', LT: '<', LE: '<=', IS: 'IS', 'IS NOT': 'IS NOT' };

/** Seek keys as a condition: "f.id > (10)" (column, comparison and value are apart in the XML) */
function seekKeys (relOp: XmlElement): string | undefined {
   const ranges = descendants(relOp, 'SeekPredicates', ['RelOp'])
      .flatMap(found => [...descendants(found, 'Prefix'), ...descendants(found, 'StartRange'), ...descendants(found, 'EndRange')]);
   const keys = ranges.flatMap(range => {
      const columns = descendants(range, 'RangeColumns').flatMap(found => descendants(found, 'ColumnReference'))
         .map(({ attributes }) => [unbracket(attributes.Alias ?? attributes.Table), attributes.Column].filter(Boolean).join('.'));
      const values = descendants(range, 'RangeExpressions').flatMap(found => descendants(found, 'ScalarOperator', ['ScalarOperator']))
         .map(({ attributes }) => attributes.ScalarString ?? '?');
      const comparison = COMPARISONS[range.attributes.ScanType] ?? range.attributes.ScanType ?? '=';
      return columns.map((column, index) => `${column} ${comparison} ${values[index] ?? '?'}`);
   });
   return keys.length ? keys.join(' AND ') : undefined;
}

function step (relOp: XmlElement): PlanNode {
   const { PhysicalOp: physical = '', LogicalOp: logical, EstimateRows, EstimatedTotalSubtreeCost } = relOp.attributes;
   const details: PlanDetail[] = [];
   const add = (label: string, value: string | undefined) => {
      if (value) details.push({ label, value });
   };

   const object = descendants(relOp, 'Object', ['RelOp'])[0]?.attributes;
   const table = unbracket(object?.Table);
   const alias = unbracket(object?.Alias);

   add('Seek', seekKeys(relOp));
   add('Predicate', conditions(relOp, 'Predicate'));
   add('Order by', descendants(relOp, 'OrderByColumn', ['RelOp'])
      .map(column => {
         const reference = descendants(column, 'ColumnReference')[0]?.attributes;
         return reference ? `${reference.Column}${column.attributes.Ascending === '0' ? ' DESC' : ''}` : '';
      })
      .filter(Boolean)
      .join(', ') || undefined);
   if (object) add('Table', [object.Database, object.Schema, object.Table].filter(Boolean).map(unbracket).join('.'));
   add('Execution mode', relOp.attributes.EstimatedExecutionMode);
   if (relOp.attributes.Parallel === '1' || relOp.attributes.Parallel === 'true') add('Parallel', '✓');
   add('Warnings', descendants(relOp, 'Warnings', ['RelOp'])
      .flatMap(warnings => warnings.children.map(warning => warning.name.replace(/([a-z])([A-Z])/g, '$1 $2')))
      .join(', ') || undefined);

   const threads = descendants(relOp, 'RunTimeCountersPerThread', ['RelOp']);
   const total = (key: string) => threads.reduce((sum, thread) => sum + (num(thread.attributes[key]) ?? 0), 0);
   const elapsed = threads.map(thread => num(thread.attributes.ActualElapsedms)).filter(value => value !== undefined);

   return {
      operation: logical && logical !== physical && !physical.includes(logical) ? `${physical} (${logical})` : physical,
      object: table ? alias && alias !== table ? `${table} ${alias}` : table : undefined,
      index: unbracket(object?.Index),
      estimatedRows: num(EstimateRows),
      cost: num(EstimatedTotalSubtreeCost),
      actualRows: threads.length ? total('ActualRows') : undefined,
      loops: threads.length ? total('ActualExecutions') : undefined,
      // Row mode gives each step with the ones under it, on every thread: the slowest thread is the time of the step
      actualTime: elapsed.length ? Math.max(...elapsed) : threads.length ? 0 : undefined,
      details,
      children: descendants(relOp, 'RelOp', ['RelOp']).map(step)
   };
}

export function parseSQLServerPlan (xml: string): QueryPlan {
   const document = parseXml(xml);
   const plans = descendants(document, 'QueryPlan');
   const roots = plans.flatMap(plan => descendants(plan, 'RelOp', ['RelOp']));
   if (!roots.length) throw new Error('No plan in the Showplan XML');

   const nodes = roots.map(step);
   const analyzed = plans.some(plan => descendants(plan, 'RunTimeCountersPerThread').length > 0);
   const times = plans.map(plan => descendants(plan, 'QueryTimeStats', ['RelOp'])[0]?.attributes).filter(Boolean);
   const compile = plans.map(plan => num(plan.attributes.CompileTime)).filter(value => value !== undefined);

   return {
      root: nodes.length === 1 ? nodes[0] : { operation: 'Batch', details: [], children: nodes },
      analyzed,
      executionTime: analyzed && times.length ? times.reduce((sum, stats) => sum + (num(stats.ElapsedTime) ?? 0), 0) : undefined,
      planningTime: compile.length ? compile.reduce((sum, value) => sum + value, 0) : undefined
   };
}
