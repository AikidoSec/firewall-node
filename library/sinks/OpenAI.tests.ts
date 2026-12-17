import * as t from "tap";
import { createServer } from "http";
import type { AddressInfo } from "net";
import { startTestAgent } from "../helpers/startTestAgent";
import { OpenAI as OpenAISink } from "./OpenAI";
import { Undici } from "./Undici";
import { HTTPRequest } from "./HTTPRequest";
import { isAIProviderTrafficCaptureEnabled } from "../ai-governance/isAIProviderTrafficCaptureEnabled";
import { getMajorNodeVersion } from "../helpers/getNodeVersion";
import { setTimeout } from "timers/promises";

function getExpectedProvider(): string {
  return isAIProviderTrafficCaptureEnabled()
    ? new URL(process.env.OPENAI_BASE_URL || "https://api.openai.com").origin
    : "openai";
}

function getItWorksTestSkipReason(): string | undefined {
  if (!process.env.OPENAI_API_KEY) {
    return "OpenAI API key not set";
  }

  if (getMajorNodeVersion() < 22) {
    return "Node version < 22";
  }

  return undefined;
}

function getAzureTestSkipReason(): string | undefined {
  if (getMajorNodeVersion() < 22) {
    return "Node version < 22";
  }

  if (isAIProviderTrafficCaptureEnabled()) {
    return "Providers are identified by origin when capturing network traffic";
  }

  return undefined;
}

export function createOpenAITests(openAiPkgName: string) {
  t.test(
    "It works",
    {
      skip: getItWorksTestSkipReason(),
    },
    async (t) => {
      const agent = startTestAgent({
        // The Undici and HTTPRequest sinks are needed when AIKIDO_FEATURE_AI_NETWORK_CAPTURE is enabled
        // (openai v4 uses node-fetch, which goes through node:http)
        wrappers: [new OpenAISink(), new Undici(), new HTTPRequest()],
        rewrite: isAIProviderTrafficCaptureEnabled()
          ? {}
          : { openai: openAiPkgName },
      });

      const { OpenAI } = require(openAiPkgName) as typeof import("openai-v7");

      const client = new OpenAI();

      const model = "gpt-5.4-nano";

      const response = await client.responses.create({
        model: model,
        instructions: "Only return one word.",
        input: "What is the capital of Belgium?",
      });

      t.same(response.output_text, "Brussels");

      t.match(agent.getAIStatistics().getStats(), [
        {
          provider: getExpectedProvider(),
          calls: 1,
          tokens: {
            input: 22,
            output: 6,
            total: 28,
          },
        },
      ]);

      t.match(agent.getAIStatistics().getStats()[0].model, model); // Model name starts with the used model but may include additional information

      await setTimeout(100);

      const completion = await client.chat.completions.create({
        model: model,
        messages: [
          { role: "developer", content: "Only return one word." },
          { role: "user", content: "What is the capital of Norway?" },
        ],
      });

      t.same(completion.choices[0].message.content, "Oslo");

      t.match(agent.getAIStatistics().getStats(), [
        {
          provider: getExpectedProvider(),
          calls: 2,
          tokens: {
            input: 44,
          },
        },
      ]);

      // Test streaming responses work (we don't count the tokens atm)
      const stream = await client.responses.create({
        model: "gpt-5.4-mini",
        input: 'Say "Sheep sleep deep" ten times fast!',
        stream: true,
      });

      let eventCount = 0;
      for await (const event of stream) {
        eventCount++;
      }

      t.ok(eventCount > 0, "Should receive at least one event from the stream");

      if (isAIProviderTrafficCaptureEnabled()) {
        agent.getAIStatistics().reset();

        const parameters = {
          type: "object",
          properties: { city: { type: "string" } },
          required: ["city"],
        };

        const toolResponse = await client.responses.create({
          model: model,
          input: "What is the weather in Paris?",
          tools: [
            {
              type: "function",
              name: "get_weather",
              description: "Get the current weather for a city",
              parameters,
              strict: false,
            },
          ],
          tool_choice: { type: "function", name: "get_weather" },
        });

        t.ok(toolResponse.output.some((item) => item.type === "function_call"));

        await setTimeout(100);

        const toolCompletion = await client.chat.completions.create({
          model: model,
          messages: [{ role: "user", content: "What is the time in Paris?" }],
          tools: [
            {
              type: "function",
              function: {
                name: "get_time",
                description: "Get the current time for a city",
                parameters,
              },
            },
          ],
          tool_choice: { type: "function", function: { name: "get_time" } },
        });

        t.same(toolCompletion.choices[0].finish_reason, "tool_calls");

        t.same(agent.getAIStatistics().getToolStats(), [
          {
            provider: getExpectedProvider(),
            model: toolResponse.model,
            name: "get_weather",
            calls: 1,
          },
          {
            provider: getExpectedProvider(),
            model: toolCompletion.model,
            name: "get_time",
            calls: 1,
          },
        ]);
      }
    }
  );

  t.test(
    "It reports Azure OpenAI calls under the azure provider, not openai",
    {
      skip: getAzureTestSkipReason(),
    },
    async (t) => {
      const agent = startTestAgent({
        wrappers: [new OpenAISink()],
        rewrite: isAIProviderTrafficCaptureEnabled()
          ? {}
          : { openai: openAiPkgName },
      });

      const { OpenAI, AzureOpenAI } = require(
        openAiPkgName
      ) as typeof import("openai-v5");

      const chatCompletion = {
        id: "chatcmpl-test",
        object: "chat.completion",
        created: 0,
        model: "gpt-5-mini",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: "Hi" },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 5, completion_tokens: 1, total_tokens: 6 },
      };

      const server = createServer((_req, res) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(chatCompletion));
      });

      await new Promise<void>((resolve) => server.listen(0, resolve));
      t.teardown(() => server.close());

      const baseURL = `http://localhost:${
        (server.address() as AddressInfo).port
      }/v1`;

      const openaiClient = new OpenAI({ apiKey: "test", baseURL });
      await openaiClient.chat.completions.create({
        model: "gpt-5-mini",
        messages: [{ role: "user", content: "Hi" }],
      });

      const azureClient = new AzureOpenAI({
        apiKey: "test",
        apiVersion: "2024-02-01",
        baseURL,
      });
      await azureClient.chat.completions.create({
        model: "gpt-5-mini",
        messages: [{ role: "user", content: "Hi" }],
      });

      await setTimeout(100);

      t.match(agent.getAIStatistics().getStats(), [
        { provider: "openai", model: "gpt-5-mini", calls: 1 },
        { provider: "azure", model: "gpt-5-mini", calls: 1 },
      ]);
    }
  );
}
