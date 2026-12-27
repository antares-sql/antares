import { ConversionRules } from 'common/interfaces/customizations';

const bytesOf = (text: string) => new TextEncoder().encode(text).length;

/** Names of the destination: which ones are too long, and which ones are the same */
export class TargetNames {
   private readonly _used = new Map<string, Set<string>>();

   private readonly _rules: Pick<ConversionRules, 'nameLength' | 'sameNameIgnoringCase'>;

   constructor (rules: TargetNames['_rules']) {
      this._rules = rules;
   }

   private _normalize (name: string) {
      return this._rules.sameNameIgnoringCase ? name.toLowerCase() : name;
   }

   isTooLong (name: string) {
      const { nameLength } = this._rules;
      return !!nameLength && (nameLength.bytes ? bytesOf(name) : [...name].length) > nameLength.max;
   }

   isUsed (scope: string, name: string) {
      return !!this._used.get(scope)?.has(this._normalize(name));
   }

   use (scope: string, name: string) {
      if (!this._used.has(scope)) this._used.set(scope, new Set());
      this._used.get(scope).add(this._normalize(name));
   }

   /** The name, cut to leave place for a suffix */
   private _fit (name: string, suffix = '') {
      const chars = [...name];
      while (chars.length && this.isTooLong(chars.join('') + suffix)) chars.pop();
      return chars.join('').replace(/_+$/, '') + suffix;
   }

   /** A free name like the wanted one, or the `fallback`, not used yet: `_2`, `_3`... after the ones already taken */
   propose (scope: string, wanted: string, fallback = wanted) {
      if (!this.isTooLong(wanted) && !this.isUsed(scope, wanted)) return wanted;
      const base = this.isTooLong(wanted) ? wanted : fallback;
      let name = this._fit(base);
      for (let i = 2; this.isUsed(scope, name); i++) name = this._fit(base, `_${i}`);
      return name;
   }
}
