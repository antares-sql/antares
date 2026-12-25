/** A table or view kept at the top of the explorer, saved in its connection */
export interface FavoriteTable {
   schema: string;
   name: string;
   type: 'table' | 'view' | 'materializedView';
   /** Database of the schema, for the engines whose workspace shows one database at a time */
   database?: string;
}
