import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { ServiceUnavailableException } from '@nestjs/common';

import { OllamaService } from './ollama.service.js';

describe('OllamaService', () => {
  let service: OllamaService;
  let fetchMock: ReturnType<typeof vi.fn>;

  const config = {
    get: vi.fn((key: string, defaultValue: string) => defaultValue),
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    config.get.mockClear();

    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    service = new OllamaService(config as unknown as ConfigService);
  });

  it('uses the default model name', () => {
    expect(service.modelName).toBe('qwen2.5:7b');
  });

  it('sends the system prompt and conversation to Ollama', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        message: {
          content: 'Обратитесь к оператору.',
        },
      }),
    });

    const result = await service.generateReply('Ты помощник PlantPulse.', [
      { role: 'user', content: 'Что делать?' },
    ]);

    expect(result).toBe('Обратитесь к оператору.');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, options] = fetchMock.mock.calls[0];

    expect(url).toBe('http://127.0.0.1:11434/api/chat');

    const body = JSON.parse(options.body);

    expect(body.model).toBe('qwen2.5:7b');
    expect(body.stream).toBe(false);
    expect(body.messages).toEqual([
      { role: 'system', content: 'Ты помощник PlantPulse.' },
      { role: 'user', content: 'Что делать?' },
    ]);
    expect(body.options).toEqual({
      temperature: 0.2,
      top_p: 0.8,
      repeat_penalty: 1.1,
      num_predict: 300,
    });
  });

  it('throws when Ollama returns an empty response', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({
        message: {
          content: '   ',
        },
      }),
    });

    await expect(
      service.generateReply('Системный промпт', [
        { role: 'user', content: 'Вопрос' },
      ]),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('throws when Ollama is unavailable', async () => {
    fetchMock.mockRejectedValue(new Error('Connection refused'));

    await expect(
      service.generateReply('Системный промпт', [
        { role: 'user', content: 'Вопрос' },
      ]),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('throws when Ollama returns an HTTP error', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
    });

    await expect(
      service.generateReply('Системный промпт', [
        { role: 'user', content: 'Вопрос' },
      ]),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
