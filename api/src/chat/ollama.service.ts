import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface OllamaResponse {
  message?: {
    content?: string;
  };
}

@Injectable()
export class OllamaService {
  private readonly baseUrl: string;
  private readonly model: string;

  constructor(private readonly config: ConfigService) {
    this.baseUrl = this.config
      .get<string>('OLLAMA_BASE_URL', 'http://127.0.0.1:11434')
      .replace(/\/+$/, '');

    this.model = this.config.get<string>('OLLAMA_MODEL', 'qwen2.5:7b');
  }

  get modelName(): string {
    return this.model;
  }

  async generateReply(
    systemPrompt: string,
    conversation: Array<{ role: 'user' | 'assistant'; content: string }>,
  ): Promise<string> {
    try {
      const response = await fetch(`${this.baseUrl}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(90000),
        body: JSON.stringify({
          model: this.model,
          stream: false,
          messages: [
            { role: 'system', content: systemPrompt },
            ...conversation,
          ],
          options: {
            temperature: 0.2,
            top_p: 0.8,
            repeat_penalty: 1.1,
            num_predict: 300,
          },
        }),
      });

      if (!response.ok) {
        throw new Error(`Ollama HTTP ${response.status}`);
      }

      const data = (await response.json()) as OllamaResponse;
      const answer = data.message?.content?.trim();

      if (!answer) {
        throw new Error('Ollama returned an empty response');
      }

      return answer;
    } catch {
      throw new ServiceUnavailableException(
        'Локальный ИИ временно недоступен. Проверьте, запущен ли Ollama.',
      );
    }
  }
}
