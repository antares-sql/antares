/** Item of the list of a user-defined type: enum value, composite attribute or domain check */
export interface UserTypeItem { name: string; oldName?: string; type?: string; clause?: string }

/** `isArray` and `length` are parts of the type of an attribute, written in one string */
export type UserTypeField = 'name' | 'type' | 'isArray' | 'length' | 'clause';

export interface UserTypeColumn { field: UserTypeField; label: string; placeholder?: string }
