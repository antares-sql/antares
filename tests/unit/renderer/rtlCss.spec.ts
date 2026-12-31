import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

import rtlCss = require('../../../scripts/rtlCss');

/** Declarations of the rules for a direction, by selector */
const rulesOf = (css: string, dir: 'ltr' | 'rtl') => {
   const rules: Record<string, Record<string, string>> = {};
   postcss([rtlCss()]).process(css, { from: undefined }).root.walkRules(rule => {
      if (!rule.selector.includes(`[dir="${dir}"]`)) return;
      const declarations: Record<string, string> = {};
      rule.walkDecls(({ prop, value }) => {
         declarations[prop] = value;
      });
      rules[rule.selector] = declarations;
   });
   return rules;
};

describe('RTL stylesheet', () => {
   it('mirrors a side without resetting the other one, that another rule may set', () => {
      const css = '.btn:first-child { border-top-right-radius: 0; } .item { padding-right: 0; } .misc { margin-left: 1rem; }';
      expect(rulesOf(css, 'rtl')).toEqual({
         ':where(:root[dir="rtl"]) .btn:first-child': { 'border-top-left-radius': '0' },
         ':where(:root[dir="rtl"]) .item': { 'padding-left': '0' },
         ':where(:root[dir="rtl"]) .misc': { 'margin-right': '1rem' }
      });
   });

   it('keeps the declarations as written in LTR', () => {
      expect(rulesOf('.item { left: 0; margin: 0 1px 0 2px; }', 'ltr'))
         .toEqual({ ':where(:root[dir="ltr"]) .item': { left: '0', margin: '0 1px 0 2px' } });
   });

   it('keeps :root first in the selectors that start with it, with the same specificity', () => {
      expect(Object.keys(rulesOf(':root[data-x] .item { left: 0; }', 'rtl'))).toEqual([':root:where([dir="rtl"])[data-x] .item']);
   });
});
