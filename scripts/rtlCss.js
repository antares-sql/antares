/**
 * PostCSS plugin for the right-to-left languages (Arabic, Hebrew): the direction-dependent declarations (margins, paddings,
 * positions, floats, corners, text alignment...) move to two rules, [dir="ltr"] as written and [dir="rtl"] mirrored.
 *
 * Not the override mode, which keeps the LTR value and resets it in RTL: the reset also deletes what another rule set
 * on that side (e.g. the round corners of the buttons of a group).
 * The prefix is wrapped in :where() so a rule keeps its specificity, and :root leaves out nested elements with a `dir`.
 */
const rtlcss = require('postcss-rtlcss');
const { Mode } = require('postcss-rtlcss/options');

module.exports = () => rtlcss({
   mode: Mode.combined,
   prefixSelectorTransformer: (prefix, selector) => /^(html|:root)(?=\W|$)/.test(selector)
      ? selector.replace(/^(html|:root)/, `$1:where(${prefix})`)
      : `:where(:root${prefix}) ${selector}`
});
