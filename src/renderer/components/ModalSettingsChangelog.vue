<template>
   <div class="p-relative">
      <BaseLoader v-if="isLoading" />
      <div
         id="changelog"
         class="container"
         v-html="changelog"
      />
      <div v-if="isError" class="empty">
         <div class="empty-icon">
            <BaseIcon icon-name="alert-triangle" :size="48" />
         </div>
      </div>
   </div>
</template>
<script setup lang="ts">
import { shell } from 'electron';
import { Marked, RendererObject } from 'marked';
import { ref } from 'vue';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseLoader from '@/components/BaseLoader.vue';
import { stripCommitRefs } from '@/libs/changelog';
import { sanitizeHtml } from '@/libs/sanitize';
import { useApplicationStore } from '@/stores/application';

const { appVersion } = useApplicationStore();

const changelog = ref('');
const isLoading = ref(true);
const error = ref('');
const isError = ref(false);

/** Only web links leave the app (no file:, no custom protocols from the release text) */
const openOutside = (link: string) => {
   if (/^https?:\/\//i.test(link)) shell.openExternal(link);
};

const getChangelog = async () => {
   try {
      const apiRes = await fetch(`https://api.github.com/repos/antares-sql/antares/releases/tags/v${appVersion}`, {
         method: 'GET'
      });

      const { body } = await apiRes.json();
      const cutOffset = body.indexOf('### Download');
      const markdown = cutOffset >= 0
         ? body.substr(0, cutOffset)
         : body;

      const escapeAttr = (value: string) => value.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
      const renderer: RendererObject = {
         link ({ href, title, tokens }) {
            return `<a class="changelog-link" href="${escapeAttr(href ?? '')}" title="${escapeAttr(title || '')}" target="_blank">${this.parser.parseInline(tokens)}</a>`;
         },
         listitem ({ tokens }) {
            return `<li>${stripCommitRefs(this.parser.parse(tokens))}</li>`;
         }
      };

      // Own instance (the global one would pile up renderers at every opening); the release text comes
      // from the network and the renderer runs with Node integration: sanitized before v-html
      const marked = new Marked({ renderer });
      changelog.value = sanitizeHtml(marked.parse(markdown, { async: false }) as string);
   }
   catch (err) {
      error.value = err.message;
      isError.value = true;
   }

   isLoading.value = false;

   setTimeout(() => {
      const links = document.querySelectorAll<HTMLAnchorElement>('.changelog-link');

      for (const link of links) {
         link.addEventListener('click', e => {
            e.preventDefault();
            openOutside(link.href);
         });
      }
   }, 0);
};

getChangelog();
</script>
<style lang="scss">
#changelog {
  h3 {
    font-size: 1rem;
  }

  li {
    margin-top: 0;
  }
}
</style>
