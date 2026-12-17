type AIProviderStats = {
  provider: string;
  model: string;
  calls: number;
  tokens: {
    input: number;
    output: number;
    total: number;
    cacheRead: number;
    cacheWrite: number;
  };
  tools: Map<string, number>;
};

const MAX_MODEL_LENGTH = 256;
export const MAX_TOOL_NAME_LENGTH = 256;
const MAX_DISTINCT_ENTRIES = 500;
const MAX_DISTINCT_TOOLS_PER_ENTRY = 100;

export class AIStatistics {
  private calls: Map<string, AIProviderStats> = new Map();

  private getProviderKey(provider: string, model: string): string {
    return `${provider}:${model}`;
  }

  private ensureProviderStats(
    provider: string,
    model: string
  ): AIProviderStats {
    const key = this.getProviderKey(provider, model);

    if (!this.calls.has(key)) {
      this.calls.set(key, {
        provider,
        model,
        calls: 0,
        tokens: {
          input: 0,
          output: 0,
          total: 0,
          cacheRead: 0,
          cacheWrite: 0,
        },
        tools: new Map(),
      });
    }

    return this.calls.get(key)!;
  }

  onAICall({
    provider,
    model,
    inputTokens,
    outputTokens,
    cacheReadTokens = 0,
    cacheWriteTokens = 0,
    toolCalls = [],
  }: {
    provider: string;
    model: string;
    inputTokens: number;
    outputTokens: number;
    cacheReadTokens?: number;
    cacheWriteTokens?: number;
    toolCalls?: string[];
  }) {
    if (!provider || !model) {
      return;
    }

    if (model.length > MAX_MODEL_LENGTH) {
      return;
    }

    if (
      this.calls.size >= MAX_DISTINCT_ENTRIES &&
      !this.calls.has(this.getProviderKey(provider, model))
    ) {
      return;
    }

    const providerStats = this.ensureProviderStats(provider, model);
    providerStats.calls += 1;
    providerStats.tokens.input += inputTokens;
    providerStats.tokens.output += outputTokens;
    providerStats.tokens.total += inputTokens + outputTokens;
    providerStats.tokens.cacheRead += cacheReadTokens;
    providerStats.tokens.cacheWrite += cacheWriteTokens;

    for (const name of toolCalls) {
      if (!name || name.length > MAX_TOOL_NAME_LENGTH) {
        continue;
      }
      const count = providerStats.tools.get(name);
      if (count !== undefined) {
        providerStats.tools.set(name, count + 1);
      } else if (providerStats.tools.size < MAX_DISTINCT_TOOLS_PER_ENTRY) {
        providerStats.tools.set(name, 1);
      }
    }
  }

  getStats() {
    return Array.from(this.calls.values()).map((stats) => {
      return {
        provider: stats.provider,
        model: stats.model,
        calls: stats.calls,
        tokens: {
          input: stats.tokens.input,
          output: stats.tokens.output,
          total: stats.tokens.total,
          cacheRead: stats.tokens.cacheRead,
          cacheWrite: stats.tokens.cacheWrite,
        },
      };
    });
  }

  getToolStats() {
    return Array.from(this.calls.values()).flatMap((stats) =>
      Array.from(stats.tools, ([name, calls]) => ({
        provider: stats.provider,
        model: stats.model,
        name,
        calls,
      }))
    );
  }

  reset() {
    this.calls.clear();
  }

  isEmpty(): boolean {
    return this.calls.size === 0;
  }
}
