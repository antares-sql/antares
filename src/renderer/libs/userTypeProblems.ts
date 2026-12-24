import { UserTypeDetails } from 'common/interfaces/antares';

/** What the server would refuse in a user-defined type, known before saving */
export interface UserTypeProblems {
   name: boolean;
   baseType: boolean;
   /** Items (by position) with an empty name, or without the clause for a check */
   empty: number[];
   /** Items (by position) with the name of a previous one */
   repeated: number[];
}

export function userTypeProblems (type: UserTypeDetails): UserTypeProblems {
   const items: { name: string; clause?: string }[] = { enum: type.values, composite: type.attributes, domain: type.checks, range: [] }[type.kind];
   const seen = new Set<string>();
   const empty: number[] = [];
   const repeated: number[] = [];

   items.forEach(({ name, clause }, i) => {
      // An enum value can be made of spaces only; the name of a check is optional
      const isEmpty = type.kind === 'enum' ? !name : type.kind === 'domain' ? !clause?.trim() : !name?.trim();
      if (isEmpty) empty.push(i);
      if (name && seen.has(name)) repeated.push(i);
      seen.add(name);
   });

   return {
      name: !type.name?.trim(),
      baseType: ['domain', 'range'].includes(type.kind) && !type.baseType?.trim(),
      empty,
      repeated
   };
}
