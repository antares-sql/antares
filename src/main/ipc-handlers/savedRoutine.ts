import { SavedRoutine } from 'common/interfaces/antares';

/** What the window has to know of a saved routine: most engines answer the result of their statement, that it doesn't need */
export const savedRoutine = (result: unknown): SavedRoutine => ({ overload: (result as SavedRoutine | undefined)?.overload });
