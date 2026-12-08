import * as antares from 'common/interfaces/antares';
import { isVersionInRange } from 'common/libs/versionUtils';

/**
 * Base of the per-engine DDL generators: pure classes that build CREATE/ALTER/DROP statements
 * from UI parameters and return SQL. Executing it (and multi-step orchestration) is up to the client.
 */
export abstract class DdlGenerator {
   protected readonly _dataTypes: antares.TypesGroup[];
   /** Features version of the connected server (set by the client on connect), undefined if unknown */
   protected _serverVersion?: string;

   constructor (dataTypes: antares.TypesGroup[]) {
      this._dataTypes = dataTypes;
   }

   set serverVersion (version: string | undefined) {
      this._serverVersion = version;
   }

   get serverVersion (): string | undefined {
      return this._serverVersion;
   }

   /**
    * Type definition from the engine catalog (common/data-types). A type can have more definitions
    * for different server versions: the one in range of the server version wins, otherwise the first.
    * Types missing from it (enums, domains, extension types...) get no length/scale/collation/unsigned/zerofill options.
    */
   getTypeInfo (type: string): antares.TypeInformations {
      const name = type.toUpperCase();
      const matches = this._dataTypes
         .reduce((acc, group) => [...acc, ...group.types], [] as antares.TypeInformations[])
         .filter(_type => _type.name === name);
      const info = matches.find(_type => isVersionInRange(this._serverVersion, _type)) || matches[0];

      return info || { name, length: false, scale: false, collation: false, unsigned: false, zerofill: false };
   }

   /**
    * Generation (expression and storage) of a changed column before the change.
    * Changes built without it (`orgGenerated` missing) keep the generation they have.
    */
   protected originalGeneration (change: antares.TableField): { generated?: string; storage?: 'VIRTUAL' | 'STORED' } {
      return {
         generated: 'orgGenerated' in change ? change.orgGenerated : change.generated,
         storage: 'orgGeneratedStorage' in change ? change.orgGeneratedStorage : change.generatedStorage
      };
   }
}
