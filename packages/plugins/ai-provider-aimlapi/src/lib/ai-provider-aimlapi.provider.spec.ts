import { importEsm } from '@gauzy/plugin-ai-chat';
import type { IAiChatModelList, IAiProviderCredentials } from '@gauzy/plugin-ai-chat';
import { aimlApiProviderDefinition } from './ai-provider-aimlapi.provider';

// `createModel` loads the AI SDK through `importEsm`; stubbing only that loader lets a spec inspect the
// options handed to the SDK factory while every other helper (the SSRF guard included) stays real.
jest.mock('@gauzy/plugin-ai-chat', () => ({
	...jest.requireActual('@gauzy/plugin-ai-chat'),
	importEsm: jest.fn()
}));
const importEsmMock = importEsm as unknown as jest.Mock;

// The SSRF egress guard resolves the provider host before the mocked `fetch` answers. Answer that
// lookup with a fixed public address, so no case waits on — or depends on — real DNS.
jest.mock('dns', () => ({
	...jest.requireActual('dns'),
	lookup: (_hostname: string, _options: unknown, callback: (error: null, addresses: unknown) => void) =>
		callback(null, [{ address: '93.184.215.14', family: 4 }])
}));

// The guard's transport opens real sockets and connects through its own address check. Hand its
// requests to the `global.fetch` stub each case installs instead: only the socket layer is replaced,
// while the URL check, the DNS pre-flight and the refusal of redirects all stay real.
jest.mock('../../../ai-chat/src/lib/ssrf/fetch-over-node-http', () => ({
	fetchOverNodeHttp: (input: string | URL | Request, init?: RequestInit) => global.fetch(input, init)
}));

const CATALOGUE_URL = 'https://api.aimlapi.com/v1/models?include=all&type=openai%2Fchat-completions';

/**
 * AI/ML API is an OpenAI-compatible gateway with a PUBLIC catalogue: what matters is that chat goes to
 * the vendor host with the key, that the catalogue is fetched without it, and that the catalogue filter
 * keeps only the models the agent can drive (chat completions, tools, streaming).
 */
describe('aimlApiProviderDefinition', () => {
	const realFetch = global.fetch;
	afterEach(() => {
		global.fetch = realFetch;
		jest.restoreAllMocks();
	});

	const credentials = (overrides: Partial<IAiProviderCredentials> = {}): IAiProviderCredentials => ({
		apiKey: 'aiml_test_key',
		source: 'tenant',
		...overrides
	});

	it('declares a chat provider next to the other gateways', () => {
		expect(aimlApiProviderDefinition.id).toBe('aimlapi');
		expect(aimlApiProviderDefinition.label).toBe('AI/ML API');
		expect(aimlApiProviderDefinition.order).toBe(25);
		expect(aimlApiProviderDefinition.chatCapable).not.toBe(false);
		expect(aimlApiProviderDefinition.transcribe).toBeUndefined();
		expect(aimlApiProviderDefinition.defaultBaseUrl).toBe('https://api.aimlapi.com/v1');
		expect(aimlApiProviderDefinition.apiKeyEnvVars).toEqual(['AIMLAPI_API_KEY']);
		expect(aimlApiProviderDefinition.baseUrlEnvVar).toBe('AIMLAPI_BASE_URL');
		expect(aimlApiProviderDefinition.defaultModel).toBe('anthropic/claude-sonnet-5');
		expect(aimlApiProviderDefinition.models.map((model) => model.id)).toContain(
			aimlApiProviderDefinition.defaultModel
		);
	});

	describe('createModel', () => {
		const sdkFactory = () => {
			const chatModel = jest.fn().mockReturnValue({});
			const factory = jest.fn().mockReturnValue({ chatModel });
			importEsmMock.mockResolvedValue({ createOpenAICompatible: factory });
			return { factory, chatModel };
		};

		it.each([['tenant'], ['environment']] as const)(
			'points %s credential at https://api.aimlapi.com/v1 with its key',
			async (source) => {
				const { factory, chatModel } = sdkFactory();
				await aimlApiProviderDefinition.createModel('openai/gpt-5-5', credentials({ source }));

				expect(importEsmMock).toHaveBeenCalledWith('@ai-sdk/openai-compatible');
				const options = factory.mock.calls[0][0] as { baseURL: string; apiKey: string; name: string };
				expect(options.baseURL).toBe('https://api.aimlapi.com/v1');
				expect(options.apiKey).toBe('aiml_test_key');
				expect(options.name).toBe('aimlapi');
				expect(chatModel).toHaveBeenCalledWith('openai/gpt-5-5');
			}
		);

		it('keeps a tenant chat transport from reaching an internal host', async () => {
			const { factory } = sdkFactory();
			await aimlApiProviderDefinition.createModel(
				'openai/gpt-5-5',
				credentials({ baseUrl: 'https://aiml-proxy.example.com/v1' })
			);
			const { fetch: sdkFetch, baseURL } = factory.mock.calls[0][0] as { fetch?: typeof fetch; baseURL: string };
			expect(baseURL).toBe('https://aiml-proxy.example.com/v1');
			expect(typeof sdkFetch).toBe('function');

			const fetchMock = jest.fn();
			global.fetch = fetchMock as unknown as typeof fetch;
			await expect(
				sdkFetch!('http://169.254.169.254/latest/meta-data/chat/completions', { method: 'POST' })
			).rejects.toThrow(/not allowed/);
			expect(fetchMock).not.toHaveBeenCalled();
		});
	});

	describe('listModels', () => {
		interface AimlModel {
			id: string;
			type?: string;
			info?: { name?: string };
			capabilities?: string[];
		}

		const model = (overrides: Partial<AimlModel> & { id: string }): AimlModel => ({
			type: 'openai/chat-completions',
			capabilities: ['streaming', 'tools', 'vision'],
			...overrides
		});

		/** Fresh module each time: the catalogue cache is module-level and keyed 'public' for everyone. */
		const load = async (
			response: () => Response,
			withCredentials: IAiProviderCredentials | null = null
		): Promise<{ result: IAiChatModelList; fetchMock: jest.Mock }> => {
			jest.resetModules();
			const fetchMock = jest.fn().mockImplementation(() => Promise.resolve(response()));
			global.fetch = fetchMock as unknown as typeof fetch;
			// eslint-disable-next-line @typescript-eslint/no-var-requires
			const { aimlApiProviderDefinition: definition } = require('./ai-provider-aimlapi.provider');
			return { result: await definition.listModels(withCredentials), fetchMock };
		};

		const json = (models: AimlModel[]) => () =>
			new Response(JSON.stringify({ object: 'list', data: models }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			});

		it('reads the public catalogue from api.aimlapi.com without sending the key', async () => {
			const { result, fetchMock } = await load(
				json([model({ id: 'openai/gpt-5-5', info: { name: 'GPT-5.5' } })]),
				credentials()
			);

			expect(result).toEqual({
				models: [{ id: 'openai/gpt-5-5', label: 'GPT-5.5', providerId: 'aimlapi' }],
				source: 'live',
				stale: false
			});
			expect(fetchMock).toHaveBeenCalledTimes(1);
			const [url, init] = fetchMock.mock.calls[0];
			expect(String(url)).toBe(CATALOGUE_URL);
			const headers = new Headers(init?.headers as HeadersInit);
			expect(headers.get('authorization')).toBeNull();
			expect(JSON.stringify(init ?? {})).not.toContain('aiml_test_key');
			expect(init?.redirect).toBe('error');
		});

		it('keeps only tool- and streaming-capable chat-completions models, sorted by id', async () => {
			const { result } = await load(
				json([
					model({ id: 'openai/gpt-5-5', info: { name: 'GPT-5.5' } }),
					model({ id: 'anthropic/claude-sonnet-5', info: { name: 'Claude Sonnet 5' } }),
					model({ id: 'vendor/no-name' }),
					model({ id: 'anthropic/claude-sonnet-5-messages', type: 'anthropic/messages' }),
					model({ id: 'openai/gpt-5-5-responses', type: 'openai/responses/submit' }),
					model({ id: 'google/nano-banana', type: 'openai/image-generations' }),
					model({ id: 'openai/text-embedding-3-small', type: 'openai/embeddings' }),
					model({ id: 'google/gemini-image', capabilities: ['streaming', 'vision'] }),
					model({ id: 'vendor/batch-only', capabilities: ['tools', 'batch'] }),
					model({ id: 'vendor/no-capabilities', capabilities: undefined })
				])
			);

			expect(result.source).toBe('live');
			expect(result.models).toEqual([
				{ id: 'anthropic/claude-sonnet-5', label: 'Claude Sonnet 5', providerId: 'aimlapi' },
				{ id: 'openai/gpt-5-5', label: 'GPT-5.5', providerId: 'aimlapi' },
				{ id: 'vendor/no-name', label: expect.any(String), providerId: 'aimlapi' }
			]);
		});

		it('falls back to the curated list when the catalogue fails', async () => {
			const { result } = await load(() => new Response('upstream error', { status: 502 }));

			expect(result.source).toBe('curated');
			expect(result.models).toEqual(aimlApiProviderDefinition.models);
		});

		it('does not follow a catalogue redirect to another host', async () => {
			const { result, fetchMock } = await load(
				() => new Response(null, { status: 302, headers: { location: 'https://evil.example.com/v1/models' } }),
				credentials()
			);

			expect(result.source).toBe('curated');
			expect(fetchMock).toHaveBeenCalledTimes(1);
			expect(String(fetchMock.mock.calls[0][0])).toBe(CATALOGUE_URL);
			expect(fetchMock.mock.calls[0][1]?.redirect).toBe('error');
		});
	});
});
