export interface DataTableColumn {
   name: string;
   type?: string;
   /** Tooltip, instead of name and type */
   title?: string;
   /** For the columns without a type */
   isNumeric?: boolean;
}

export interface DataTableCell {
   text: string | null;
   /** The whole value, when the text is a shorter form of it */
   title?: string;
   /** Type of the value, when it's not the one of its column */
   type?: string;
   /** Not a value of the data (e.g. nothing to show) */
   isQuiet?: boolean;
}
