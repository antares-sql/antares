import { DataCheck, DataChecks, DiffChange, DiffObject, DiffRisk, DiffRiskReason } from 'common/interfaces/schemaDiff';
import { changeKey, objectKey } from 'common/libs/schemaDiff/migrationItems';

/** A risk after the rows of the destination are counted. `passed`: none of them is a problem */
export type RiskState = DiffRisk | 'willFail' | 'passed';

export const RISK_ICONS: Record<RiskState, string> = { safe: '', passed: 'circle-check', mayFail: 'alert-triangle', losesData: 'alert-triangle', willFail: 'circle-x' };

export interface RiskPart {
   reason: DiffRiskReason;
   /** Nothing if they were not counted, null if they can't be before the change */
   rows?: number | null;
}

export interface CheckedRisk {
   state: RiskState;
   parts: RiskPart[];
}

const LOSSES: DiffRiskReason[] = ['dropTable', 'dropColumn', 'lossyConversion', 'replacedValues'];
/** The worst is the last */
const STATES: RiskState[] = ['safe', 'passed', 'mayFail', 'losesData', 'willFail'];

const worst = (states: RiskState[]): RiskState => STATES[Math.max(0, ...states.map(state => STATES.indexOf(state)))];

/** The reasons that are still there after the counts */
export function checkedRisk (risk: DiffRisk, reasons: DiffRiskReason[], checks: DataCheck[] = []): CheckedRisk {
   if (risk === 'safe' || !checks.length) return { state: risk, parts: reasons.map(reason => ({ reason })) };
   const states: RiskState[] = ['passed'];
   const parts: RiskPart[] = [];
   for (const reason of reasons) {
      const check = checks.find(item => item.reason === reason);
      if (check?.rows === 0) continue;
      parts.push({ reason, ...(check ? { rows: check.rows } : {}) });
      states.push(LOSSES.includes(reason) ? 'losesData' : check?.rows && !check.isTolerated ? 'willFail' : 'mayFail');
   }
   return { state: worst(states), parts };
}

interface Risky extends CheckedRisk {
   key: string;
   change?: DiffChange;
}

/** `filled`: keys of the new columns that have a value for the rows */
function risksOf (object: DiffObject, checks: DataChecks | null, filled: Set<string>): Risky[] {
   const own = objectKey(object);
   const parts = object.changes.length ? object.changes.map(change => ({ key: changeKey(own, change), change, ...change })) : [{ key: own, change: undefined as DiffChange | undefined, ...object }];
   return parts.map(({ key, change, risk, reasons }) => {
      const left = filled.has(key) ? reasons.filter(reason => reason !== 'missingValues') : reasons;
      return { key, ...(change ? { change } : {}), ...checkedRisk(left.length ? risk : 'safe', left, checks?.[key]) };
   });
}

/** By key, of the objects that are not safe */
export const objectRisks = (objects: DiffObject[], checks: DataChecks | null, filled: Set<string> = new Set()): Map<string, RiskState> => new Map(objects
   .filter(({ risk }) => risk !== 'safe')
   .map((object): [string, RiskState] => [objectKey(object), worst(risksOf(object, checks, filled).map(({ state }) => state))]));

export interface RowProblem extends CheckedRisk {
   key: string;
   objectKey: string;
   /** table.column */
   label: string;
}

/** The differences that some rows stop, then the ones whose rows can't be counted */
export function rowProblems (objects: DiffObject[], checks: DataChecks, filled: Set<string> = new Set()): RowProblem[] {
   const problems = objects.flatMap(object => risksOf(object, checks, filled)
      .filter(({ state, parts }) => state === 'willFail' || parts.some(({ rows }) => rows === null))
      .map(({ key, change, state, parts }) => ({ key, objectKey: objectKey(object), label: [object.name, change?.name].filter(Boolean).join('.'), state, parts })));
   return problems.sort((a, b) => Number(b.state === 'willFail') - Number(a.state === 'willFail'));
}
