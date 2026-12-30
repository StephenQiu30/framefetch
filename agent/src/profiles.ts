// These are the only destinations the agent can select. An operation carries a
// profile identifier, never an endpoint, a URL suffix or arbitrary HTTP options.
export const profiles = [
  { id: 'volcengine-ark-v3', engine: 'volcengine', base: 'https://ark.cn-beijing.volces.com/api/v3', catalog: true },
  { id: 'volcengine-coding-v3', engine: 'volcengine', base: 'https://ark.cn-beijing.volces.com/api/coding/v3', catalog: false },
  { id: 'volcengine-agent-v3', engine: 'volcengine', base: 'https://ark.cn-beijing.volces.com/api/plan/v3', catalog: false },
  { id: 'deepseek-official', engine: 'deepseek', base: 'https://api.deepseek.com', catalog: true },
  { id: 'openai-official', engine: 'openai', base: 'https://api.openai.com/v1', catalog: true },
] as const;
