import { GauzyCorePlugin as Plugin } from '@gauzy/plugin';
import { BaseAiProviderPlugin } from '@gauzy/plugin-ai-chat';
import { aimlApiProviderDefinition } from './ai-provider-aimlapi.provider';

/**
 * AiProviderAimlApiPlugin
 *
 * Contributes the AI/ML API provider to the AI chat engine
 * (`@gauzy/plugin-ai-chat`) by registering {@link aimlApiProviderDefinition}
 * with the provider registry on bootstrap (see {@link BaseAiProviderPlugin}).
 */
@Plugin({})
export class AiProviderAimlApiPlugin extends BaseAiProviderPlugin {
	protected readonly definition = aimlApiProviderDefinition;
}
