import { MAX_TOOL_NAME_LENGTH } from "../agent/AIStatistics";
import { createSafeObject } from "../helpers/createSafeObject";
import { isPlainObject } from "../helpers/isPlainObject";
import { safeDecodeURIComponent } from "../helpers/safeDecodeURIComponent";

export type AICall = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  toolCalls: string[];
};

const MAX_TOOL_CALLS = 100;

export function isAIRequestPath(pathname: string): boolean {
  return (
    pathname.endsWith("/chat/completions") ||
    pathname.endsWith("/responses") ||
    pathname.endsWith("/v1/messages") ||
    pathname.endsWith(":generateContent") ||
    pathname.endsWith("/interactions") ||
    pathname.endsWith(":rawPredict") ||
    pathname.endsWith("/converse") ||
    pathname.endsWith("/invoke")
  );
}

export function parseAIResponse(url: URL, body: unknown): AICall | undefined {
  if (!isPlainObject(body)) {
    return undefined;
  }

  const { pathname } = url;
  if (pathname.endsWith("/chat/completions")) {
    return parseOpenAIChatCompletion(body);
  }
  if (pathname.endsWith("/responses")) {
    return parseOpenAIResponse(body);
  }
  if (
    pathname.endsWith("/v1/messages") ||
    /\/publishers\/anthropic\/models\/[^/]+:rawPredict$/.test(pathname)
  ) {
    return parseAnthropic(body, nonEmptyString(body, "model"));
  }

  const gemini = /\/models\/([^/:]+):generateContent$/.exec(pathname);
  if (gemini) {
    return parseGemini(body, gemini[1]);
  }

  if (pathname.endsWith("/interactions")) {
    return parseGeminiInteraction(body);
  }

  const bedrock = /\/model\/([^/]+)\/(converse|invoke)$/.exec(pathname);
  if (bedrock) {
    const model = safeDecodeURIComponent(bedrock[1]);
    const modelName =
      model && !model.startsWith("arn:")
        ? model
        : (nonEmptyString(body, "model") ?? model);
    if (bedrock[2] === "converse") {
      return parseBedrockConverse(body, modelName);
    }
    return parseAnthropic(body, modelName);
  }
  return undefined;
}

function parseOpenAIChatCompletion(
  body: Record<string, unknown>
): AICall | undefined {
  const model = nonEmptyString(body, "model");
  if (!model) {
    return undefined;
  }
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  if (Object.hasOwn(body, "usage") && isPlainObject(body.usage)) {
    inputTokens = tokens(body.usage, "prompt_tokens");
    outputTokens = tokens(body.usage, "completion_tokens");
    if (
      Object.hasOwn(body.usage, "prompt_tokens_details") &&
      isPlainObject(body.usage.prompt_tokens_details)
    ) {
      const details = body.usage.prompt_tokens_details;
      cacheReadTokens = tokens(details, "cached_tokens");
      cacheWriteTokens = tokens(details, "cache_write_tokens");
    }
  }
  return createSafeObject({
    model,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    toolCalls: openAIChatToolCalls(body),
  });
}

function parseOpenAIResponse(
  body: Record<string, unknown>
): AICall | undefined {
  const model = nonEmptyString(body, "model");
  if (!model) {
    return undefined;
  }
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  if (Object.hasOwn(body, "usage") && isPlainObject(body.usage)) {
    inputTokens = tokens(body.usage, "input_tokens");
    outputTokens = tokens(body.usage, "output_tokens");
    if (
      Object.hasOwn(body.usage, "input_tokens_details") &&
      isPlainObject(body.usage.input_tokens_details)
    ) {
      const details = body.usage.input_tokens_details;
      cacheReadTokens = tokens(details, "cached_tokens");
      cacheWriteTokens = tokens(details, "cache_write_tokens");
    }
  }
  return createSafeObject({
    model,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    toolCalls: openAIResponseToolCalls(body),
  });
}

function parseAnthropic(
  body: Record<string, unknown>,
  model: string | undefined
): AICall | undefined {
  if (!model) {
    return undefined;
  }
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  if (Object.hasOwn(body, "usage") && isPlainObject(body.usage)) {
    outputTokens = tokens(body.usage, "output_tokens");
    cacheReadTokens = tokens(body.usage, "cache_read_input_tokens");
    cacheWriteTokens = tokens(body.usage, "cache_creation_input_tokens");
    // Anthropic's input_tokens excludes cache reads and writes.
    inputTokens =
      tokens(body.usage, "input_tokens") + cacheReadTokens + cacheWriteTokens;
  }
  return createSafeObject({
    model,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    toolCalls: anthropicToolCalls(body),
  });
}

function parseBedrockConverse(
  body: Record<string, unknown>,
  model: string | undefined
): AICall | undefined {
  if (!model) {
    return undefined;
  }
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  if (Object.hasOwn(body, "usage") && isPlainObject(body.usage)) {
    outputTokens = tokens(body.usage, "outputTokens");
    cacheReadTokens = tokens(body.usage, "cacheReadInputTokens");
    cacheWriteTokens = tokens(body.usage, "cacheWriteInputTokens");
    // Bedrock's inputTokens excludes cache reads and writes.
    inputTokens =
      tokens(body.usage, "inputTokens") + cacheReadTokens + cacheWriteTokens;
  }
  return createSafeObject({
    model,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    toolCalls: bedrockConverseToolCalls(body),
  });
}

function parseGemini(
  body: Record<string, unknown>,
  modelFromPath: string
): AICall {
  const model = nonEmptyString(body, "modelVersion") ?? modelFromPath;
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  if (
    Object.hasOwn(body, "usageMetadata") &&
    isPlainObject(body.usageMetadata)
  ) {
    inputTokens += tokens(body.usageMetadata, "promptTokenCount");
    inputTokens += tokens(body.usageMetadata, "toolUsePromptTokenCount");
    outputTokens += tokens(body.usageMetadata, "candidatesTokenCount");
    outputTokens += tokens(body.usageMetadata, "thoughtsTokenCount");
    cacheReadTokens = tokens(body.usageMetadata, "cachedContentTokenCount");
  }
  return createSafeObject({
    model,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens: 0,
    toolCalls: geminiToolCalls(body),
  });
}

// Gemini Interactions API (POST /v1beta/interactions)
function parseGeminiInteraction(
  body: Record<string, unknown>
): AICall | undefined {
  if (!Object.hasOwn(body, "usage") || !isPlainObject(body.usage)) {
    return undefined;
  }
  // An interaction run by an agent names the agent instead of a model.
  const model = nonEmptyString(body, "model") ?? nonEmptyString(body, "agent");
  if (!model) {
    return undefined;
  }
  return createSafeObject({
    model,
    inputTokens:
      tokens(body.usage, "total_input_tokens") +
      tokens(body.usage, "total_tool_use_tokens"),
    outputTokens:
      tokens(body.usage, "total_output_tokens") +
      tokens(body.usage, "total_thought_tokens"),
    cacheReadTokens: tokens(body.usage, "total_cached_tokens"),
    cacheWriteTokens: 0,
    toolCalls: geminiInteractionToolCalls(body),
  });
}

// https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create
function openAIChatToolCalls(body: Record<string, unknown>): string[] {
  const names: string[] = [];
  for (const choice of ownItems(body, "choices")) {
    const message = ownObject(choice, "message");
    if (!message) {
      continue;
    }
    for (const call of ownItems(message, "tool_calls")) {
      addToolName(
        names,
        toolName(ownObject(call, "function")) ??
          toolName(ownObject(call, "custom"))
      );
    }
    // Deprecated single function call
    addToolName(names, toolName(ownObject(message, "function_call")));
  }
  return names;
}

// https://developers.openai.com/api/reference/resources/responses/methods/create
function openAIResponseToolCalls(body: Record<string, unknown>): string[] {
  const names: string[] = [];
  for (const item of ownItems(body, "output")) {
    const type = isPlainObject(item) ? nonEmptyString(item, "type") : undefined;
    if (type === "function_call" || type === "custom_tool_call") {
      addToolName(names, toolName(item));
    }
  }
  return names;
}

// https://platform.claude.com/docs/en/api/messages
// Also used for Anthropic models on Vertex AI and Bedrock invoke
function anthropicToolCalls(body: Record<string, unknown>): string[] {
  const names: string[] = [];
  for (const block of ownItems(body, "content")) {
    const type = isPlainObject(block)
      ? nonEmptyString(block, "type")
      : undefined;
    if (type === "tool_use") {
      addToolName(names, toolName(block));
    }
  }
  return names;
}

// https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html
function bedrockConverseToolCalls(body: Record<string, unknown>): string[] {
  const names: string[] = [];
  const message = ownObject(ownObject(body, "output"), "message");
  for (const block of ownItems(message, "content")) {
    addToolName(names, toolName(ownObject(block, "toolUse")));
  }
  return names;
}

// https://ai.google.dev/api/generate-content
function geminiToolCalls(body: Record<string, unknown>): string[] {
  const names: string[] = [];
  for (const candidate of ownItems(body, "candidates")) {
    const content = ownObject(candidate, "content");
    for (const part of ownItems(content, "parts")) {
      addToolName(names, toolName(ownObject(part, "functionCall")));
    }
  }
  return names;
}

// https://ai.google.dev/gemini-api/docs/function-calling
function geminiInteractionToolCalls(body: Record<string, unknown>): string[] {
  const names: string[] = [];
  // Current API revisions return `steps`, older ones return `outputs`
  const steps = ownItems(body, "steps");
  const items = steps.length > 0 ? steps : ownItems(body, "outputs");
  for (const item of items) {
    const type = isPlainObject(item) ? nonEmptyString(item, "type") : undefined;
    if (type === "function_call") {
      addToolName(names, toolName(item));
    }
  }
  return names;
}

function ownObject(
  obj: unknown,
  key: string
): Record<string, unknown> | undefined {
  if (!isPlainObject(obj) || !Object.hasOwn(obj, key)) {
    return undefined;
  }
  const value = obj[key];
  return isPlainObject(value) ? value : undefined;
}

function ownItems(obj: unknown, key: string): unknown[] {
  if (!isPlainObject(obj) || !Object.hasOwn(obj, key)) {
    return [];
  }
  const value = obj[key];
  return Array.isArray(value) ? value : [];
}

function toolName(obj: unknown): string | undefined {
  if (!isPlainObject(obj)) {
    return undefined;
  }
  const name = nonEmptyString(obj, "name");
  return name && name.length <= MAX_TOOL_NAME_LENGTH ? name : undefined;
}

function addToolName(names: string[], name: string | undefined) {
  if (name && names.length < MAX_TOOL_CALLS) {
    names.push(name);
  }
}

function nonEmptyString(
  obj: Record<string, unknown>,
  key: string
): string | undefined {
  const value = Object.hasOwn(obj, key) ? obj[key] : undefined;
  return typeof value === "string" && value ? value : undefined;
}

function tokens(obj: object, key: string): number {
  if (!Object.hasOwn(obj, key)) {
    return 0;
  }
  const value = (obj as Record<string, unknown>)[key];
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    return value;
  }
  return 0;
}
