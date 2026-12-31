import { Extension, Facet } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';

/** Formats the content of the editor: set only where the "format" action is offered, also read by its context menu */
export const formatAction = Facet.define<() => void, (() => void) | null>({
   combine: actions => actions[0] ?? null
});

/**
 * Small toolbar floating in the bottom right corner of the editor (format, clear, ...), away from the search widget
 * and the "go to line" dialog, which are at the top. The content of `dom` is rendered by Vue (QueryEditor teleports
 * the `actions` slot into it).
 * Not a CodeMirror panel: it takes their height as a scroll margin and would hide the tooltips (autocompletion, ...)
 * of the lines under it.
 */
export const editorActions = (dom: HTMLElement): Extension => [
   ViewPlugin.define(view => {
      view.dom.appendChild(dom);
      return { destroy: () => dom.remove() };
   }),
   // The last line scrolls over the toolbar
   EditorView.theme({ '.cm-content': { paddingBottom: '40px' } }),
   EditorView.baseTheme({
      '.cm-editor-actions': {
         position: 'absolute',
         right: 'calc(var(--scrollbar-size) + 8px)',
         zIndex: '250', // As the search widget: over the gutters, under the menus of the app
         bottom: 'calc(var(--scrollbar-size) + 2px)', // The horizontal scrollbar stays free
         display: 'flex',
         gap: '2px',
         padding: '2px',
         borderRadius: '4px',
         boxShadow: '0 2px 8px rgba(0, 0, 0, 0.35)',
         opacity: '0.75',
         transition: 'opacity 0.15s',
         '&:hover, &:focus-within': { opacity: '1' }
      },
      '.cm-editor-action': {
         display: 'inline-flex',
         alignItems: 'center',
         justifyContent: 'center',
         width: '24px',
         height: '24px',
         padding: '0',
         border: 'none',
         borderRadius: '3px',
         background: 'transparent',
         color: 'inherit',
         cursor: 'pointer',
         '&:disabled': { opacity: '0.4', cursor: 'default' }
      }
   })
];
