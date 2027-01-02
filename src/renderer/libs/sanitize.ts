// CommonJS `export =` without esModuleInterop: a default import would be undefined in the webpack build
import DOMPurify = require('dompurify');

/*
 * The renderer runs with Node integration: HTML from outside the app (imported files, downloaded text)
 * could run code through event handlers (`onerror`, `onload`...). It goes through these before any v-html.
 */

/** Target of a link or of a CSS url() that is inside the file: one of its elements or an embedded image */
const INSIDE = '(?:#|data:image/)';
const insideLink = new RegExp(`^\\s*${INSIDE}`, 'i');
/** CSS that loads something from outside. A backslash can hide any of these (`u\\72l(`): with one the text is not trusted */
const outsideCss = new RegExp(`\\\\|@import|image-set\\s*\\(|\\b(?:src|image)\\s*\\(|url\\s*\\((?!\\s*["']?\\s*${INSIDE})`, 'i');

/** Removes what would load a file or a URL: who wrote the SVG would know when, and from where, it is shown */
function removeOutsideLinks (node: Element) {
   if (node.nodeName.toLowerCase() === 'style' && outsideCss.test(node.textContent)) node.textContent = '';

   for (const { name, value } of [...node.attributes]) {
      const isLink = /^(?:xlink:)?href$/i.test(name);
      if (isLink ? !insideLink.test(value) : outsideCss.test(value)) node.removeAttribute(name);
   }
}

/** SVG markup without scripts, event handlers, foreign elements or links to the outside; '' if no <svg> is left */
export function sanitizeSvg (svg: string): string {
   DOMPurify.addHook('afterSanitizeAttributes', removeOutsideLinks);
   try {
      const clean = DOMPurify.sanitize(svg ?? '', {
         USE_PROFILES: { svg: true, svgFilters: true }
      });
      return /^\s*<svg[\s>]/i.test(clean) ? clean : '';
   }
   finally {
      DOMPurify.removeHook('afterSanitizeAttributes', removeOutsideLinks); // Only for the SVGs, not for sanitizeHtml()
   }
}

/** A custom icon (base64 of its SVG) with its SVG sanitized */
export function sanitizeSvgBase64 (base64: string): string {
   const svg = Buffer.from(base64 ?? '', 'base64').toString('utf-8');
   return Buffer.from(sanitizeSvg(svg), 'utf-8').toString('base64');
}

const htmlEntities: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' };

/** A text to put in HTML as it is */
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, c => htmlEntities[c]);

/** HTML without scripts or event handlers; links may keep `target` */
export function sanitizeHtml (html: string): string {
   return DOMPurify.sanitize(html ?? '', { ADD_ATTR: ['target'] });
}
