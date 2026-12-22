import type { Response } from 'express';
import type { ToolCallRecord } from '../chats.js';
import type { JsonObject } from '../presets.js';
import type { AgentEvent, StepStats, StopReason } from './loop.js';

export type OutputEvent = AgentEvent | { type: 'compaction'; summarizedCount: number };

export interface Finish {
  content: string;
  thinking: string;
  toolCalls: ToolCallRecord[];
  stopReason: StopReason;
  stats: StepStats;
}

/** Writes the reply in the client's format. Nothing is sent before the first event, so early errors can still be JSON. */
export interface AgentOutput {
  onEvent: (event: OutputEvent) => void;
  finish: (finish: Finish) => void;
  /** Sends an error in the stream when the reply has started. Returns false when nothing was sent yet. */
  failInStream: (message: string) => boolean;
}

function nativeFinal(model: string, finish: Finish): JsonObject {
  const { stats } = finish;
  return {
    model, created_at: new Date().toISOString(), done: true, done_reason: finish.stopReason,
    total_duration: stats.promptEvalDuration + stats.evalDuration, prompt_eval_count: stats.promptEvalCount,
    prompt_eval_duration: stats.promptEvalDuration, eval_count: stats.evalCount, eval_duration: stats.evalDuration,
  };
}

/** Ollama format. Tool events are extra NDJSON lines such as {"event":"tool_call"}. */
export function createNativeOutput(res: Response, model: string, stream: boolean): AgentOutput {
  let started = false;
  const line = (value: JsonObject): void => {
    if (!started) {
      started = true;
      res.status(200).type('application/x-ndjson');
      res.flushHeaders();
    }
    res.write(`${JSON.stringify(value)}\n`);
  };
  const chunk = (message: JsonObject): JsonObject => ({ model, created_at: new Date().toISOString(), message: { role: 'assistant', ...message }, done: false });
  return {
    onEvent: (event) => {
      if (!stream) return;
      if (event.type === 'content') line(chunk({ content: event.text }));
      else if (event.type === 'thinking') line(chunk({ content: '', thinking: event.text }));
      else if (event.type === 'tool_call') line({ event: 'tool_call', step: event.step, name: event.name, arguments: event.arguments });
      else if (event.type === 'tool_result') line({ event: 'tool_result', step: event.step, name: event.name, ok: event.ok, content: event.content });
      else if (event.type === 'tool_progress') line({ event: 'tool_progress', step: event.step, name: event.name, text: event.text });
      else line({ event: 'compaction', summarized_count: event.summarizedCount });
    },
    finish: (finish) => {
      if (stream) {
        line({ ...chunk({ content: '' }), ...nativeFinal(model, finish) });
        res.end();
        return;
      }
      res.json({
        ...nativeFinal(model, finish),
        message: { role: 'assistant', content: finish.content, ...(finish.thinking && { thinking: finish.thinking }) },
        tool_events: finish.toolCalls,
      });
    },
    failInStream: (message) => {
      if (!started) return false;
      res.write(`${JSON.stringify({ error: message })}\n`);
      res.end();
      return true;
    },
  };
}

/** OpenAI format. The final answer only. Tool events are not shown. */
export function createOpenAiOutput(res: Response, model: string, stream: boolean): AgentOutput {
  const id = `chatcmpl-${Date.now().toString(36)}`;
  const created = Math.floor(Date.now() / 1000);
  let started = false;
  const send = (delta: JsonObject, finishReason: string | null, usage?: JsonObject): void => {
    if (!started) {
      started = true;
      res.status(200).type('text/event-stream');
      res.setHeader('cache-control', 'no-cache');
      res.flushHeaders();
    }
    const payload = { id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta, finish_reason: finishReason }], ...(usage && { usage }) };
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };
  return {
    onEvent: (event) => {
      if (!stream) return;
      if (event.type === 'content') send({ role: 'assistant', content: event.text }, null);
      else if (event.type === 'thinking') send({ role: 'assistant', reasoning_content: event.text }, null);
    },
    finish: (finish) => {
      const usage = {
        prompt_tokens: finish.stats.promptEvalCount, completion_tokens: finish.stats.evalCount,
        total_tokens: finish.stats.promptEvalCount + finish.stats.evalCount,
      };
      const reason = finish.stopReason === 'stop' ? 'stop' : 'length';
      if (stream) {
        send({}, reason, usage);
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }
      res.json({
        id, object: 'chat.completion', created, model, usage,
        choices: [{
          index: 0,
          message: { role: 'assistant', content: finish.content, ...(finish.thinking && { reasoning_content: finish.thinking }) },
          finish_reason: reason,
        }],
      });
    },
    failInStream: (message) => {
      if (!started) return false;
      res.write(`data: ${JSON.stringify({ error: { message } })}\n\ndata: [DONE]\n\n`);
      res.end();
      return true;
    },
  };
}
