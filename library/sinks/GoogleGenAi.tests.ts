import * as t from "tap";
import { startTestAgent } from "../helpers/startTestAgent";
import { GoogleGenAi as GoogleGenAiWrapper } from "./GoogleGenAi";
import { Undici } from "./Undici";
import { isAIProviderTrafficCaptureEnabled } from "../ai-governance/isAIProviderTrafficCaptureEnabled";
import { runWithContext, type Context } from "../agent/Context";
import { getMajorNodeVersion } from "../helpers/getNodeVersion";
import { getInstance } from "../agent/AgentSingleton";
import { setTimeout } from "timers/promises";

function getExpectedProvider(): string {
  return isAIProviderTrafficCaptureEnabled()
    ? new URL(
        process.env.GOOGLE_GEMINI_BASE_URL ||
          "https://generativelanguage.googleapis.com"
      ).origin
    : "google";
}

export function createGoogleGenAiTests(versionPkgName: string) {
  t.test(
    "it works",
    {
      skip:
        !process.env.GOOGLE_GENERATIVE_AI_API_KEY || getMajorNodeVersion() < 22
          ? "Google API key not set or Node version < 22"
          : undefined,
    },
    async (t) => {
      startTestAgent({
        // The Undici sink is needed when AIKIDO_FEATURE_AI_NETWORK_CAPTURE is enabled
        wrappers: [new GoogleGenAiWrapper(), new Undici()],
        rewrite: isAIProviderTrafficCaptureEnabled()
          ? {}
          : { "@google/genai": versionPkgName },
      });

      const getTestContext = (): Context => {
        return {
          remoteAddress: "::1",
          method: "POST",
          url: "http://localhost:4000",
          query: {},
          body: undefined,
          headers: {},
          cookies: {},
          routeParams: {},
          source: "express",
          route: "/posts/:id",
        };
      };

      const { GoogleGenAI, FunctionCallingConfigMode, Type } = require(
        versionPkgName
      ) as typeof import("@google/genai-v2");

      const ai = new GoogleGenAI({
        apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY,
      });
      await runWithContext(getTestContext(), async () => {
        const agent = getInstance();
        if (!agent) {
          throw new Error("Agent instance not found");
        }

        const response = await ai.models.generateContent({
          model: "gemini-2.5-flash-lite",
          contents: `What is the third largest city in Belgium? Only reply with the name.`,
        });

        t.same(response.text, "Ghent");

        t.match(agent.getAIStatistics().getStats(), [
          {
            provider: getExpectedProvider(),
            model: "gemini-2.5-flash-lite",
            calls: 1,
            tokens: {
              input: 16,
            },
          },
        ]);

        t.ok(
          agent.getAIStatistics().getStats()[0].tokens.output > 0,
          "Output tokens should be greater than 0"
        );
        t.equal(
          agent.getAIStatistics().getStats()[0].tokens.total,
          agent.getAIStatistics().getStats()[0].tokens.input +
            agent.getAIStatistics().getStats()[0].tokens.output,
          "Total tokens should match input + output"
        );

        await setTimeout(400);

        const chat = ai.chats.create({
          model: "gemini-2.5-flash",
          config: {
            maxOutputTokens: 10,
          },
        });

        await chat.sendMessage({
          message: "What is the capital of France?",
        });

        t.match(agent.getAIStatistics().getStats(), [
          {
            provider: getExpectedProvider(),
            model: "gemini-2.5-flash-lite",
            calls: 1,
            tokens: {
              input: 16,
            },
          },
          {
            provider: getExpectedProvider(),
            model: "gemini-2.5-flash",
            calls: 1,
            tokens: {
              input: 8,
            },
          },
        ]);

        t.ok(
          agent.getAIStatistics().getStats()[1].tokens.output > 0,
          "Output tokens should be greater than 0"
        );
        t.equal(
          agent.getAIStatistics().getStats()[1].tokens.total,
          agent.getAIStatistics().getStats()[1].tokens.input +
            agent.getAIStatistics().getStats()[1].tokens.output,
          "Total tokens should match input + output"
        );

        await ai.interactions.create({
          model: "gemini-2.5-flash",
          input: "Hello, how are you?",
        });

        t.match(agent.getAIStatistics().getStats(), [
          {
            provider: getExpectedProvider(),
            model: "gemini-2.5-flash-lite",
            calls: 1,
            tokens: {
              input: 16,
            },
          },
          {
            provider: getExpectedProvider(),
            model: "gemini-2.5-flash",
            calls: 2,
            tokens: {
              input: 15,
            },
          },
        ]);

        t.ok(
          agent.getAIStatistics().getStats()[1].tokens.output > 0,
          "Output tokens should be greater than 0"
        );
        t.equal(
          agent.getAIStatistics().getStats()[1].tokens.total,
          agent.getAIStatistics().getStats()[1].tokens.input +
            agent.getAIStatistics().getStats()[1].tokens.output,
          "Total tokens should match input + output"
        );

        if (isAIProviderTrafficCaptureEnabled()) {
          const toolResponse = await ai.models.generateContent({
            model: "gemini-2.5-flash-lite",
            contents: "What is the weather in Paris?",
            config: {
              tools: [
                {
                  functionDeclarations: [
                    {
                      name: "get_weather",
                      description: "Get the current weather for a city",
                      parameters: {
                        type: Type.OBJECT,
                        properties: { city: { type: Type.STRING } },
                        required: ["city"],
                      },
                    },
                  ],
                },
              ],
              toolConfig: {
                functionCallingConfig: {
                  mode: FunctionCallingConfigMode.ANY,
                  allowedFunctionNames: ["get_weather"],
                },
              },
            },
          });

          t.same(toolResponse.functionCalls?.[0]?.name, "get_weather");
          t.same(agent.getAIStatistics().getToolStats(), [
            {
              provider: getExpectedProvider(),
              model: "gemini-2.5-flash-lite",
              name: "get_weather",
              calls: 1,
            },
          ]);

          const toolInteraction = await ai.interactions.create({
            model: "gemini-2.5-flash",
            input: "What is the weather in Paris?",
            tools: [
              {
                type: "function",
                name: "get_weather",
                description: "Get the current weather for a city",
                parameters: {
                  type: "object",
                  properties: { city: { type: "string" } },
                  required: ["city"],
                },
              },
            ],
            generation_config: { tool_choice: "any" },
          });

          t.ok(
            toolInteraction.steps.some((step) => step.type === "function_call")
          );
          t.same(agent.getAIStatistics().getToolStats(), [
            {
              provider: getExpectedProvider(),
              model: "gemini-2.5-flash-lite",
              name: "get_weather",
              calls: 1,
            },
            {
              provider: getExpectedProvider(),
              model: "gemini-2.5-flash",
              name: "get_weather",
              calls: 1,
            },
          ]);
        }
      });
    }
  );
}
