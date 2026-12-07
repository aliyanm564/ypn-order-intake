import "server-only";

import Anthropic from "@anthropic-ai/sdk";

import { getServerEnv } from "@/lib/env.server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

import { EXTRACTION_SYSTEM_PROMPT, EXTRACTION_USER_TEXT } from "./prompt";
import { parseModelOutput, purchaseOrderJsonSchema, type PurchaseOrderExtraction } from "./schema";
import { ZodError } from "zod";

/**
 * USD per million tokens, by model id. Update from
 * https://platform.claude.com/docs/en/about-claude/pricing when prices change.
 * Last checked: 2026-12-07. Thinking tokens are billed as output tokens.
 * A model missing from this table gives estimatedCostUsd = null.
 */
export const PRICES_USD_PER_MTOK: Record<string, { input: number; output: number }> = {
  "claude-sonnet-5-5": { input: 2.0, output: 10.0 },
  "claude-opus-5-5": { input: 4.0, output: 20.0 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

/** Effort used when ANTHROPIC_EFFORT is not set: the lowest level that passes the sample answer key. */
export const DEFAULT_EFFORT = "low" as const;

/** Upper bound for one response (JSON + any thinking). */
const MAX_TOKENS = 16_000;
/** Default total time budget for one extraction (both attempts together). */
const TIMEOUT_MS = 120_000;
/** Don't start the retry unless at least this much of the budget is left after the delay. */
const MIN_RETRY_BUDGET_MS = 15_000;
/** One retry on 429 / 529 / overloaded, after this delay unless the API says otherwise. */
const RETRY_DELAY_MS = 5_000;
const MAX_RETRY_DELAY_MS = 30_000;
const MAX_PDF_BYTES = 10 * 1024 * 1024;

export type ExtractionResult = {
  data: PurchaseOrderExtraction;
  model: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  estimatedCostUsd: number | null;
};

export type ExtractionErrorKind =
  | "invalid_input"
  | "max_tokens"
  | "refusal"
  | "invalid_json"
  | "schema_mismatch"
  | "timeout"
  | "rate_limited"
  | "api_error";

export class ExtractionError extends Error {
  constructor(
    public readonly kind: ExtractionErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "ExtractionError";
  }
}

export function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
): number | null {
  const price = PRICES_USD_PER_MTOK[model];
  if (!price) return null;
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}

function isRetryable(err: unknown): boolean {
  if (err instanceof Anthropic.RateLimitError) return true;
  if (err instanceof Anthropic.APIError) {
    if (err.status === 529) return true;
    const type = (err.error as { error?: { type?: string } } | undefined)?.error?.type;
    if (type === "overloaded_error") return true;
  }
  return false;
}

function retryDelayMs(err: unknown): number {
  if (err instanceof Anthropic.APIError) {
    const seconds = Number(err.headers?.get?.("retry-after"));
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, MAX_RETRY_DELAY_MS);
    }
  }
  return RETRY_DELAY_MS;
}

function toExtractionError(err: unknown, timeoutMs: number): ExtractionError {
  if (err instanceof ExtractionError) return err;
  if (err instanceof Anthropic.APIConnectionTimeoutError) {
    return new ExtractionError("timeout", `Anthropic request timed out after ${Math.round(timeoutMs / 1000)}s`);
  }
  if (isRetryable(err)) {
    return new ExtractionError("rate_limited", `Anthropic API busy after one retry: ${(err as Error).message}`);
  }
  if (err instanceof Anthropic.APIError) {
    return new ExtractionError("api_error", `Anthropic API error ${err.status ?? ""}: ${err.message}`.trim());
  }
  return new ExtractionError("api_error", (err as Error)?.message ?? String(err));
}

type AiCallRow = {
  intake_document_id: string | null;
  model: string;
  input_tokens: number | null;
  output_tokens: number | null;
  duration_ms: number;
  success: boolean;
  error: string | null;
};

/** Records the call in ai_calls. A logging failure never breaks extraction. */
async function logAiCall(row: AiCallRow): Promise<void> {
  try {
    const { error } = await createSupabaseAdminClient().from("ai_calls").insert(row);
    if (error) console.error(`ai_calls insert failed: ${error.message}`);
  } catch (err) {
    console.error(`ai_calls insert failed: ${(err as Error).message}`);
  }
}

/**
 * Reads a purchase-order PDF into JSON. The model gets only the PDF, the
 * instructions and the output schema: no tools, no database access.
 * Every call (success or failure) is logged to ai_calls.
 */
export async function extractPurchaseOrder(
  pdf: Buffer,
  options: {
    intakeDocumentId?: string;
    /** Total time budget in ms, retry included. Callers with a hard limit (e.g. a 60s serverless function) pass less. */
    timeoutMs?: number;
  } = {},
): Promise<ExtractionResult> {
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS;
  const env = getServerEnv();
  const model = env.ANTHROPIC_MODEL;
  const effort = env.ANTHROPIC_EFFORT ?? DEFAULT_EFFORT;
  const started = Date.now();
  let usage: { input: number; output: number } | null = null;
  let servedModel = model;

  try {
    if (pdf.length === 0) throw new ExtractionError("invalid_input", "PDF is empty");
    if (pdf.length > MAX_PDF_BYTES) throw new ExtractionError("invalid_input", "PDF is larger than 10 MB");
    if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") {
      throw new ExtractionError("invalid_input", "File is not a PDF");
    }

    // maxRetries: 0 so the SDK doesn't retry on its own; we retry once below,
    // and only for 429 / 529 / overloaded.
    const deadline = started + timeoutMs;
    const remaining = () => deadline - Date.now();
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 0 });
    const request: Anthropic.MessageCreateParamsNonStreaming = {
      model,
      max_tokens: MAX_TOKENS,
      system: EXTRACTION_SYSTEM_PROMPT,
      output_config: {
        effort,
        format: { type: "json_schema", schema: purchaseOrderJsonSchema },
      },
      messages: [
        {
          role: "user",
          content: [
            {
              type: "document",
              source: { type: "base64", media_type: "application/pdf", data: pdf.toString("base64") },
            },
            { type: "text", text: EXTRACTION_USER_TEXT },
          ],
        },
      ],
    };

    let response: Anthropic.Message;
    try {
      response = await client.messages.create(request, { timeout: Math.max(1, remaining()) });
    } catch (err) {
      if (!isRetryable(err)) throw err;
      const delay = retryDelayMs(err);
      if (remaining() - delay < MIN_RETRY_BUDGET_MS) throw err;
      await new Promise((resolve) => setTimeout(resolve, delay));
      response = await client.messages.create(request, { timeout: Math.max(1, remaining()) });
    }

    servedModel = response.model;
    usage = { input: response.usage.input_tokens, output: response.usage.output_tokens };

    if (response.stop_reason === "max_tokens") {
      throw new ExtractionError("max_tokens", `Response was cut off at max_tokens (${MAX_TOKENS})`);
    }
    if (response.stop_reason === "refusal") {
      const details = response.stop_details;
      throw new ExtractionError(
        "refusal",
        `Model declined the request${details?.category ? ` (${details.category})` : ""}${
          details?.explanation ? `: ${details.explanation}` : ""
        }`,
      );
    }

    const text = response.content
      .filter((block): block is Anthropic.TextBlock => block.type === "text")
      .map((block) => block.text)
      .join("");
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ExtractionError("invalid_json", `Response was not valid JSON: ${text.slice(0, 200)}`);
    }

    let data: PurchaseOrderExtraction;
    try {
      data = parseModelOutput(json);
    } catch (err) {
      if (!(err instanceof ZodError)) throw err;
      const issues = err.issues
        .slice(0, 5)
        .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
        .join("; ");
      throw new ExtractionError("schema_mismatch", `Response did not match the schema: ${issues}`);
    }

    const durationMs = Date.now() - started;
    await logAiCall({
      intake_document_id: options.intakeDocumentId ?? null,
      model: servedModel,
      input_tokens: usage.input,
      output_tokens: usage.output,
      duration_ms: durationMs,
      success: true,
      error: null,
    });

    return {
      data,
      model: servedModel,
      inputTokens: usage.input,
      outputTokens: usage.output,
      durationMs,
      estimatedCostUsd: estimateCostUsd(servedModel, usage.input, usage.output),
    };
  } catch (err) {
    const failure = toExtractionError(err, timeoutMs);
    await logAiCall({
      intake_document_id: options.intakeDocumentId ?? null,
      model: servedModel,
      input_tokens: usage?.input ?? null,
      output_tokens: usage?.output ?? null,
      duration_ms: Date.now() - started,
      success: false,
      error: `${failure.kind}: ${failure.message}`.slice(0, 1000),
    });
    throw failure;
  }
}
