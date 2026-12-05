export class HttpResponseError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'HttpResponseError';
    this.status = status;
  }
}

export function parseJsonResponseText<T>(
  rawText: string,
  status: number,
  contentType?: string | null,
  lang: 'en' | 'ar' = 'en',
): T {
  const trimmed = rawText.trim();
  const looksLikeHtml =
    (contentType?.toLowerCase().includes('text/html') ?? false) ||
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<HTML');

  if (looksLikeHtml) {
    const msg =
      lang === 'ar'
        ? `استجابة غير صالحة من الخادم (${status || 502}): تم استلام صفحة HTML بدلاً من بيانات JSON. يرجى إعادة المحاولة.`
        : `Server returned an HTML error page (HTTP ${status || 502}) instead of JSON. Please retry.`;
    throw new HttpResponseError(msg, status || 502);
  }

  if (!trimmed) {
    if (status >= 200 && status < 300) {
      return {} as T;
    }
    throw new HttpResponseError(
      lang === 'ar' ? `استجابة فارغة من الخادم (${status})` : `Empty server response (HTTP ${status})`,
      status,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const msg =
      lang === 'ar'
        ? `تعذر قراءة استجابة الخادم (${status}). يرجى إعادة المحاولة.`
        : `Unable to parse server response (HTTP ${status}). Please retry.`;
    throw new HttpResponseError(msg, status || 500);
  }

  if (status < 200 || status >= 300) {
    const errField =
      typeof parsed === 'object' && parsed !== null && 'error' in parsed
        ? String((parsed as { error?: unknown }).error ?? '')
        : '';
    throw new HttpResponseError(errField || `HTTP ${status}`, status);
  }

  return parsed as T;
}

export async function fetchJsonSafe<T>(
  input: RequestInfo | URL,
  init?: RequestInit,
  lang: 'en' | 'ar' = 'en',
): Promise<T> {
  const res = await fetch(input, init);
  const rawText = await res.text();
  return parseJsonResponseText<T>(rawText, res.status, res.headers.get('content-type'), lang);
}
