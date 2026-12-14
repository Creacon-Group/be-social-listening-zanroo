import { BadGatewayException, type Logger } from '@nestjs/common';
import { streamText } from 'ai';
import type { z } from 'zod';
import type { ModelProvider } from './model.provider.js';

/** Readable reason, including the HTTP status and body a gateway such as 9Router sends back. */
export function describeModelError(e: unknown): string {
  const err = e as {
    name?: string;
    message?: string;
    statusCode?: number;
    responseBody?: string;
    cause?: unknown;
  };
  if (err?.name === 'AI_NoOutputGeneratedError' && err.cause)
    return describeModelError(err.cause);
  const msg = [
    err?.statusCode ? `HTTP ${err.statusCode}` : '',
    err?.message ?? String(e),
    err?.responseBody ? err.responseBody.slice(0, 300) : '',
  ]
    .filter(Boolean)
    .join(': ');
  return /No output generated/i.test(msg)
    ? 'the model returned no text (gateway timeout or an upstream error). Try again in a minute.'
    : msg.slice(0, 400);
}

/** First JSON object in a model reply (models sometimes wrap it in ``` fences or prose). */
export function parseJsonObject(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object');
  return JSON.parse(text.slice(start, end + 1));
}

/**
 * One JSON answer from the configured model, validated with `schema`. Streams (9Router answers some
 * non-streaming calls in SSE format), retries once on a provider error or invalid JSON, and turns
 * failures into a readable 502. Same behaviour as AI Insights.
 */
export async function generateJson<S extends z.ZodType>(
  models: ModelProvider,
  log: Logger,
  opts: {
    what: string; // for logs and errors, e.g. "keyword suggestions"
    system: string;
    prompt: string;
    schema: S;
    maxOutputTokens?: number;
    temperature?: number;
  },
): Promise<{ value: z.infer<S>; model: string }> {
  const model = models.get();
  let lastError = '';
  let answeredBy = models.id;
  for (let attempt = 0; attempt < 2; attempt++) {
    let streamError: unknown;
    let text: string;
    try {
      const res = streamText({
        model,
        system: opts.system,
        prompt: lastError
          ? `${opts.prompt}\n\nThe previous reply was not valid JSON (${lastError}). Send JSON ONLY.`
          : opts.prompt,
        temperature: opts.temperature ?? 0.3,
        maxOutputTokens: opts.maxOutputTokens ?? 3000,
        providerOptions: models.providerOptions,
        timeout: { totalMs: 120_000 },
        onError: ({ error }) => {
          streamError = error;
          models.reportError(error);
        },
      });
      text = await res.text;
      if (streamError) throw streamError;
      answeredBy = (await res.response).modelId || answeredBy;
    } catch (e) {
      const reason = describeModelError(streamError ?? e);
      log.error(`${opts.what}: model call failed: ${reason}`);
      if (attempt === 0) continue;
      throw new BadGatewayException(
        `The AI model could not write ${opts.what}: ${reason}`,
      );
    }
    try {
      return {
        value: opts.schema.parse(parseJsonObject(text)) as z.infer<S>,
        model: answeredBy,
      };
    } catch (e) {
      lastError = (e as Error).message.slice(0, 200);
      log.warn(`${opts.what}: JSON invalid: ${lastError}`);
    }
  }
  throw new BadGatewayException(
    `The AI model did not return usable ${opts.what}. Try again in a moment.`,
  );
}
