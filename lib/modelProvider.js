"use strict";

function extractResponsesText(payload) {
  if (payload.output_text) {
    return payload.output_text;
  }

  for (const item of payload.output || []) {
    for (const content of item.content || []) {
      if (content.text) {
        return content.text;
      }
    }
  }

  return "";
}

function extractChatCompletionText(payload) {
  return payload.choices?.[0]?.message?.content || "";
}

function compactText(text) {
  return String(text || "").replace(/\s+/g, " ").trim().slice(0, 160);
}

async function readProviderPayload(response, provider) {
  const contentType = response.headers?.get?.("content-type") || "";

  if (contentType && !contentType.includes("application/json")) {
    const text = response.text ? await response.text() : "";
    if (!response.ok) {
      const snippet = compactText(text);
      throw new Error(
        `${provider} request failed: ${response.status}${snippet ? ` (${snippet})` : ""}`
      );
    }

    throw new Error(`${provider} returned non-JSON response`);
  }

  try {
    return await response.json();
  } catch (error) {
    if (!response.ok) {
      throw new Error(`${provider} request failed: ${response.status}`);
    }

    throw new Error(`${provider} returned non-JSON response`);
  }
}

function parseJsonText(text, provider) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${provider} returned non-JSON planner output`);
  }
}

function createOpenAIModelProvider(options = {}) {
  const apiKey = options.apiKey || process.env.OPENAI_API_KEY;
  const model = options.model || process.env.OPENAI_MODEL || "gpt-5.4-mini";

  return {
    provider: "openai",
    model,
    async generateJson({ messages, schema }) {
      if (!apiKey) {
        throw new Error("OPENAI_API_KEY is required for OpenAI model provider");
      }

      const response = await fetch("https://api.openai.com/v1/responses", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model,
          input: messages,
          text: {
            format: {
              type: "json_schema",
              name: "chatbi_agent_plan",
              schema,
              strict: true
            }
          }
        })
      });

      const payload = await readProviderPayload(response, "OpenAI");
      if (!response.ok) {
        throw new Error(payload.error?.message || `OpenAI request failed: ${response.status}`);
      }

      return parseJsonText(extractResponsesText(payload), "OpenAI");
    }
  };
}

function createDeepSeekModelProvider(options = {}) {
  const env = options.env || process.env;
  const apiKey = options.apiKey || env.DEEPSEEK_API_KEY;
  const model = options.model || env.DEEPSEEK_MODEL || "deepseek-v4-flash";
  const baseUrl = options.baseUrl || env.DEEPSEEK_BASE_URL || "https://api.deepseek.com";

  return {
    provider: "deepseek",
    model,
    async generateJson({ messages }) {
      if (!apiKey) {
        throw new Error("DEEPSEEK_API_KEY is required for DeepSeek model provider");
      }

      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model,
          messages,
          response_format: {
            type: "json_object"
          },
          temperature: 0
        })
      });

      const payload = await readProviderPayload(response, "DeepSeek");
      if (!response.ok) {
        throw new Error(payload.error?.message || `DeepSeek request failed: ${response.status}`);
      }

      return parseJsonText(extractChatCompletionText(payload), "DeepSeek");
    }
  };
}

function createBestAvailableModelProvider(options = {}) {
  const env = options.env || process.env;

  if (env.DEEPSEEK_API_KEY) {
    return createDeepSeekModelProvider({ env });
  }

  return createOpenAIModelProvider({
    apiKey: env.OPENAI_API_KEY,
    model: env.OPENAI_MODEL
  });
}

function createFakeModelProvider(plan) {
  const calls = [];

  return {
    provider: "fake",
    model: "fake-planner",
    calls,
    async generateJson(request) {
      calls.push(request);
      return JSON.parse(JSON.stringify(plan));
    }
  };
}

module.exports = {
  createBestAvailableModelProvider,
  createDeepSeekModelProvider,
  createFakeModelProvider,
  createOpenAIModelProvider
};
