import { isNumericType } from 'common/libs/numericType';

/** Class that gives the values of a type their color in the grids (scss/_data-types.scss) */
export const columnTypeClass = (type?: string) => {
   if (!type) return '';
   if (/\[\d*\]$/.test(type)) return 'type-array';
   if (isNumericType(type)) return 'type-int'; // The engines have more numeric types than the ones with a class
   return `type-${type.replace(/\(.*\)/s, '').trim().toLowerCase().replaceAll(' ', '_').replaceAll('"', '')}`;
};
