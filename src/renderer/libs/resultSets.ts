import { QueryResult } from 'common/interfaces/antares';

/**
 * Result sets the grid shows, in order: also the ones without rows, for their column headers.
 * Statements that return no columns (INSERT, CREATE...) have nothing to show
 */
export const shownResultSets = (results: QueryResult[]) => results.filter(({ rows, fields }) => rows?.length || (rows && fields?.length));
