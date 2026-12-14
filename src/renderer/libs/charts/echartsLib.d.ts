/** Types of the ECharts modules imported one by one in ./echarts.ts (the package types only its entry points) */
declare module 'echarts/lib/export/core' {
   export { init, use } from 'echarts/core';
}

declare module 'echarts/lib/*' {
   /** An extension installer, as `use()` takes it */
   export const install: Extract<Parameters<typeof import('echarts/core').use>[0], (...args: never[]) => void>;
}
