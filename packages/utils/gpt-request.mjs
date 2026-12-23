import OpenAI from "openai";

// Request body fields that switch thinking (reasoning) mode on OpenAI-compatible APIs.
// Only providers known to accept them are covered; others keep their model default.
const THINKING_PARAMS = [
  [/(^|\.)deepseek\.com$/i, (on) => ({ thinking: { type: on ? "enabled" : "disabled" } })],
  [/(^|\.)volces\.com$/i, (on) => ({ thinking: { type: on ? "enabled" : "disabled" } })],
  // DashScope only allows thinking in streamed calls, so here it can only be switched off
  [/(^|\.)aliyuncs\.com$/i, (on) => (on ? {} : { enable_thinking: false })],
];

/** OpenAI 推理模型：o1/o3/o4、GPT-5（也匹配 openai/o3-mini 这类代理写法）。 */
const OPENAI_REASONING_MODEL_RE =
  /(?:^|[/:_-])(?:o[1-9](?:$|[-:._])|gpt-5(?:$|[-._]))/i;
/** 其他服务商的推理模型：它们用 max_tokens 限制最终回答，思考过程另算。 */
const OTHER_REASONING_MODEL_RE = /(?:deepseek-r1|deepseek-reasoner|\bqwq\b)/i;

/** 思考 token 也计入 OpenAI 的 max_completion_tokens，100 往往只够“想”。 */
const OPENAI_REASONING_MIN_COMPLETION_TOKENS = 4096;
/** DeepSeek-R1/QwQ 的 max_tokens 只约束最终回答；100 容易在 JSON 闭合前截断。 */
const OTHER_REASONING_MIN_TOKENS = 512;

export function isOpenAiReasoningModel(model) {
  return OPENAI_REASONING_MODEL_RE.test(String(model ?? ""));
}

export function isOtherReasoningModel(model) {
  return OTHER_REASONING_MODEL_RE.test(String(model ?? ""));
}

export function thinkingParams(baseURL, thinking) {
  if (typeof thinking !== "boolean") return {};
  let host;
  try {
    host = new URL(baseURL).hostname;
  } catch {
    return {};
  }
  const match = THINKING_PARAMS.find(([re]) => re.test(host));
  return match ? match[1](thinking) : {};
}

function createClient({
  baseURL,
  apiKey,
  // llm.json 的历史字段名；早于本适配层，不能要求所有调用方自己改名。
  providerCompleteApiUrl,
  providerApiSecret,
  timeout = 120000,
  maxRetries = 3,
}) {
  return new OpenAI({
    baseURL: baseURL ?? providerCompleteApiUrl,
    apiKey: apiKey ?? providerApiSecret,
    timeout,
    maxRetries,
  });
}

/**
 * 普通模型保持原有采样参数与 provider thinking 适配；推理模型自动换用服务商接受的参数——
 * OpenAI o 系列/GPT-5 拒绝 temperature/frequency_penalty，要求 max_completion_tokens；
 * DeepSeek-R1/QwQ 仍用 max_tokens（至少 512）。`reasoningEffort` 配置后按 OpenAI 推理模型处理。
 */
export function buildChatParams(
  { model, thinking, reasoningEffort: configReasoningEffort, _extra },
  messages,
  { maxTokens = 100, temperature = 0.1, reasoningEffort } = {},
  thinkingExtra = {}
) {
  const effort = String(reasoningEffort ?? configReasoningEffort ?? "").trim();
  const openAiReasoning = isOpenAiReasoningModel(model);
  const reasoning =
    Boolean(effort) || openAiReasoning || isOtherReasoningModel(model);
  const hasThinkingExtra = Boolean(thinkingExtra && Object.keys(thinkingExtra).length);

  const params = { messages, model };
  if (reasoning) {
    // 显式配置思考强度时按 OpenAI 推理模型处理，便于自定义/代理服务商复用
    const useCompletionTokens = openAiReasoning || Boolean(effort);
    if (useCompletionTokens) {
      params.max_completion_tokens = Math.max(
        maxTokens,
        OPENAI_REASONING_MIN_COMPLETION_TOKENS
      );
    } else if (!(thinking === true && hasThinkingExtra)) {
      params.max_tokens = Math.max(maxTokens, OTHER_REASONING_MIN_TOKENS);
    }
    if (effort) params.reasoning_effort = effort;
    if (!useCompletionTokens && hasThinkingExtra) {
      Object.assign(params, thinkingExtra);
    }
  } else {
    params.frequency_penalty = 0;
    // reasoning tokens count towards max_tokens, so only lift the cap when thinking was switched on
    if (!(thinking === true && hasThinkingExtra)) {
      params.max_tokens = maxTokens;
    }
    params.temperature = temperature;
    if (hasThinkingExtra) {
      Object.assign(params, thinkingExtra);
    }
  }
  if (_extra && typeof _extra === "object" && !Array.isArray(_extra)) {
    Object.assign(params, _extra);
  }
  return params;
}

// model ids offered by an OpenAI-compatible provider (GET {baseURL}/models)
export async function listModels({
  baseURL,
  apiKey,
  providerCompleteApiUrl,
  providerApiSecret,
  timeout = 15000,
}) {
  const openai = new OpenAI({
    baseURL: baseURL ?? providerCompleteApiUrl,
    apiKey: apiKey ?? providerApiSecret,
    timeout,
    maxRetries: 0,
  });
  const ids = [];
  for await (const model of openai.models.list()) {
    if (model?.id) ids.push(String(model.id));
  }
  return [...new Set(ids)].sort();
}

export async function completes(config, messages, options = {}) {
  const effectiveBaseURL = config.baseURL ?? config.providerCompleteApiUrl;
  const openai = createClient(config);
  const extra = thinkingParams(effectiveBaseURL, config.thinking);
  const requestOptions = options.signal ? { signal: options.signal } : undefined;
  const create = (thinkingExtra) => {
    const params = buildChatParams(config, messages, options, thinkingExtra);
    return requestOptions
      ? openai.chat.completions.create(params, requestOptions)
      : openai.chat.completions.create(params);
  };

  let completion;
  try {
    completion = await create(extra);
  } catch (err) {
    // a model that doesn't know the thinking field may reject it; retry once without it
    if (err?.status !== 400 || !Object.keys(extra).length) throw err;
    console.log("request with thinking params rejected, retrying without them", err?.message);
    completion = await create({});
  }

  console.log(completion.choices[0].message.content);
  return completion;
}

/**
 * 流式版本：逐块回调 reasoning/content，最终返回拼接结果与 finish_reason。
 * 参数适配与 `completes` 共用 buildChatParams，避免两套预算逻辑漂移。
 */
export async function completesStream(
  config,
  messages,
  options = {},
  onDelta = () => {}
) {
  const effectiveBaseURL = config.baseURL ?? config.providerCompleteApiUrl;
  const openai = createClient(config);
  const extra = thinkingParams(effectiveBaseURL, config.thinking);
  const requestOptions = options.signal ? { signal: options.signal } : undefined;
  const createStream = (thinkingExtra) => {
    const params = {
      ...buildChatParams(config, messages, options, thinkingExtra),
      stream: true,
    };
    return requestOptions
      ? openai.chat.completions.create(params, requestOptions)
      : openai.chat.completions.create(params);
  };

  let stream;
  try {
    stream = await createStream(extra);
  } catch (err) {
    if (err?.status !== 400 || !Object.keys(extra).length) throw err;
    console.log("stream request with thinking params rejected, retrying without them", err?.message);
    stream = await createStream({});
  }

  let content = "";
  let reasoning = "";
  let finishReason = null;
  for await (const chunk of stream) {
    const choice = chunk?.choices?.[0];
    if (!choice) continue;
    if (choice.finish_reason) finishReason = choice.finish_reason;
    const delta = choice.delta;
    if (!delta) continue;

    const reasoningDelta =
      typeof delta.reasoning_content === "string"
        ? delta.reasoning_content
        : typeof delta.reasoning === "string"
          ? delta.reasoning
          : "";
    if (reasoningDelta) {
      reasoning += reasoningDelta;
      onDelta({ type: "reasoning", delta: reasoningDelta });
    }
    if (typeof delta.content === "string" && delta.content) {
      content += delta.content;
      onDelta({ type: "content", delta: delta.content });
    }
  }
  return { content, reasoning, finishReason };
}

/**
 * 取出服务商返回的推理过程。DeepSeek/Qwen 用 reasoning_content，
 * OpenRouter 常见 reasoning，部分网关用 reasoning_details。
 * 只作为展示内容，不参与业务判定。
 */
export function extractReasoningContent(completion) {
  const message = completion?.choices?.[0]?.message;
  if (!message || typeof message !== "object") return "";

  for (const candidate of [message.reasoning_content, message.reasoning]) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim();
    }
  }
  if (Array.isArray(message.reasoning_details)) {
    const text = message.reasoning_details
      .map((item) => (typeof item?.text === "string" ? item.text : ""))
      .filter(Boolean)
      .join("\n")
      .trim();
    if (text) return text;
  }
  return "";
}
