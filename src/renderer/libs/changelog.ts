/**
 * Removes the links to commits from an entry of the release notes, `(<a ...>e8ae0b5</a>)`, with the space before
 * them: other parentheses of the text stay as written
 */
export const stripCommitRefs = (html: string): string =>
   html.replace(/\s*\(<a [^>]*>[0-9a-f]{7,40}<\/a>\)/g, '');
