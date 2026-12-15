function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractTextFromContent(content: unknown): string | undefined {
  if (typeof content === 'string') {
    return content.trim().length > 0 ? content : undefined;
  }
  if (!Array.isArray(content)) return undefined;

  const parts: string[] = [];
  for (const item of content) {
    if (typeof item === 'string') {
      if (item.length > 0) parts.push(item);
      continue;
    }
    if (!isRecord(item)) continue;
    if (item.thought === true) continue;

    if (typeof item.text === 'string' && item.text.length > 0) {
      parts.push(item.text);
    } else if (
      isRecord(item.text) &&
      typeof item.text.value === 'string' &&
      item.text.value.length > 0
    ) {
      parts.push(item.text.value);
    } else if (typeof item.content === 'string' && item.content.length > 0) {
      parts.push(item.content);
    } else if (typeof item.output_text === 'string' && item.output_text.length > 0) {
      parts.push(item.output_text);
    }
  }

  const joined = parts.join('');
  return joined.trim().length > 0 ? joined : undefined;
}

/**
 * Mengekstrak teks jawaban model dari berbagai format payload provider:
 * 1. data.choices?.[0]?.message?.content (string atau array of content blocks)
 * 2. data.choices?.[0]?.text
 * 3. data.output_text atau data.output?.[...].content?.[...].text (Responses API)
 * 4. data.content?.[...].text (native Anthropic)
 * 5. data.candidates?.[0]?.content?.parts?.[...].text (native Gemini)
 */
export function extractReplyText(data: unknown): string | undefined {
  if (typeof data === 'string') {
    return data.trim().length > 0 ? data : undefined;
  }
  if (!isRecord(data)) return undefined;

  // 1 & 2. Format OpenAI Chat Completions & Legacy Completions
  if (Array.isArray(data.choices) && isRecord(data.choices[0])) {
    const firstChoice = data.choices[0];

    if (isRecord(firstChoice.message)) {
      const fromMessageContent = extractTextFromContent(firstChoice.message.content);
      if (fromMessageContent) return fromMessageContent;
    }

    if (typeof firstChoice.text === 'string' && firstChoice.text.trim().length > 0) {
      return firstChoice.text;
    }

    if (isRecord(firstChoice.delta)) {
      const fromDeltaContent = extractTextFromContent(firstChoice.delta.content);
      if (fromDeltaContent) return fromDeltaContent;
    }
  }

  // 3. Format OpenAI Responses API
  if (typeof data.output_text === 'string' && data.output_text.trim().length > 0) {
    return data.output_text;
  }
  if (Array.isArray(data.output)) {
    const outputParts: string[] = [];
    for (const item of data.output) {
      if (!isRecord(item)) continue;
      if (typeof item.text === 'string' && item.text.trim().length > 0) {
        outputParts.push(item.text);
        continue;
      }
      const fromOutputContent = extractTextFromContent(item.content);
      if (fromOutputContent) {
        outputParts.push(fromOutputContent);
      }
    }
    const joinedOutput = outputParts.join('\n');
    if (joinedOutput.trim().length > 0) return joinedOutput;
  }

  // 4. Format native Anthropic (data.content?.[0]?.text)
  const fromNativeContent = extractTextFromContent(data.content);
  if (fromNativeContent) return fromNativeContent;

  // 5. Format native Gemini (data.candidates?.[0]?.content?.parts?.[0]?.text)
  const geminiRoot = isRecord(data.response) ? data.response : data;
  if (Array.isArray(geminiRoot.candidates) && isRecord(geminiRoot.candidates[0])) {
    const candidateContent = geminiRoot.candidates[0].content;
    if (isRecord(candidateContent)) {
      const fromParts = extractTextFromContent(candidateContent.parts);
      if (fromParts) return fromParts;
    }
  }

  return undefined;
}

/**
 * Fallback parser untuk respons SSE (text/event-stream) yang dikirim sebagian aggregator
 * meskipun request dikirim tanpa stream=true.
 */
export function extractReplyTextFromSse(rawText: string): string | undefined {
  const chunks: string[] = [];
  let completedFallback: string | undefined;
  const lines = rawText.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const dataPayload = trimmed.slice(5).trim();
    if (!dataPayload || dataPayload === '[DONE]') continue;

    try {
      const parsed: unknown = JSON.parse(dataPayload);
      if (isRecord(parsed)) {
        const eventType = typeof parsed.type === 'string' ? parsed.type : '';

        // Abaikan event reasoning delta agar tidak tercampur ke jawaban akhir.
        if (eventType.includes('reasoning')) {
          continue;
        }

        // Simpan payload response.completed sebagai fallback jika stream tidak mengirim delta teks.
        if (eventType === 'response.completed' && isRecord(parsed.response)) {
          const fromCompleted = extractReplyText(parsed.response);
          if (fromCompleted) completedFallback = fromCompleted;
          continue;
        }

        // Responses API / Anthropic streaming delta
        if (typeof parsed.delta === 'string' && parsed.delta.length > 0) {
          chunks.push(parsed.delta);
          continue;
        }
        if (isRecord(parsed.delta) && typeof parsed.delta.text === 'string' && parsed.delta.text.length > 0) {
          chunks.push(parsed.delta.text);
          continue;
        }
      }
      const extracted = extractReplyText(parsed);
      if (extracted) chunks.push(extracted);
    } catch {
      // Abaikan chunk yang bukan JSON
    }
  }

  const joined = chunks.join('');
  if (joined.trim().length > 0) return joined;
  return completedFallback;
}

/**
 * Meringkas raw JSON respons ketika HTTP 200 tidak memiliki field teks yang dikenali
 * agar mudah di-debug oleh pengguna.
 */
export function summarizeRawJsonResponse(body: unknown, maxLength = 600): string {
  try {
    const raw =
      typeof body === 'string'
        ? body.trim()
        : JSON.stringify(body);
    if (!raw) {
      return '[Raw JSON HTTP 200] (respons kosong)';
    }
    const compact = raw.replace(/\s+/g, ' ').trim();
    const snippet = compact.length > maxLength ? `${compact.slice(0, maxLength)}…` : compact;
    return `[Raw JSON HTTP 200] ${snippet}`;
  } catch {
    return '[Raw JSON HTTP 200] (tidak dapat menserialisasi respons)';
  }
}
