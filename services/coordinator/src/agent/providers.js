// LLM providers behind one small interface: turn({ system, messages, tools }) →
// { content, stopReason, usage, model }. The library never depends on any of them.
//
// Implemented: 'anthropic' (Claude). 'scripted' is a test double used only by the
// evaluation suite to drive the harness without network access; it is never used
// for the live demo and is labelled as such everywhere it appears.

export function providerFromEnv(env = process.env) {
  const choice = (env.LLM_PROVIDER ?? 'auto').toLowerCase();
  const hasClaude = !!(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE);
  if (choice === 'none' || choice === 'deterministic') return null;
  if (choice === 'openai' || (choice === 'auto' && !hasClaude && env.OPENAI_API_KEY)) {
    if (!env.OPENAI_API_KEY) throw new Error('LLM_PROVIDER=openai needs OPENAI_API_KEY in .env');
    return createOpenAIProvider({ apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL ?? 'gpt-4.1', timeoutMs: Number(env.LLM_TIMEOUT_MS ?? 60_000) });
  }
  if (choice === 'anthropic' || choice === 'claude' || (choice === 'auto' && hasClaude)) {
    return createAnthropicProvider({ model: env.LLM_MODEL ?? 'claude-opus-5-5', effort: env.LLM_EFFORT ?? 'medium', timeoutMs: Number(env.LLM_TIMEOUT_MS ?? 90_000) });
  }
  if (choice !== 'auto') throw new Error(`LLM_PROVIDER "${choice}" is not supported. Use openai, anthropic or none.`);
  return null;
}

/**
 * OpenAI Chat Completions with function calling (raw HTTPS, no SDK dependency).
 * The runner keeps history as content blocks; this adapter translates both ways.
 */
export function createOpenAIProvider({ apiKey, model = 'gpt-4.1', timeoutMs = 60_000, baseUrl = 'https://api.openai.com/v1' }) {
  const toOpenAI = (system, messages) => {
    const out = [{ role: 'system', content: system }];
    for (const m of messages) {
      if (typeof m.content === 'string') out.push({ role: m.role, content: m.content });
      else if (m.role === 'assistant') {
        const text = m.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
        const calls = m.content.filter((b) => b.type === 'tool_use').map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }));
        out.push({ role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
      } else {
        for (const b of m.content) {
          if (b.type === 'tool_result') out.push({ role: 'tool', tool_call_id: b.tool_use_id, content: typeof b.content === 'string' ? b.content : JSON.stringify(b.content) });
          else if (b.type === 'text') out.push({ role: 'user', content: b.text });
        }
      }
    }
    return out;
  };
  return {
    name: 'openai',
    label: `OpenAI (${model})`,
    model,
    async turn({ system, messages, tools }) {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
          model,
          messages: toOpenAI(system, messages),
          tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } })),
          tool_choice: 'auto',
          parallel_tool_calls: false,
          max_completion_tokens: 2000,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`OpenAI ${res.status}: ${data?.error?.message?.slice(0, 160) ?? 'request failed'}`);
      const choice = data.choices?.[0];
      const msg = choice?.message ?? {};
      const content = [];
      if (msg.content) content.push({ type: 'text', text: msg.content });
      for (const c of msg.tool_calls ?? []) {
        let input;
        try {
          input = JSON.parse(c.function.arguments || '{}');
        } catch {
          input = { __malformed_arguments: String(c.function.arguments).slice(0, 200) };
        }
        content.push({ type: 'tool_use', id: c.id, name: c.function.name, input });
      }
      const stopReason = { tool_calls: 'tool_use', stop: 'end_turn', length: 'max_tokens', content_filter: 'refusal' }[choice?.finish_reason] ?? (content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn');
      return { content, stopReason, model: data.model ?? model, usage: { inputTokens: data.usage?.prompt_tokens ?? 0, outputTokens: data.usage?.completion_tokens ?? 0, cacheReadTokens: data.usage?.prompt_tokens_details?.cached_tokens ?? 0 } };
    },
  };
}

export function createAnthropicProvider({ model = 'claude-opus-5-5', effort = 'medium', timeoutMs = 90_000, maxTokens = 16000 } = {}) {
  let client;
  return {
    name: 'anthropic',
    label: `Claude (${model})`,
    model,
    async turn({ system, messages, tools }) {
      if (!client) {
        const { default: Anthropic } = await import('@anthropic-ai/sdk');
        client = new Anthropic({ timeout: timeoutMs, maxRetries: 1 });
      }
      const response = await client.beta.messages.create({
        model,
        max_tokens: maxTokens,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort },
        system,
        tools,
        messages,
      });
      return {
        content: response.content,
        stopReason: response.stop_reason,
        model: response.model ?? model,
        usage: {
          inputTokens: response.usage?.input_tokens ?? 0,
          outputTokens: response.usage?.output_tokens ?? 0,
          cacheReadTokens: response.usage?.cache_read_input_tokens ?? 0,
        },
      };
    },
  };
}

/**
 * Test double: `script(state)` returns the next assistant turn as content blocks.
 * Every request it receives is kept in `requests` so tests can inspect exactly what
 * a model would have seen.
 */
export function createScriptedProvider(script, { label = 'Scripted test model (evaluation only)' } = {}) {
  const requests = [];
  let turn = 0;
  return {
    name: 'scripted',
    label,
    model: 'scripted-test-double',
    requests,
    async turn({ system, messages, tools }) {
      requests.push(structuredClone({ system, messages, tools }));
      const out = await script({ turn: turn++, messages, tools });
      if (out instanceof Error) throw out;
      const content = out.content ?? out;
      return { content, stopReason: out.stopReason ?? (content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn'), model: 'scripted-test-double', usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0 } };
    },
  };
}
