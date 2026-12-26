import { InjectionKey, Ref } from 'vue';

/** How much a toolbar (BaseToolbar) is reduced: 0 = texts and icons, 1 = icons only, 2 = secondary actions in a menu too */
export const TOOLBAR_LEVEL: InjectionKey<Readonly<Ref<0 | 1 | 2>>> = Symbol('toolbarLevel');
