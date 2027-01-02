// CommonJS `export =` without esModuleInterop: a default import would be undefined in the webpack build
import DOMPurify = require('dompurify');

/*
 * The renderer runs with Node integration: HTML from outside the app (imported files, downloaded text)
 * could run code through event handlers (`onerror`, `onload`...). It goes through these before any v-html.
 */

/** SVG markup without scripts, event handlers or foreign elements; '' if no <svg> is left */
export function sanitizeSvg (svg: string): string {
   const clean = DOMPurify.sanitize(svg ?? '', {
      USE_PROFILES: { svg: true, svgFilters: true }
   });
   return /^\s*<svg[\s>]/i.test(clean) ? clean : '';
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
