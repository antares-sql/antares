/** ECharts with only the pieces the result charts use (keeps the renderer bundle small) */
import { BarChart, LineChart, PieChart, ScatterChart } from 'echarts/charts';
import { AriaComponent, GraphicComponent, GridComponent, LegendComponent, TooltipComponent } from 'echarts/components';
import { init, use } from 'echarts/core';
import { CanvasRenderer, SVGRenderer } from 'echarts/renderers';

use([
   LineChart,
   BarChart,
   ScatterChart,
   PieChart,
   GridComponent,
   TooltipComponent,
   LegendComponent,
   AriaComponent,
   GraphicComponent,
   CanvasRenderer,
   SVGRenderer
]);

export { init };
export type { EChartsType } from 'echarts/core';
