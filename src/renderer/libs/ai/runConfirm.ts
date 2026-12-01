import { StatementInfo } from 'common/libs/sqlStatementSummary';

/** What the user does before SQL written by the agent runs: one click, or typing the names of what gets destroyed */
export interface RequiredConfirmation { kind: 'click' | 'type'; names: string[] }

export function requiredConfirmation (infos: StatementInfo[]): RequiredConfirmation {
   const names = [...new Set(infos
      .filter(info => info.destructive)
      .map(info => info.object ?? info.kind.toUpperCase()))];
   return names.length ? { kind: 'type', names } : { kind: 'click', names: [] };
}

/** Typed values (by name) match every required name exactly */
export const isConfirmed = (required: RequiredConfirmation, typed: Record<string, string>): boolean =>
   required.names.every(name => (typed[name] ?? '').trim() === name);
