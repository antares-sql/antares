import { storeToRefs } from 'pinia';
import { watch } from 'vue';

import { useSettingsStore } from '@/stores/settings';

/** Runs `callback` once the interface is drawn with another font or text size: widths measured before are out of scale */
export function onTextSizeChange (callback: () => void) {
   const { uiFontSize, uiFont, uiFontCustom } = storeToRefs(useSettingsStore());
   watch([uiFontSize, uiFont, uiFontCustom], () => requestAnimationFrame(callback));
}
