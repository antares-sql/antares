// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { useFilters } from '@/composables/useFilters';

const { parseKeys } = useFilters();
const html = (...keys: string[]) => parseKeys(keys as unknown as Record<number, string>[]);

describe('parseKeys', () => {
   it('shows each key of a shortcut', () => {
      expect(html('Shift+Delete', 'F5')).toBe('<span dir="ltr"><code class="text-bold">Shift</code>+<code class="text-bold">Delete</code>, <code class="text-bold">F5</code></span>');
   });

   it('shortcuts of an imported file are shown as text, never as HTML', () => {
      const element = document.createElement('div');
      element.innerHTML = html('<img src=x onerror="alert(1)">');
      expect(element.querySelector('img')).toBeNull();
      expect(element.textContent).toBe('<img src=x onerror="alert(1)">');
   });
});
