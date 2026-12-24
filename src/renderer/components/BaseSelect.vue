<template>
   <!-- ARIA combobox pattern: the focused element (search input, or the root when not searchable) is the combobox -->
   <div
      ref="el"
      class="select"
      :class="{'select--open': isOpen, 'select--disabled': disabled, 'loading': loading}"
      :aria-busy="loading || null"
      :role="searchable ? null : 'combobox'"
      :tabindex="searchable || disabled ? -1 : tabindex"
      v-bind="searchable ? {} : comboboxAttrs"
      @focus="activate()"
      @blur="searchable ? false : handleBlurEvent()"
      @keydown.self="onKeydown"
   >
      <div class="select__item-text">
         <input
            v-if="searchable"
            ref="searchInput"
            class="select__search-input"
            :style="searchInputStyle"
            type="text"
            role="combobox"
            aria-autocomplete="list"
            autocomplete="off"
            spellcheck="false"
            :tabindex="disabled ? -1 : tabindex"
            :value="searchText"
            :aria-label="$attrs['aria-label']"
            v-bind="comboboxAttrs"
            @input="onInput"
            @focus.prevent="!isOpen ? activate() : false"
            @blur.prevent="handleBlurEvent()"
            @keydown="onKeydown"
         >
         <span
            v-if="searchable && !isOpen || !searchable"
            :id="valueId"
            :class="{ 'select__placeholder': currentOptionLabel === undefined && placeholder }"
            :title="multiple ? currentOptionLabel : null"
         ><slot
            v-if="currentOption && !multiple"
            name="value"
            :option="currentOption"
         >{{ currentOptionLabel }}</slot><template v-else-if="multiple && currentOptionLabel !== undefined">{{ currentOptionLabel }}</template><template v-else>{{ placeholder }}</template></span>
      </div>
      <Transition :name="animation">
         <!-- Clicks in the list cancelled: inside a <label> they would focus the search input, opening it again -->
         <div
            v-if="isOpen"
            ref="optionList"
            :class="`select__list-wrapper ${dropdownClass ? dropdownClass : '' }`"
            tabindex="-1"
            @mousedown="isMouseDown = true"
            @mouseup="handleMouseUpEvent()"
            @click.prevent
         >
            <ul
               :id="listId"
               class="select__list"
               role="listbox"
               :aria-label="$attrs['aria-label']"
               :aria-multiselectable="multiple || null"
               @mousedown.prevent
            >
               <li
                  v-for="(opt, index) of filteredOptions"
                  :id="`${listId}-${index}`"
                  :key="opt.id"
                  :ref="(el) => optionRefs[index] = el"
                  :role="opt.$type === 'group' ? 'presentation' : 'option'"
                  :aria-selected="opt.$type === 'group' ? null : isSelected(opt)"
                  :aria-disabled="opt.disabled || null"
                  :class="{
                     'select__item': true,
                     'select__item--multiple': multiple && opt.$type === 'option',
                     'select__group': opt.$type === 'group',
                     'select__option--highlight': opt.$type === 'option' && !opt.disabled && index === hightlightedIndex,
                     'select__option--selected': !multiple && opt.$type === 'option' && isSelected(opt),
                     'select__option--disabled': opt.disabled
                  }"
                  @click.stop.prevent="select(opt)"
                  @mousemove="hightlightedIndex = index"
               >
                  <BaseIcon
                     v-if="multiple && opt.$type === 'option'"
                     class="select__check"
                     :icon-name="isSelected(opt) ? 'checkbox-checked' : 'checkbox'"
                     :size="16"
                  />
                  <slot
                     name="option"
                     :option="opt"
                     :index="index"
                  >
                     {{ opt.label }}
                  </slot>
               </li>
            </ul>
         </div>
      </Transition>
   </div>
</template>

<script>
import { uidGen } from 'common/libs/uidGen';
import { computed, defineComponent, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';

import BaseIcon from '@/components/BaseIcon.vue';
import { isKeyboardModality } from '@/libs/a11y/inputModality';
import { customValue, toggleSelection } from '@/libs/selectValues';

export default defineComponent({
   name: 'BaseSelect',
   components: { BaseIcon },
   props: {
      modelValue: {
         type: [String, Number, Object, Boolean, Array]
      },
      value: {
         type: [String, Number, Object, Boolean, Array]
      },
      /** Several values: the model is an array, each option has a checkbox and the list stays open while choosing */
      multiple: {
         type: Boolean,
         default: false
      },
      searchable: {
         type: Boolean,
         default: true
      },
      /** Searchable, single value: the typed text can be chosen too, and is kept when leaving the field */
      allowCustom: {
         type: Boolean,
         default: false
      },
      preserveSearch: {
         type: Boolean,
         default: false
      },
      tabindex: {
         type: Number,
         default: 0
      },
      options: {
         type: Array,
         default: () => []
      },
      optionTrackBy: {
         type: [String, Function],
         default: 'value'
      },
      optionLabel: {
         type: [String, Function],
         default: 'label'
      },
      optionDisabled: {
         type: Function
      },
      groupLabel: {
         type: String
      },
      groupValues: {
         type: String
      },
      closeOnSelect: {
         type: Boolean,
         default: true
      },
      animation: {
         type: String,
         default: 'fade-slide-down'
      },
      dropdownOffsets: {
         type: Object,
         default: () => ({ top: 10, left: 0 })
      },
      dropdownClass: {
         type: String
      },
      disabled: {
         type: Boolean,
         default: false
      },
      /** The options are being loaded: shows a spinner and doesn't open */
      loading: {
         type: Boolean,
         default: false
      },
      /** Shown while no option is selected */
      placeholder: {
         type: String,
         default: ''
      },
      maxVisibleOptions: {
         type: Number,
         default: 100
      }
   },
   emits: ['select', 'open', 'close', 'update:modelValue', 'change', 'blur'],
   setup (props, { emit }) {
      const uid = uidGen();
      const listId = `select-list-${uid}`;
      const valueId = `select-value-${uid}`;
      const hightlightedIndex = ref(0);
      const isOpen = ref(false);
      const isMouseDown = ref(false);
      const internalValue = ref(props.modelValue !== false ? props.modelValue : props.value);
      const el = ref(null);
      const searchInput = ref(null);
      const optionList = ref(null);
      const optionRefs = [];
      const searchText = ref('');

      const getOptionValue = (opt) => _guess('optionTrackBy', opt);
      const getOptionLabel = (opt) => _guess('optionLabel', opt) + '';
      const getOptionDisabled = (opt) => _guess('optionDisabled', opt);
      const _guess = (name, item) => {
         const prop = props[name];
         if (typeof prop === 'function')
            return prop(item);

         return item[prop] !== undefined ? item[prop] : item;
      };

      const flattenOptions = computed(() => {
         return [...props.options].reduce((prev, curr) => {
            if (curr[props.groupValues] && curr[props.groupValues].length) {
               prev.push({
                  $type: 'group',
                  label: curr[props.groupLabel],
                  id: `group-${curr[props.groupLabel]}`,
                  count: curr[props.groupLabel].length
               });

               return prev.concat(curr[props.groupValues].map(el => {
                  const value = getOptionValue(el);
                  return {
                     $type: 'option',
                     label: getOptionLabel(el),
                     id: `option-${value}`,
                     disabled: getOptionDisabled(el) === true,
                     value,
                     $data: {
                        ...el
                     }
                  };
               }));
            }
            else {
               const value = getOptionValue(curr);
               prev.push({
                  $type: 'option',
                  label: getOptionLabel(curr),
                  id: `option-${value}`,
                  disabled: getOptionDisabled(curr) === true,
                  value,
                  $data: {
                     ...curr
                  }
               });
            }

            return prev;
         }, []);
      });

      const customOption = value => ({ $type: 'option', label: value, id: `custom-option-${value}`, disabled: false, value, $data: {} });

      const filteredOptions = computed(() => {
         const searchTerms = (searchText.value || '').toLowerCase().trim();

         let options = searchTerms
            ? flattenOptions.value
               .filter(opt => opt.$type === 'group' || opt.label.trim().toLowerCase().indexOf(searchTerms) !== -1)
               // Groups left without matching options
               .filter((opt, i, arr) => opt.$type !== 'group' || (arr[i + 1] && arr[i + 1].$type !== 'group'))
            : flattenOptions.value;

         if (options.length > props.maxVisibleOptions) {
            let sliceStart = 0;
            let sliceEnd = sliceStart + props.maxVisibleOptions;

            // if no search active try to open the dropdown showing options around the selected one
            if (searchTerms === '') {
               const index = internalValue.value ? flattenOptions.value.findIndex(el => el.value === internalValue.value) : -1;

               if (index < options.length -1) {
                  sliceStart = Math.max(0, index - Math.floor(props.maxVisibleOptions / 2));
                  sliceEnd = Math.min(sliceStart + sliceEnd, options.length -1);
               }
            }

            options = options.slice(sliceStart, sliceEnd);
         }

         const custom = props.allowCustom ? customValue(searchText.value, flattenOptions.value.map(opt => opt.value)) : null;
         return custom === null ? options : [...options, customOption(custom)];
      });

      const searchInputStyle = computed(() => {
         if (props.searchable)
            // just hide the input and give the ability to receive focus
            return isOpen.value ? { with: '100%' } : { width: 0, position: 'absolute', padding: 0, margin: 0 };

         return '';
      });

      /** `index` itself or the nearest option that can be chosen (groups and disabled options can't) */
      const selectableFrom = (options, index) => {
         const selectable = i => options[i] && options[i].$type !== 'group' && !options[i].disabled;
         for (let i = index; i < options.length; i++)
            if (selectable(i)) return i;
         for (let i = index - 1; i >= 0; i--)
            if (selectable(i)) return i;
         return index;
      };

      watch(filteredOptions, (options) => {
         // With a custom value (last) the first match stays the proposed one
         const index = !props.allowCustom && hightlightedIndex.value >= options.length -1 ? Math.max(0, options.length -1) : 0;
         hightlightedIndex.value = selectableFrom(options, index);
      });

      watch(() => props.modelValue, (val) => {
         internalValue.value = val;
      });

      watch(() => props.value, (val) => {
         internalValue.value = val;
      });

      const currentOption = computed(() =>
         flattenOptions.value.find(d => d.value === internalValue.value) ??
            (props.allowCustom && internalValue.value ? customOption(internalValue.value) : undefined)
      );
      /** Multiple: the chosen options, in the order they were chosen */
      const currentOptions = computed(() => (Array.isArray(internalValue.value) ? internalValue.value : [])
         .map(value => flattenOptions.value.find(d => d.value === value))
         .filter(Boolean));
      const currentOptionLabel = computed(() => {
         if (!props.multiple) return currentOption.value?.label;
         return currentOptions.value.length ? currentOptions.value.map(opt => opt.label).join(', ') : undefined;
      });

      /** ARIA state of the combobox, on the element that has the focus */
      const comboboxAttrs = computed(() => ({
         'aria-haspopup': 'listbox',
         'aria-expanded': String(isOpen.value),
         'aria-controls': isOpen.value ? listId : null,
         'aria-activedescendant': isOpen.value && filteredOptions.value[hightlightedIndex.value] ? `${listId}-${hightlightedIndex.value}` : null,
         // The current value, read when the list is closed (the search input itself is empty)
         'aria-describedby': !isOpen.value && currentOptionLabel.value !== undefined ? valueId : null,
         'aria-disabled': props.disabled || null
      }));

      const select = (opt) => {
         if (opt.$type === 'group' || opt.disabled) return;

         if (props.multiple) {
            // The parent decides: the shown choice follows the model (it may refuse to empty it)
            const values = toggleSelection(Array.isArray(internalValue.value) ? internalValue.value : [], opt.value);
            emit('select', opt);
            emit('update:modelValue', values);
            emit('change', opt);
            return;
         }

         internalValue.value = opt.value;
         emit('select', opt);
         emit('update:modelValue', opt.value);
         emit('change', opt);

         if (props.closeOnSelect)
            deactivate();
      };

      const isSelected = (opt) => {
         if (props.multiple) return Array.isArray(internalValue.value) && internalValue.value.includes(opt.value);
         return internalValue.value === opt.value;
      };

      let isRefocusing = false;
      let anchorFrame = 0;

      /**
       * While open, moves the list with the select when the layout shifts it (e.g. a toolbar that wraps
       * when the select widens on open, then collapses its actions and brings it back on one row)
       */
      const followAnchor = () => {
         let lastRect = '';
         const tick = () => {
            if (!isOpen.value || !el.value) {
               anchorFrame = 0;
               return;
            }
            const { left, top, width, height } = el.value.getBoundingClientRect();
            const rect = `${left},${top},${width},${height}`;
            if (lastRect && rect !== lastRect) adjustListPosition();
            lastRect = rect;
            anchorFrame = requestAnimationFrame(tick);
         };
         cancelAnimationFrame(anchorFrame);
         tick();
      };

      const activate = () => {
         if (isOpen.value || props.disabled || props.loading || isRefocusing) return;
         isOpen.value = true;
         hightlightedIndex.value = selectableFrom(filteredOptions.value, Math.max(0, filteredOptions.value.findIndex(el => isSelected(el))));

         if (props.searchable)
            searchInput.value.focus();
         else
            el.value.focus();

         nextTick(() => {
            adjustListPosition();
            scrollTo(optionRefs[hightlightedIndex.value]);
            followAnchor();
         });

         emit('open');
      };

      const deactivate = () => {
         if (!isOpen.value) return;
         isOpen.value = false;

         // Blurred as always: inline editors (results grid, table structure) confirm the value on blur
         const target = props.searchable ? searchInput.value : el.value;
         target?.blur();

         // Keyboard users get the focus back when the select is still there and the focus went nowhere,
         // to go on with Tab from it (without opening the list again)
         if (isKeyboardModality()) {
            nextTick(() => {
               if (!target?.isConnected || (document.activeElement && document.activeElement !== document.body)) return;
               isRefocusing = true;
               target.focus();
               isRefocusing = false;
            });
         }

         if (!props.preserveSearch) searchText.value = '';

         emit('close');
      };

      const adjustListPosition = () => {
         if (!optionList.value) return;

         const element = el.value;
         let { left, top } = element.getBoundingClientRect();
         const { left: offsetLeft = 0, top: offsetTop = 0 } = props.dropdownOffsets;
         top = top + element.clientHeight + offsetTop;
         const openBottom = top >= 0 && top + optionList.value.clientHeight <= window.innerHeight;

         if (!openBottom) {
            top -= (offsetTop * 2 + element.clientHeight);
            optionList.value.style.transform = 'translate(0, -100%)';
         }
         else
            optionList.value.style.transform = '';

         optionList.value.style.top = `${top}px`;
         optionList.value.style.minWidth = `${element.clientWidth}px`;

         // RTL: anchored to the select's right edge, so a list wider than the select grows to the left
         if (document.documentElement.dir === 'rtl') {
            const { right } = element.getBoundingClientRect();
            optionList.value.style.left = 'auto';
            optionList.value.style.right = `${document.documentElement.clientWidth - right - offsetLeft}px`;
         }
         else
            optionList.value.style.left = `${left + offsetLeft}px`;
      };

      const keyArrows = (direction) => {
         const sum = direction === 'down' ? +1 : -1;
         const options = filteredOptions.value;
         // Next option in that direction, skipping groups and disabled options
         let index = hightlightedIndex.value + sum;
         while (index >= 0 && index < options.length && (options[index].$type === 'group' || options[index].disabled))
            index += sum;
         if (index < 0 || index >= options.length) return;

         hightlightedIndex.value = index;

         const optEl = optionRefs[hightlightedIndex.value];
         if (!optEl)
            return;

         scrollTo(optEl);
      };

      const scrollTo = (optEl) => {
         if (!optEl) return;
         const visMin = optionList.value.scrollTop;
         const visMax = optionList.value.scrollTop + optionList.value.clientHeight - optEl.clientHeight;

         if (optEl.offsetTop < visMin)
            optionList.value.scrollTop = optEl.offsetTop;

         else if (optEl.offsetTop >= visMax)
            optionList.value.scrollTop = optEl.offsetTop - optionList.value.clientHeight + optEl.clientHeight;
      };

      const onKeydown = (e) => {
         switch (e.key) {
            case 'ArrowDown':
            case 'ArrowUp':
               e.preventDefault();
               if (!isOpen.value) activate();
               else keyArrows(e.key === 'ArrowDown' ? 'down' : 'up');
               break;
            case 'Enter':
               if (!isOpen.value) return;
               e.preventDefault();
               e.stopPropagation();
               if (filteredOptions.value[hightlightedIndex.value]) select(filteredOptions.value[hightlightedIndex.value]);
               break;
            case ' ':
               // Multiple: Space checks the highlighted option, as in a multi-select listbox
               if (props.multiple && isOpen.value && !props.searchable) {
                  e.preventDefault();
                  if (filteredOptions.value[hightlightedIndex.value]) select(filteredOptions.value[hightlightedIndex.value]);
                  return;
               }
               if (props.searchable || isOpen.value) return;
               e.preventDefault();
               activate();
               break;
            case 'Escape':
               // Closes the list, not the dialog around it
               if (!isOpen.value) return;
               e.preventDefault();
               e.stopPropagation();
               deactivate();
               break;
         }
      };

      const onInput = (e) => {
         searchText.value = e.target.value;
         if (!isOpen.value) activate();
      };

      const handleBlurEvent = () => {
         if (isMouseDown.value) return;
         const typed = searchText.value.trim();
         if (props.allowCustom && isOpen.value && typed) select(flattenOptions.value.find(opt => opt.value === typed) ?? customOption(typed));
         deactivate();
         emit('blur');
      };

      const handleMouseUpEvent = () => {
         isMouseDown.value = false;
         // Back to the combobox: the search input, or the select itself when it has none
         (props.searchable ? searchInput.value : el.value)?.focus();
      };

      // scrolling outside the select (list included) closes it, as the list position is fixed
      const handleWheelEvent = (e) => {
         if (!(e.target instanceof Node) || !el.value?.contains(e.target))
            deactivate();
      };

      onMounted(() => {
         window.addEventListener('resize', adjustListPosition);
         window.addEventListener('wheel', handleWheelEvent);

         nextTick(() => {
            // fix position when the component is created and opened at the same time
            if (isOpen.value) {
               setTimeout(() => {
                  adjustListPosition();
               }, 50);
            }
         });
      });
      onUnmounted(() => {
         cancelAnimationFrame(anchorFrame);
         window.removeEventListener('resize', adjustListPosition);
         window.removeEventListener('wheel', handleWheelEvent);
      });

      return {
         el,
         listId,
         valueId,
         comboboxAttrs,
         onKeydown,
         onInput,
         searchInput,
         searchText,
         searchInputStyle,
         filteredOptions,
         currentOption,
         currentOptionLabel,
         activate,
         deactivate,
         select,
         isSelected,
         keyArrows,
         isOpen,
         isMouseDown,
         hightlightedIndex,
         optionList,
         optionRefs,
         handleBlurEvent,
         handleMouseUpEvent,
         internalValue
      };
   }
});
</script>

<style lang="scss" scoped>
.select {
  display: block;

  &:focus {
    z-index: 10;
  }

  // In a flex container (input groups) this is the level of the list too: as high as it is in main.scss
  &--open {
    z-index: 401 !important;
  }

  &__search-input {
    appearance: none;
    border: none;
    background: transparent;
    outline: none;
    color: currentColor;
    max-width: 100%;
    width: 100%;
  }

  &__item-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  &__placeholder {
    color: var(--text-muted);
  }

  &__list-wrapper {
    cursor: pointer;
    position: fixed;
    display: block;
    z-index: 5;
    -webkit-overflow-scrolling: touch;
    max-height: 240px;
    overflow: auto;
    left: 0;
    top: 40px;
  }

  &__list {
    list-style: none;
  }

  &__item--multiple {
    display: flex;
    align-items: center;
    gap: 0.3rem;
  }

  &__check {
    flex-shrink: 0;
  }

  &__option {
    &--disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
  }

  &--disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
}
</style>
