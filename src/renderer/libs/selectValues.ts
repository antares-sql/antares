/**
 * Multiple choice of BaseSelect: the value toggled in a new list. A value added goes at the end,
 * so the ones already chosen keep their place (e.g. chart series keep their colors)
 */
export function toggleSelection<T> (values: T[] | null | undefined, value: T): T[] {
   const list = values ?? [];
   return list.includes(value) ? list.filter(item => item !== value) : [...list, value];
}
