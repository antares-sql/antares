import type { SessionConfigOption } from '@agentclientprotocol/sdk';
import { AiModelOption, AiModelState } from 'common/interfaces/ai';

/** The model selector an ACP agent declares among its session config options */
export interface ModelConfig {
   configId: string;
   state: AiModelState;
}

type SelectOption = { value: string; name: string; description?: string | null };

/** First `select` option of category `model`, groups flattened; null if the agent declares none */
export function modelConfigOf (configOptions?: SessionConfigOption[] | null): ModelConfig | null {
   const option = configOptions?.find(o => o.category === 'model' && o.type === 'select') as
      (SessionConfigOption & { currentValue: string; options: (SelectOption | { options: SelectOption[] })[] }) | undefined;
   if (!option) return null;

   const options: AiModelOption[] = option.options
      .flatMap(o => 'options' in o ? o.options : [o])
      .map(o => ({ id: o.value, name: o.name, ...(o.description ? { description: o.description } : {}) }));
   return { configId: option.id, state: { options, current: option.currentValue ?? null } };
}
