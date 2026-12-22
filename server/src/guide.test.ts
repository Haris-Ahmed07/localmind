import { describe, expect, it } from 'vitest';
import { buildGuide, pickDefaultModel, type GuideData } from './guide.js';

const data: GuideData = {
  addresses: ['192.168.1.20', '10.0.0.5'],
  port: 3000,
  authEnabled: true,
  ollamaVersion: '0.40.2',
  models: [
    { name: 'big:30b', sizeBytes: 19e9, parameterSize: '30B', quantization: 'Q4_K_M', contextLength: 32768, thinking: false },
    { name: 'qwen3:4b', sizeBytes: 2.5e9, parameterSize: '4.0B', quantization: 'Q4_K_M', contextLength: 40960, thinking: true },
  ],
  presets: { 'qwen3:4b': { options: { num_predict: 256 } } },
};

describe('buildGuide', () => {
  const guide = buildGuide(data);

  it('has the base URLs, models and presets', () => {
    expect(guide).toContain('http://192.168.1.20:3000/api');
    expect(guide).toContain('http://192.168.1.20:3000/v1');
    expect(guide).toContain('http://10.0.0.5:3000');
    expect(guide).toContain('| `qwen3:4b` | 2.3 GB | 4.0B | Q4_K_M | 40960 | yes | `{"options":{"num_predict":256}}` |');
  });

  it('puts the checklist first and picks a model that fits in VRAM', () => {
    expect(guide.indexOf('Quick checklist')).toBeLessThan(guide.indexOf('## What this server is'));
    expect(pickDefaultModel(data.models)).toBe('qwen3:4b');
  });

  it('shows the key placeholder only when auth is on', () => {
    expect(guide).toContain('Authorization: Bearer <API_KEY>');
    expect(buildGuide({ ...data, authEnabled: false })).toContain('Authentication is OFF');
  });

  it('covers all endpoints, errors and troubleshooting', () => {
    for (const text of ['/api/embed', '/api/ps', '/api/show', '/api/pull', '/api/delete', '/v1/models', '/v1/embeddings', 'repeat_last_n', '`502`', 'setup-firewall.bat', 'turbo/moe', 'setup-ollama-tuning.bat', 'X-Think-Notice', 'x-priority', 'router/auto', '/agent/api/chat', 'SEARXNG_URL', '/agent/sessions', 'x-cache', 'hf.co/<user>/<repo>:<quant>', '/admin/hf/quants', '/admin/usage', '/admin/models-dir', 'setup-models-folder.bat', '## Projects', '/agent/projects', 'project_id', '/agent/project-templates']) {
      expect(guide).toContain(text);
    }
  });

  it('works with no models and no address', () => {
    const empty = buildGuide({ ...data, addresses: [], models: [], ollamaVersion: null });
    expect(empty).toContain('<SERVER_IP>');
    expect(empty).toContain('<MODEL_NAME>');
  });
});
