import * as t from "tap";
import { parseAIResponse, type AICall } from "./parseAIResponse";

t.test(
  "it extracts model usage from inference responses on custom hosts",
  async (t) => {
    const cases: { path: string; body: unknown; expected: AICall }[] = [
      {
        path: "/proxy/v1/chat/completions",
        body: {
          model: "gpt-4o",
          choices: [{ message: { role: "assistant", content: "Hello" } }],
          usage: {
            prompt_tokens: 100,
            completion_tokens: 20,
            total_tokens: 120,
          },
        },
        expected: {
          model: "gpt-4o",
          inputTokens: 100,
          outputTokens: 20,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          toolCalls: [],
        },
      },
      {
        path: "/openai/deployments/gpt-4o/chat/completions?api-version=2024-10-21",
        body: {
          model: "gpt-4o-2024-08-06",
          choices: [{ message: { role: "assistant", content: "Hello" } }],
          usage: { prompt_tokens: 100, completion_tokens: 20 },
        },
        expected: {
          model: "gpt-4o-2024-08-06",
          inputTokens: 100,
          outputTokens: 20,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          toolCalls: [],
        },
      },
      {
        path: "/proxy/v1/responses",
        body: {
          object: "response",
          model: "gpt-4o",
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: "Hello" }],
            },
          ],
          usage: { input_tokens: 100, output_tokens: 20 },
        },
        expected: {
          model: "gpt-4o",
          inputTokens: 100,
          outputTokens: 20,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          toolCalls: [],
        },
      },
      {
        path: "/proxy/v1/messages",
        body: {
          type: "message",
          model: "claude-sonnet-4-20250514",
          content: [{ type: "text", text: "Hello" }],
          usage: { input_tokens: 100, output_tokens: 20 },
        },
        expected: {
          model: "claude-sonnet-4-20250514",
          inputTokens: 100,
          outputTokens: 20,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          toolCalls: [],
        },
      },
      {
        path: "/v1/projects/p/locations/us-east5/publishers/anthropic/models/claude-sonnet-4:rawPredict",
        body: {
          model: "claude-sonnet-4-20250514",
          content: [{ type: "text", text: "Hello" }],
          usage: { input_tokens: 100, output_tokens: 20 },
        },
        expected: {
          model: "claude-sonnet-4-20250514",
          inputTokens: 100,
          outputTokens: 20,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          toolCalls: [],
        },
      },
      {
        path: "/v1beta/models/gemini-2.5-flash:generateContent?key=secret",
        body: {
          modelVersion: "gemini-2.5-flash",
          candidates: [
            { content: { role: "model", parts: [{ text: "Hello" }] } },
          ],
          usageMetadata: {
            promptTokenCount: 98,
            toolUsePromptTokenCount: 2,
            candidatesTokenCount: 15,
            thoughtsTokenCount: 5,
          },
        },
        expected: {
          model: "gemini-2.5-flash",
          inputTokens: 100,
          outputTokens: 20,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          toolCalls: [],
        },
      },
      {
        path: "/v1/projects/p/locations/us-central1/publishers/google/models/gemini-2.5-flash:generateContent",
        body: {
          candidates: [
            { content: { role: "model", parts: [{ text: "Hello" }] } },
          ],
          usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20 },
        },
        expected: {
          model: "gemini-2.5-flash",
          inputTokens: 100,
          outputTokens: 20,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          toolCalls: [],
        },
      },
      {
        path: "/v1beta/interactions",
        body: {
          id: "abc",
          status: "completed",
          created: "2026-01-01T00:00:00Z",
          model: "gemini-2.5-flash",
          usage: {
            total_input_tokens: 15,
            total_output_tokens: 7,
            total_cached_tokens: 10,
          },
        },
        expected: {
          model: "gemini-2.5-flash",
          inputTokens: 15,
          outputTokens: 7,
          cacheReadTokens: 10,
          cacheWriteTokens: 0,
          toolCalls: [],
        },
      },
      {
        path: "/model/us.anthropic.claude-sonnet-4-20250514-v1%3A0/converse",
        body: {
          output: {
            message: { role: "assistant", content: [{ text: "Hello" }] },
          },
          usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 },
        },
        expected: {
          model: "us.anthropic.claude-sonnet-4-20250514-v1:0",
          inputTokens: 100,
          outputTokens: 20,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          toolCalls: [],
        },
      },
      {
        path: "/model/anthropic.claude-sonnet-4-20250514-v1%3A0/invoke",
        body: {
          model: "claude-sonnet-4-20250514",
          content: [{ type: "text", text: "Hello" }],
          usage: { input_tokens: 100, output_tokens: 20 },
        },
        expected: {
          model: "anthropic.claude-sonnet-4-20250514-v1:0",
          inputTokens: 100,
          outputTokens: 20,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          toolCalls: [],
        },
      },
    ];
    for (const { path, body, expected } of cases) {
      t.same(
        parseAIResponse(new URL(path, "https://gateway.internal"), body),
        expected,
        path
      );
    }
  }
);

t.test("it ignores Gemini interactions without usage", async (t) => {
  t.equal(
    parseAIResponse(
      new URL("/v1beta/interactions", "https://gateway.internal"),
      { id: "abc", status: "in_progress", model: "gemini-2.5-flash" }
    ),
    undefined
  );
});

t.test(
  "it ignores interactions with usage but no model or agent",
  async (t) => {
    t.equal(
      parseAIResponse(new URL("https://gateway.internal/interactions"), {
        usage: {},
      }),
      undefined
    );
  }
);

t.test("it ignores inherited model and usage fields", async (t) => {
  const paths = [
    "/v1/chat/completions",
    "/v1/responses",
    "/v1/messages",
    "/models/gemini-from-path:generateContent",
    "/model/bedrock-from-path/converse",
    "/model/bedrock-from-path/invoke",
  ];
  const polluted = {
    model: "inherited-model",
    modelVersion: "inherited-version",
    usage: { prompt_tokens: 999, input_tokens: 999, inputTokens: 999 },
    usageMetadata: { promptTokenCount: 999 },
    prompt_tokens: 999,
    completion_tokens: 999,
    input_tokens: 999,
    output_tokens: 999,
    inputTokens: 999,
    outputTokens: 999,
    promptTokenCount: 999,
    toolUsePromptTokenCount: 999,
    candidatesTokenCount: 999,
    thoughtsTokenCount: 999,
  };
  const descriptors = Object.getOwnPropertyDescriptors(Object.prototype);
  try {
    for (const [key, value] of Object.entries(polluted)) {
      Object.defineProperty(Object.prototype, key, {
        value,
        configurable: true,
        writable: true,
        enumerable: true,
      });
    }
    for (const path of paths) {
      const url = new URL(path, "https://gateway.internal");
      // oxlint-disable-next-line eslint/no-nested-ternary
      const model = path.includes("gemini")
        ? "gemini-from-path"
        : path.includes("bedrock")
          ? "bedrock-from-path"
          : "own-model";
      t.same(
        parseAIResponse(url, JSON.parse('{"model":"own-model"}')),
        {
          model,
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          toolCalls: [],
        },
        path
      );
      t.same(
        parseAIResponse(
          url,
          JSON.parse('{"model":"own-model","usage":{},"usageMetadata":{}}')
        ),
        {
          model,
          inputTokens: 0,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          toolCalls: [],
        },
        path
      );
      if (!path.includes("gemini") && !path.includes("bedrock")) {
        t.equal(parseAIResponse(url, JSON.parse("{}")), undefined, path);
      }
    }
  } finally {
    for (const key of Object.keys(polluted)) {
      const descriptor = Object.prototype.hasOwnProperty.call(descriptors, key)
        ? descriptors[key]
        : undefined;
      if (descriptor) {
        Object.defineProperty(Object.prototype, key, descriptor);
      } else {
        delete (Object.prototype as Record<string, unknown>)[key];
      }
    }
  }
});

t.test(
  "it records model-only responses without requiring the full response shape",
  async (t) => {
    const url = new URL("https://gateway.internal/v1/responses");
    t.same(parseAIResponse(url, { model: "gpt-4o" }), {
      model: "gpt-4o",
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      toolCalls: [],
    });
    t.same(
      parseAIResponse(url, {
        model: "gpt-4o",
        usage: { input_tokens: -1, output_tokens: "20" },
      }),
      {
        model: "gpt-4o",
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        toolCalls: [],
      }
    );
    t.equal(
      parseAIResponse(url, { error: { message: "Rate limit exceeded" } }),
      undefined
    );
    t.equal(
      parseAIResponse(new URL("https://gateway.internal/v1/embeddings"), {
        model: "text-embedding-3-small",
      }),
      undefined
    );
  }
);

t.test("it extracts cached tokens", async (t) => {
  t.same(
    parseAIResponse(new URL("https://api.openai.com/v1/responses"), {
      model: "gpt-4o",
      usage: {
        input_tokens: 100,
        output_tokens: 20,
        input_tokens_details: { cached_tokens: 40, cache_write_tokens: 7 },
      },
    }),
    {
      model: "gpt-4o",
      inputTokens: 100,
      outputTokens: 20,
      cacheReadTokens: 40,
      cacheWriteTokens: 7,
      toolCalls: [],
    }
  );
  t.same(
    parseAIResponse(new URL("https://api.anthropic.com/v1/messages"), {
      model: "claude",
      usage: {
        input_tokens: 1,
        output_tokens: 2,
        cache_read_input_tokens: 3,
        cache_creation_input_tokens: 4,
      },
    }),
    {
      model: "claude",
      inputTokens: 8,
      outputTokens: 2,
      cacheReadTokens: 3,
      cacheWriteTokens: 4,
      toolCalls: [],
    }
  );
  t.same(
    parseAIResponse(
      new URL(
        "https://bedrock-runtime.us-east-1.amazonaws.com/model/m/converse"
      ),
      {
        usage: {
          inputTokens: 10,
          outputTokens: 2,
          cacheReadInputTokens: 3,
          cacheWriteInputTokens: 4,
        },
      }
    ),
    {
      model: "m",
      inputTokens: 17,
      outputTokens: 2,
      cacheReadTokens: 3,
      cacheWriteTokens: 4,
      toolCalls: [],
    }
  );
});

t.test("it adds Gemini Interactions tool-use and thought tokens", async (t) => {
  t.same(
    parseAIResponse(new URL("https://example.com/v1beta/interactions"), {
      model: "gemini",
      usage: {
        total_input_tokens: 10,
        total_tool_use_tokens: 5,
        total_output_tokens: 20,
        total_thought_tokens: 7,
        total_cached_tokens: 4,
      },
    }),
    {
      model: "gemini",
      inputTokens: 15,
      outputTokens: 27,
      cacheReadTokens: 4,
      cacheWriteTokens: 0,
      toolCalls: [],
    }
  );
});

t.test("it uses the agent of a Gemini interaction as model", async (t) => {
  t.same(
    parseAIResponse(new URL("https://example.com/v1beta/interactions"), {
      agent: "deep-research",
      usage: { total_input_tokens: 3, total_output_tokens: 4 },
    }),
    {
      model: "deep-research",
      inputTokens: 3,
      outputTokens: 4,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      toolCalls: [],
    }
  );
});

t.test(
  "it falls back to the ARN when a Bedrock response has no model",
  async (t) => {
    const arn = encodeURIComponent("arn:aws:bedrock:us-east-1:1:profile/abc");
    t.same(
      parseAIResponse(new URL(`https://example.com/model/${arn}/converse`), {
        usage: { inputTokens: 1, outputTokens: 2 },
      })?.model,
      "arn:aws:bedrock:us-east-1:1:profile/abc"
    );
    t.same(
      parseAIResponse(new URL(`https://example.com/model/${arn}/converse`), {
        model: "claude",
        usage: {},
      })?.model,
      "claude"
    );
  }
);

function toolCallsOf(path: string, body: unknown) {
  return parseAIResponse(new URL(path, "https://gateway.internal"), body)
    ?.toolCalls;
}

t.test("it extracts tool calls from OpenAI chat completions", async (t) => {
  t.same(
    toolCallsOf("/v1/chat/completions", {
      model: "gpt-4o",
      choices: [
        {
          message: {
            tool_calls: [
              {
                type: "function",
                function: { name: "search", arguments: "{}" },
              },
              {
                type: "function",
                function: { name: "search", arguments: "{}" },
              },
              { type: "custom", custom: { name: "patch", input: "x" } },
            ],
          },
        },
        { message: { function_call: { name: "legacy" } } },
      ],
    }),
    ["search", "search", "patch", "legacy"]
  );
});

t.test("it extracts tool calls from OpenAI responses", async (t) => {
  t.same(
    toolCallsOf("/v1/responses", {
      model: "gpt-4o",
      output: [
        { type: "message", name: "ignored" },
        { type: "function_call", name: "search", arguments: "{}" },
        { type: "custom_tool_call", name: "patch" },
      ],
    }),
    ["search", "patch"]
  );
});

t.test("it extracts client tool calls from Anthropic messages", async (t) => {
  t.same(
    toolCallsOf("/v1/messages", {
      model: "claude",
      content: [
        { type: "text", text: "hi", name: "ignored" },
        { type: "tool_use", name: "get_weather", input: {} },
        { type: "server_tool_use", name: "web_search" },
        { type: "mcp_tool_use", name: "mcp_tool" },
      ],
    }),
    ["get_weather"]
  );
});

t.test("it extracts tool calls from Bedrock invoke", async (t) => {
  t.same(
    toolCallsOf("/model/m/invoke", {
      content: [{ type: "tool_use", name: "get_weather" }],
    }),
    ["get_weather"]
  );
});

t.test("it extracts tool calls from Bedrock converse", async (t) => {
  t.same(
    toolCallsOf("/model/m/converse", {
      output: {
        message: {
          content: [{ text: "hi" }, { toolUse: { name: "get_weather" } }],
        },
      },
    }),
    ["get_weather"]
  );
});

t.test("it extracts tool calls from Gemini generateContent", async (t) => {
  t.same(
    toolCallsOf("/v1beta/models/gemini:generateContent", {
      candidates: [
        {
          content: {
            parts: [
              { text: "hi" },
              {
                functionCall: { name: "get_weather", args: { city: "Paris" } },
                thoughtSignature: "CuIBAVjVB3vLb6Ee",
              },
            ],
            role: "model",
          },
        },
      ],
    }),
    ["get_weather"]
  );
});

t.test("it extracts tool calls from Gemini Interactions steps", async (t) => {
  t.same(
    toolCallsOf("/v1beta/interactions", {
      model: "gemini",
      usage: {},
      steps: [
        { type: "user_input", content: "hi" },
        { type: "thought" },
        { type: "function_call", id: "1", name: "lookup", arguments: {} },
      ],
    }),
    ["lookup"]
  );
});

t.test("it extracts tool calls from legacy Gemini Interactions", async (t) => {
  t.same(
    toolCallsOf("/v1beta/interactions", {
      model: "gemini",
      usage: {},
      outputs: [{ type: "text" }, { type: "function_call", name: "lookup" }],
    }),
    ["lookup"]
  );
});

t.test("it ignores malformed tool call sections", async (t) => {
  const url = new URL("https://gateway.internal/v1/messages");
  const bodies: unknown[] = [
    { model: "claude", content: "text" },
    { model: "claude", content: [null, 1, "x", [], { type: "tool_use" }] },
    { model: "claude", content: [{ type: "tool_use", name: 5 }] },
    { model: "claude", content: [{ type: "tool_use", name: "" }] },
    {
      model: "claude",
      content: [{ type: "tool_use", name: "a".repeat(257) }],
    },
  ];
  for (const body of bodies) {
    const call = parseAIResponse(url, body);
    t.equal(call?.model, "claude");
    t.same(call?.toolCalls, []);
  }
});

t.test("it ignores inherited tool call fields", async (t) => {
  Object.defineProperty(Object.prototype, "tool_calls", {
    value: [{ function: { name: "inherited" } }],
    configurable: true,
  });
  Object.defineProperty(Object.prototype, "content", {
    value: [{ type: "tool_use", name: "inherited" }],
    configurable: true,
  });
  try {
    t.same(
      parseAIResponse(new URL("https://gateway.internal/v1/messages"), {
        model: "claude",
      })?.toolCalls,
      []
    );
    t.same(
      parseAIResponse(new URL("https://gateway.internal/v1/chat/completions"), {
        model: "gpt",
        choices: [{ message: {} }],
      })?.toolCalls,
      []
    );
  } finally {
    delete (Object.prototype as Record<string, unknown>).tool_calls;
    delete (Object.prototype as Record<string, unknown>).content;
  }
});

t.test("it limits the number of tool calls per response", async (t) => {
  const content = Array.from({ length: 1000 }, () => ({
    type: "tool_use",
    name: "x",
  }));
  const call = parseAIResponse(
    new URL("https://gateway.internal/v1/messages"),
    { model: "claude", content }
  );
  t.equal(call?.toolCalls.length, 100);
});
