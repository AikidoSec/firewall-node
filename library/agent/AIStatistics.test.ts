import * as t from "tap";
import { AIStatistics } from "./AIStatistics";

t.test("it initializes with empty state", async () => {
  const stats = new AIStatistics();

  t.same(stats.getStats(), []);
  t.equal(stats.isEmpty(), true);
});

t.test("it tracks basic AI calls", async () => {
  const stats = new AIStatistics();

  stats.onAICall({
    provider: "openai",
    model: "gpt-4",
    inputTokens: 100,
    outputTokens: 50,
  });

  const result = stats.getStats();
  t.equal(result.length, 1);
  t.same(result[0], {
    provider: "openai",
    model: "gpt-4",
    calls: 1,
    tokens: {
      input: 100,
      output: 50,
      total: 150,
      cacheRead: 0,
      cacheWrite: 0,
    },
  });

  t.equal(stats.isEmpty(), false);
});

t.test("it tracks multiple calls to the same provider/model", async () => {
  const stats = new AIStatistics();

  stats.onAICall({
    provider: "openai",
    model: "gpt-4",
    inputTokens: 100,
    outputTokens: 50,
  });

  stats.onAICall({
    provider: "openai",
    model: "gpt-4",
    inputTokens: 200,
    outputTokens: 75,
  });

  const result = stats.getStats();
  t.same(result.length, 1);
  t.same(result[0], {
    provider: "openai",
    model: "gpt-4",
    calls: 2,
    tokens: {
      input: 300,
      output: 125,
      total: 425,
      cacheRead: 0,
      cacheWrite: 0,
    },
  });
});

t.test(
  "it tracks different provider/model combinations separately",
  async () => {
    const stats = new AIStatistics();

    stats.onAICall({
      provider: "openai",
      model: "gpt-4",
      inputTokens: 100,
      outputTokens: 50,
    });

    stats.onAICall({
      provider: "openai",
      model: "gpt-3.5-turbo",
      inputTokens: 80,
      outputTokens: 40,
    });

    stats.onAICall({
      provider: "anthropic",
      model: "claude-3",
      inputTokens: 120,
      outputTokens: 60,
    });

    const result = stats.getStats();
    t.equal(result.length, 3);

    // Sort by provider:model for consistent testing
    result.sort((a, b) =>
      `${a.provider}:${a.model}`.localeCompare(`${b.provider}:${b.model}`)
    );

    t.same(result[0], {
      provider: "anthropic",
      model: "claude-3",
      calls: 1,
      tokens: {
        input: 120,
        output: 60,
        total: 180,
        cacheRead: 0,
        cacheWrite: 0,
      },
    });

    t.same(result[1], {
      provider: "openai",
      model: "gpt-3.5-turbo",
      calls: 1,
      tokens: {
        input: 80,
        output: 40,
        total: 120,
        cacheRead: 0,
        cacheWrite: 0,
      },
    });

    t.same(result[2], {
      provider: "openai",
      model: "gpt-4",
      calls: 1,
      tokens: {
        input: 100,
        output: 50,
        total: 150,
        cacheRead: 0,
        cacheWrite: 0,
      },
    });
  }
);

t.test("it resets all statistics", async () => {
  const stats = new AIStatistics();

  stats.onAICall({
    provider: "openai",
    model: "gpt-4",
    inputTokens: 100,
    outputTokens: 50,
  });

  stats.onAICall({
    provider: "anthropic",
    model: "claude-3",
    inputTokens: 120,
    outputTokens: 60,
  });

  t.equal(stats.isEmpty(), false);
  t.equal(stats.getStats().length, 2);

  stats.reset();

  t.equal(stats.isEmpty(), true);
  t.same(stats.getStats(), []);
});

t.test("it handles zero token inputs", async () => {
  const stats = new AIStatistics();

  stats.onAICall({
    provider: "openai",
    model: "gpt-4",
    inputTokens: 0,
    outputTokens: 0,
  });

  const result = stats.getStats();
  t.equal(result.length, 1);
  t.same(result[0].tokens, {
    input: 0,
    output: 0,
    total: 0,
    cacheRead: 0,
    cacheWrite: 0,
  });
});

t.test("called with empty provider", async () => {
  const stats = new AIStatistics();

  stats.onAICall({
    provider: "",
    model: "gpt-4",
    inputTokens: 100,
    outputTokens: 50,
  });

  t.same(true, stats.isEmpty());
});

t.test("called with empty model", async () => {
  const stats = new AIStatistics();

  stats.onAICall({
    provider: "openai",
    model: "",
    inputTokens: 100,
    outputTokens: 50,
  });

  t.same(true, stats.isEmpty());
});

t.test("it tracks cache tokens", async () => {
  const stats = new AIStatistics();
  stats.onAICall({
    provider: "https://api.openai.com",
    model: "gpt-4o",
    inputTokens: 100,
    outputTokens: 20,
    cacheReadTokens: 40,
    cacheWriteTokens: 5,
  });
  stats.onAICall({
    provider: "https://api.openai.com",
    model: "gpt-4o",
    inputTokens: 10,
    outputTokens: 2,
  });
  t.same(stats.getStats(), [
    {
      provider: "https://api.openai.com",
      model: "gpt-4o",
      calls: 2,
      tokens: {
        input: 110,
        output: 22,
        total: 132,
        cacheRead: 40,
        cacheWrite: 5,
      },
    },
  ]);
});

t.test("it bounds untrusted model names", async (t) => {
  const stats = new AIStatistics();
  stats.onAICall({
    provider: "openai",
    model: "a".repeat(100_000),
    inputTokens: 1,
    outputTokens: 1,
  });
  t.same(stats.isEmpty(), true);

  stats.reset();
  for (let i = 0; i < 2000; i++) {
    stats.onAICall({
      provider: "openai",
      model: `model-${i}`,
      inputTokens: 1,
      outputTokens: 1,
    });
  }
  const result = stats.getStats();
  t.equal(result.length, 500);
});

t.test("it counts tool calls per provider, model and name", async () => {
  const stats = new AIStatistics();
  const call = { provider: "https://api.openai.com", model: "gpt-4o" };

  stats.onAICall({
    ...call,
    inputTokens: 1,
    outputTokens: 1,
    toolCalls: ["search", "search", "a:b"],
  });
  stats.onAICall({
    ...call,
    inputTokens: 1,
    outputTokens: 1,
    toolCalls: ["search"],
  });
  stats.onAICall({
    provider: "https://api.openai.com",
    model: "gpt-4o:search",
    inputTokens: 1,
    outputTokens: 1,
    toolCalls: ["x"],
  });

  t.same(stats.getToolStats(), [
    { ...call, name: "search", calls: 3 },
    { ...call, name: "a:b", calls: 1 },
    {
      provider: "https://api.openai.com",
      model: "gpt-4o:search",
      name: "x",
      calls: 1,
    },
  ]);
  t.equal(stats.isEmpty(), false);

  stats.reset();
  t.same(stats.getToolStats(), []);
  t.equal(stats.isEmpty(), true);
});

t.test("it ignores tools of ignored calls and invalid tool names", async () => {
  const stats = new AIStatistics();

  stats.onAICall({
    provider: "openai",
    model: "a".repeat(1000),
    inputTokens: 1,
    outputTokens: 1,
    toolCalls: ["search"],
  });
  stats.onAICall({
    provider: "openai",
    model: "gpt-4o",
    inputTokens: 1,
    outputTokens: 1,
    toolCalls: ["", "a".repeat(1000)],
  });
  t.same(stats.getToolStats(), []);
});

t.test("it limits the number of distinct tools per model", async () => {
  const stats = new AIStatistics();

  stats.onAICall({
    provider: "openai",
    model: "gpt-4o",
    inputTokens: 1,
    outputTokens: 1,
    toolCalls: Array.from({ length: 2000 }, (_, i) => `tool-${i}`),
  });
  t.equal(stats.getToolStats().length, 100);

  stats.onAICall({
    provider: "openai",
    model: "gpt-4o",
    inputTokens: 1,
    outputTokens: 1,
    toolCalls: ["tool-0"],
  });
  t.equal(stats.getToolStats()[0].calls, 2);
});
