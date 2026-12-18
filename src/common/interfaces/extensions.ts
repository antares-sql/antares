/** Extension of a database engine: adds functions, types, file formats... */
export interface ServerExtension {
   name: string;
   description: string;
   /** Other names it answers to */
   aliases: string[];
   isLoaded: boolean;
   /** Already downloaded on this computer */
   isInstalled: boolean;
   /** Part of the engine, always there */
   isBuiltIn: boolean;
   /** Published by third parties, not by the authors of the engine */
   isCommunity: boolean;
}

/** Extension to load every time a connection connects */
export interface SavedExtension {
   name: string;
   isCommunity?: boolean;
}

export interface LoadExtensionParams extends SavedExtension {
   /** Downloads it when it's not on this computer */
   canDownload: boolean;
}
