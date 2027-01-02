import { splitFullType } from '@/libs/typeLength';
import { UserTypeField, UserTypeItem } from '@/libs/userTypeItems';

/** Unsaved changes of an item of a type: value, attribute or check */
export interface UserTypeItemMarks {
   isAdded?: boolean;
   cells: Set<UserTypeField>;
   /** Names of the saved items removed right above it, or below it for the ones after the last one */
   removedAbove?: string[];
   removedBelow?: string[];
}

/** What saving would change in the list of a type: one entry for each item, in the same order */
export const userTypeMarks = (saved: UserTypeItem[], local: UserTypeItem[]): UserTypeItemMarks[] => {
   const original = new Map(saved.map(item => [item.oldName, item]));
   const marks = local.map((item): UserTypeItemMarks => {
      const before = item.oldName === undefined ? undefined : original.get(item.oldName);
      if (!before) return { isAdded: true, cells: new Set() };

      const cells = new Set<UserTypeField>();
      if (item.name !== before.name) cells.add('name');
      if ((item.clause ?? '') !== (before.clause ?? '')) cells.add('clause');
      const [type, oldType] = [splitFullType(item.type || ''), splitFullType(before.type || '')];
      if (type.name !== oldType.name) cells.add('type');
      if (type.isArray !== oldType.isArray) cells.add('isArray');
      if (type.length !== oldType.length) cells.add('length');
      return { cells };
   });

   // The saved items never change place: a removed one is before the first that follows it and is still there
   const kept = new Map(local.map((item, i) => [item.oldName, i]));
   saved.forEach(({ oldName, name }, i) => {
      if (kept.has(oldName)) return;
      const isKept = (item: UserTypeItem) => kept.has(item.oldName);
      const next = saved.slice(i + 1).find(isKept);
      const previous = saved.slice(0, i).reverse().find(isKept);
      if (next) (marks[kept.get(next.oldName)].removedAbove ??= []).push(name);
      else if (previous) (marks[kept.get(previous.oldName)].removedBelow ??= []).push(name);
   });

   return marks;
};
