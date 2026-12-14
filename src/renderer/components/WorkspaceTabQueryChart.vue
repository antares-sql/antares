<template>
   <div class="workspace-query-chart">
      <div class="chart-toolbar">
         <div v-if="results.length > 1" class="form-group">
            <label class="form-label">{{ t('chart.resultSet') }}</label>
            <BaseSelect
               :model-value="resultIndex"
               :options="results.map((_, i) => ({ value: i, label: `${t('chart.resultSet')} ${i + 1}` }))"
               :searchable="false"
               class="form-select select-sm"
               @update:model-value="setResultIndex"
            />
         </div>
         <div class="form-group">
            <label class="form-label">{{ t('chart.type') }}</label>
            <BaseSelect
               :model-value="chart.type"
               :options="typeOptions"
               :option-disabled="(option: TypeOption) => option.disabled"
               :searchable="false"
               class="form-select select-sm chart-type-select"
               @update:model-value="setType"
            >
               <template #value="{ option }">
                  <span class="chart-type-option">
                     <BaseIcon :icon-name="CHART_ICONS[option.value as ChartType]" :size="16" />
                     {{ option.label }}
                  </span>
               </template>
               <template #option="{ option }">
                  <span class="chart-type-option">
                     <BaseIcon :icon-name="CHART_ICONS[option.value as ChartType]" :size="16" />
                     <span :class="{ 'chart-type-text': option.$data?.reason }">
                        {{ option.label }}
                        <small v-if="option.$data?.reason" class="chart-type-reason">{{ option.$data.reason }}</small>
                     </span>
                  </span>
               </template>
            </BaseSelect>
         </div>
         <div v-if="chart.type !== 'kpi'" class="form-group">
            <label class="form-label">{{ t('chart.xAxis') }}</label>
            <BaseSelect
               :model-value="chart.x"
               :options="columnOptions(xColumns)"
               class="form-select select-sm"
               @update:model-value="update({ x: $event })"
            />
         </div>
         <div v-if="singleY" class="form-group">
            <label class="form-label">{{ chart.type === 'kpi' ? t('chart.value') : t('chart.yAxis') }}</label>
            <BaseSelect
               :model-value="chart.y[0]"
               :options="columnOptions(numericColumns)"
               class="form-select select-sm"
               @update:model-value="setSingleY"
            />
         </div>
         <div v-else class="form-group">
            <span class="form-label">{{ t('chart.yAxis') }}</span>
            <div class="dropdown y-dropdown">
               <!-- Looks like the selects next to it, but picks several columns -->
               <button
                  class="form-select select-sm dropdown-toggle"
                  :title="chart.y.join(', ')"
                  tabindex="0"
                  :aria-label="`${t('chart.yAxis')}: ${chart.y.join(', ')}`"
               >
                  <span class="text-ellipsis">{{ chart.y.join(', ') }}</span>
               </button>
               <ul class="menu text-left">
                  <li
                     v-for="column in numericColumns"
                     :key="column"
                     class="menu-item"
                  >
                     <a
                        role="menuitemcheckbox"
                        tabindex="-1"
                        class="c-hand"
                        :aria-checked="chart.y.includes(column)"
                        @click.stop="toggleY(column)"
                        @keydown.enter.space.prevent.stop="toggleY(column)"
                     >
                        <BaseIcon :icon-name="chart.y.includes(column) ? 'checkbox-checked' : 'checkbox'" :size="16" />
                        <span>{{ column }}</span>
                     </a>
                  </li>
               </ul>
            </div>
         </div>
         <div v-if="chart.type === 'line' || chart.type === 'bar'" class="form-group">
            <label class="form-label">{{ t('chart.seriesBy') }}</label>
            <BaseSelect
               :model-value="chart.seriesBy ?? null"
               :options="[{ value: null, label: t('chart.none') }, ...columnOptions(seriesColumns)]"
               class="form-select select-sm"
               @update:model-value="update({ seriesBy: $event ?? undefined })"
            />
         </div>
         <div v-if="chart.type === 'line' || chart.type === 'bar'" class="form-group chart-options">
            <label v-if="chart.type === 'line'" class="form-checkbox form-inline m-0">
               <input
                  type="checkbox"
                  :checked="!!chart.area"
                  @change="setOption('area', ($event.target as HTMLInputElement).checked)"
               ><i class="form-icon" /> {{ t('chart.area') }}
            </label>
            <label class="form-checkbox form-inline m-0">
               <input
                  type="checkbox"
                  :checked="!!chart.stacked"
                  @change="setOption('stacked', ($event.target as HTMLInputElement).checked)"
               ><i class="form-icon" /> {{ t('chart.stacked') }}
            </label>
            <label v-if="chart.type === 'bar' && !xIsTemporal" class="form-checkbox form-inline m-0">
               <input
                  type="checkbox"
                  :checked="!!chart.horizontal"
                  @change="setOption('horizontal', ($event.target as HTMLInputElement).checked)"
               ><i class="form-icon" /> {{ t('chart.horizontal') }}
            </label>
         </div>
         <div
            v-if="truncated"
            class="chart-truncated text-warning"
            :title="t('chart.firstRowsTitle', { rows: localeString(CHART_MAX_ROWS) })"
         >
            <BaseIcon
               class="mr-1"
               icon-name="alert-triangle"
               :size="16"
            /> {{ t('chart.firstRows', { rows: localeString(CHART_MAX_ROWS) }) }}
         </div>
      </div>
      <div
         ref="chartEl"
         class="chart-canvas"
         :style="{ height: `${chartHeight}px` }"
      />
   </div>
</template>

<script setup lang="ts">
import { QueryResult } from 'common/interfaces/antares';
import { CHART_TYPES, ChartConfig, ChartType } from 'common/interfaces/charts';
import { changeChartType, chartTypeUnavailable, isNumericField, isTemporalField, PIE_MAX_SLICES } from 'common/libs/charts/chartConfig';
import { storeToRefs } from 'pinia';
import { computed, onBeforeUnmount, onMounted, PropType, Ref, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import BaseIcon from '@/components/BaseIcon.vue';
import BaseSelect from '@/components/BaseSelect.vue';
import { useFillHeight } from '@/composables/useFillHeight';
import Application from '@/ipc-api/Application';
import { buildChartOption, CHART_MAX_ROWS } from '@/libs/charts/buildChartOption';
import { chartFields, chartRows } from '@/libs/charts/chartFields';
import { EChartsType, init } from '@/libs/charts/echarts';
import { readChartPalette } from '@/libs/charts/palette';
import { isReducedMotion } from '@/libs/reducedMotion';
import { useNotificationsStore } from '@/stores/notifications';
import { useSettingsStore } from '@/stores/settings';
import { useThemesStore } from '@/stores/themes';

/** Chart view of the result sets of a query tab (those with rows): draws `chart`, edits it with `update:chart` */
const props = defineProps({
   results: { type: Array as PropType<QueryResult[]>, required: true },
   chart: { type: Object as PropType<ChartConfig>, required: true }
});

const emit = defineEmits<{(e: 'update:chart', chart: ChartConfig): void }>();

const { t, locale } = useI18n();
const { addNotification } = useNotificationsStore();
const themesStore = useThemesStore();
const { appearance, cssVariables } = storeToRefs(themesStore);
const { applicationTheme, chartPatterns } = storeToRefs(useSettingsStore());

const chartEl: Ref<HTMLDivElement> = ref(null);
const truncated = ref(false);
const chartHeight = ref(300);
// Down to the bottom of the tab, as the grid
useFillHeight(chartEl, height => {
   chartHeight.value = height;
}, { min: 200 });
// Never reactive: Vue proxies break the ECharts instance (as with CodeMirror's EditorView)
let instance: EChartsType | null = null;
let resizeObserver: ResizeObserver | null = null;

const resultIndex = computed(() => Math.min(props.chart.resultIndex ?? 0, props.results.length - 1));
const result = computed(() => props.results[resultIndex.value]);
const fields = computed(() => chartFields(result.value));
const rows = computed(() => chartRows(result.value, fields.value));
const columns = computed(() => [...new Set(fields.value.map(field => field.name))]);
const numericColumns = computed(() => {
   const sample = rows.value.slice(0, 50);
   return fields.value
      .filter(field => isNumericField(field, sample.map(row => row[field.name])))
      .map(field => field.name);
});
const xColumns = computed(() => props.chart.type === 'scatter' ? numericColumns.value : columns.value);
const seriesColumns = computed(() => columns.value.filter(column => column !== props.chart.x && !props.chart.y.includes(column)));
const singleY = computed(() => props.chart.type === 'kpi' || props.chart.type === 'pie');
const xIsTemporal = computed(() => fields.value.some(field => field.name === props.chart.x && isTemporalField(field)));

interface TypeOption { value: ChartType; label: string; disabled: boolean; reason: string }

/** Every type: those the data doesn't suit are disabled, saying why (the current one stays enabled) */
const typeOptions = computed<TypeOption[]>(() => CHART_TYPES.map(type => {
   const why = type === props.chart.type ? null : chartTypeUnavailable(type, fields.value, rows.value);
   return {
      value: type,
      label: t(`chart.${type}`),
      disabled: !!why,
      reason: why ? t(`chart.unavailable.${why}`, { max: PIE_MAX_SLICES }) : ''
   };
}));

/** Icon of each chart type, in the type picker */
const CHART_ICONS: Record<ChartType, string> = {
   line: 'chart',
   bar: 'chart-bar',
   scatter: 'chart-scatter',
   pie: 'chart-pie',
   kpi: 'chart-kpi'
};

const columnOptions = (list: string[]) => list.map(column => ({ value: column, label: column }));
const localeString = (n: number) => n.toLocaleString(locale.value);

const update = (changes: Partial<ChartConfig>) => {
   const next = { ...props.chart, ...changes };
   if (next.seriesBy === undefined) delete next.seriesBy;
   emit('update:chart', next);
};

/** Flags of the config are written only when on */
const setOption = (option: 'stacked' | 'horizontal' | 'area', on: boolean) => {
   const next = { ...props.chart, [option]: true };
   if (!on) delete next[option];
   emit('update:chart', next);
};

const setType = (type: ChartType) => emit('update:chart', changeChartType(props.chart, type, fields.value, rows.value));
const setSingleY = (column: string) => update(props.chart.type === 'kpi' ? { x: column, y: [column] } : { y: [column] });
const setResultIndex = (index: number) => update({ resultIndex: index || undefined });

const toggleY = (column: string) => {
   const y = props.chart.y.includes(column)
      ? props.chart.y.filter(col => col !== column)
      : [...props.chart.y, column];
   if (y.length) update({ y });
};

const cssVar = (style: CSSStyleDeclaration, name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;

/** The option for the current data and theme */
const currentOption = (animation = !isReducedMotion()) => {
   const style = getComputedStyle(chartEl.value);
   return buildChartOption({
      config: props.chart,
      fields: fields.value,
      rows: rows.value,
      palette: readChartPalette(name => style.getPropertyValue(name), appearance.value),
      textColor: cssVar(style, '--text', appearance.value === 'dark' ? '#efefef' : '#1d1d1d'),
      gridColor: cssVar(style, '--border', '#888888'),
      tooltipColor: cssVar(style, '--bg-raised', appearance.value === 'dark' ? '#3f3f3f' : '#ffffff'),
      animation,
      patterns: chartPatterns.value,
      locale: locale.value
   });
};

const render = () => {
   if (!instance || !result.value) return;
   const built = currentOption();
   truncated.value = built.truncated;
   instance.setOption(built.option, { notMerge: true });
};

/** Background of exported images: the panel color, so the theme's text stays readable */
const exportBackground = () => cssVar(getComputedStyle(chartEl.value), '--bg-surface', appearance.value === 'dark' ? '#1d1d1d' : '#ffffff');

const dataUrlToBytes = (dataUrl: string) => Uint8Array.from(atob(dataUrl.split(',')[1]), char => char.charCodeAt(0));

const pngDataUrl = () => instance.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: exportBackground() });

const svgString = () => {
   // The canvas instance can't give an SVG: a hidden SVG instance of the same size draws the same option
   const box = document.createElement('div');
   box.style.cssText = `position:fixed;left:-10000px;width:${chartEl.value.clientWidth}px;height:${chartEl.value.clientHeight}px`;
   document.body.appendChild(box);
   const svg = init(box, null, { renderer: 'svg' });
   try {
      svg.setOption({ ...currentOption(false).option, backgroundColor: exportBackground() });
      return svg.renderToSVGString();
   }
   finally {
      svg.dispose();
      box.remove();
   }
};

const saveImage = async (format: 'png' | 'svg') => {
   if (!instance) return;
   const result = await Application.showSaveDialog({
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
      defaultPath: `chart.${format}`
   });
   if (!result || result.canceled || !result.filePath) return;

   const content = format === 'png' ? dataUrlToBytes(pngDataUrl()) : svgString();
   const { status, response } = await Application.writeFile(result.filePath, content);
   if (status === 'success')
      addNotification({ status: 'success', message: t('general.actionSuccessful', { action: t(format === 'png' ? 'chart.pngImage' : 'chart.svgImage') }) });
   else
      addNotification({ status: 'error', message: response });
};

const copyImage = async () => {
   if (!instance) return;
   try {
      const blob = await (await fetch(pngDataUrl())).blob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      addNotification({ status: 'success', message: t('chart.imageCopied') });
   }
   catch (err) {
      addNotification({ status: 'error', message: (err as Error).message });
   }
};

defineExpose({ saveImage, copyImage });

onMounted(() => {
   instance = init(chartEl.value, null, { renderer: 'canvas' });
   render();
   resizeObserver = new ResizeObserver(() => instance?.resize());
   resizeObserver.observe(chartEl.value);
});

onBeforeUnmount(() => {
   resizeObserver?.disconnect();
   instance?.dispose();
   instance = null;
});

watch(() => props.chart, render, { deep: true });
// By identity only: a deep watch would track every cell of results that can hold 100k rows
watch(() => props.results, render);
// Theme and motion settings change the colors and the animation
watch([appearance, cssVariables, applicationTheme, locale, chartPatterns], () => setTimeout(render), { deep: true });
</script>

<style lang="scss">
.workspace-query-chart {
  display: flex;
  flex-direction: column;

  .chart-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.4rem 0.8rem;
    padding: 0.3rem 0.6rem;

    .form-group {
      display: flex;
      align-items: center;
      gap: 0.3rem;
      margin-bottom: 0;

      .form-label {
        padding: 0;
        white-space: nowrap;
      }

      .form-select {
        min-width: 8rem;
      }
    }

    .y-dropdown {
      .dropdown-toggle {
        display: block;
        width: 12rem;
        overflow: hidden;
        text-align: left;
        cursor: pointer;

        // Several columns: cut with an ellipsis inside the field (the title shows them all)
        .text-ellipsis {
          display: block;
        }
      }

      .menu-item a {
        display: flex;
        align-items: center;
        gap: 0.3rem;
      }
    }

    .chart-type-option {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;

      // Name and reason close together, as one item
      .chart-type-text {
        line-height: 1.2;
      }

      .chart-type-reason {
        display: block;
        line-height: 1.1;
        opacity: 0.8;
      }
    }

    .chart-options {
      gap: 0.8rem;
    }

    .chart-truncated {
      display: flex;
      align-items: center;
      align-self: center;
    }
  }

  .chart-canvas {
    width: 100%;
  }
}
</style>
