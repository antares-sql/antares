/**
 * ECharts with only the pieces the result charts use.
 * The installers are imported one by one: ts-loader emits CommonJS, so webpack can't tree-shake
 * `echarts/charts` or `echarts/components`, which would bring every chart type into the bundle (~6 MB)
 */
import type { EChartsType } from 'echarts/core';
import { install as BarChart } from 'echarts/lib/chart/bar/install';
import { install as LineChart } from 'echarts/lib/chart/line/install';
import { install as PieChart } from 'echarts/lib/chart/pie/install';
import { install as ScatterChart } from 'echarts/lib/chart/scatter/install';
import { install as AriaComponent } from 'echarts/lib/component/aria/install';
import { install as DataZoomComponent } from 'echarts/lib/component/dataZoom/install';
import { install as GraphicComponent } from 'echarts/lib/component/graphic/install';
import { install as GridComponent } from 'echarts/lib/component/grid/install';
import { install as LegendComponent } from 'echarts/lib/component/legend/install';
import { install as TooltipComponent } from 'echarts/lib/component/tooltip/install';
import { init as initChart, use } from 'echarts/lib/export/core';
import { install as CanvasRenderer } from 'echarts/lib/renderer/installCanvasRenderer';
import { install as SVGRenderer } from 'echarts/lib/renderer/installSVGRenderer';

use([
   LineChart,
   BarChart,
   ScatterChart,
   PieChart,
   GridComponent,
   DataZoomComponent,
   TooltipComponent,
   LegendComponent,
   AriaComponent,
   GraphicComponent,
   CanvasRenderer,
   SVGRenderer
]);

export const init = initChart;
export type { EChartsType };
