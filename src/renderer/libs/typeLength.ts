/** Length of a type written with it, e.g. `numeric(8,3)`: only at the end, not in quoted names */
const LENGTH = /^([^()"]+)\(([\d,\s-]*)\)$/;

export const splitTypeLength = (type: string): { name: string; length: string } => {
   const match = type.match(LENGTH);
   return match ? { name: match[1], length: match[2] } : { name: type, length: '' };
};

export const joinTypeLength = (name: string, length: string) => length ? `${name}(${length})` : name;

/** Keeps what can be typed in a length: digits, and for the types with a scale also `10, 2` */
export const cleanLength = (value: string, hasScale: boolean) => value.replace(hasScale ? /[^\d,\s-]/g : /\D/g, '');

/** Removes a comma without its scale (`10,`) and empty brackets */
export const tidyTypeLength = (type: string) => {
   const { name, length } = splitTypeLength(type);
   return joinTypeLength(name, length.replace(/[,\s]+$/, ''));
};

/** Type of an attribute as the server writes it, e.g. `character varying(50)[]` */
export interface FullType { name: string; length: string; isArray: boolean }

export const splitFullType = (type: string): FullType => {
   const isArray = type.endsWith('[]');
   return { ...splitTypeLength(isArray ? type.slice(0, -2) : type), isArray };
};

export const joinFullType = ({ name, length, isArray }: FullType) => `${joinTypeLength(name, length)}${isArray ? '[]' : ''}`;
