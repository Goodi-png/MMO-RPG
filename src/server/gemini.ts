import { GoogleGenAI } from '@google/genai';
import { LORE_CATALOG, type LoreEntry } from '../data/loreCatalog.ts';
import { rankByCosineSimilarity } from '../game/rules.ts';

const standardAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const genieAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export class GeminiServiceError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function formatGeminiApiError(error: unknown): { status: number; message: string } {
  if (error instanceof GeminiServiceError) {
    return { status: error.status, message: error.message };
  }
  const raw = error instanceof Error ? error.message : String(error || '');
  if (/RESOURCE_EXHAUSTED|prepayment credits|\b402\b|\b429\b/i.test(raw)) {
    return {
      status: raw.includes('402') ? 402 : 429,
      message:
        'Кредити або квоту Gemini API вичерпано. Перевірте ключ або білінг у Settings → Secrets.',
    };
  }
  if (/API_KEY_INVALID|PERMISSION_DENIED|\b401\b|\b403\b/i.test(raw)) {
    return {
      status: 403,
      message:
        'Недійсний або обмежений ключ Gemini API. Перевірте налаштування ключа у Settings → Secrets.',
    };
  }
  if (/NOT_FOUND|\b404\b/i.test(raw)) {
    return {
      status: 404,
      message: 'Обрана модель Gemini тимчасово недоступна для цього ключа.',
    };
  }
  return {
    status: 500,
    message: 'Сервіс Gemini тимчасово недоступний. Спробуйте пізніше.',
  };
}

export async function createGenieSession() {
  if (!process.env.GEMINI_API_KEY) {
    throw new GeminiServiceError(
      403,
      'Ключ GEMINI_API_KEY не налаштовано. Додайте його в Settings → Secrets.',
    );
  }

  try {
    const interaction = await genieAi.interactions.create({
      model: 'models/genie-4',
      api_version: 'v1beta',
    });

    const tokenResp = await genieAi.interactions.authTokens.create(
      interaction.id,
      { api_version: 'v1beta' },
    );

    return {
      interactionId: interaction.id,
      authToken: tokenResp.auth_token,
    };
  } catch (error) {
    const formatted = formatGeminiApiError(error);
    throw new GeminiServiceError(formatted.status, formatted.message);
  }
}

interface EmbeddedLoreItem {
  entry: LoreEntry;
  embedding: number[];
}

let cachedLoreEmbeddings: EmbeddedLoreItem[] | null = null;
let pendingEmbeddingPromise: Promise<EmbeddedLoreItem[]> | null = null;

async function ensureLoreEmbeddings(): Promise<EmbeddedLoreItem[]> {
  if (cachedLoreEmbeddings) {
    return cachedLoreEmbeddings;
  }
  if (pendingEmbeddingPromise) {
    return pendingEmbeddingPromise;
  }

  pendingEmbeddingPromise = (async () => {
    const texts = LORE_CATALOG.map(
      (item) =>
        `${item.title} | ${item.category} | ${item.biome} | ${item.difficulty} | ${item.summary}`,
    );

    const result = await standardAi.models.embedContent({
      model: 'gemini-embedding-2',
      contents: texts,
    });

    const vectors = result.embeddings ?? [];
    if (vectors.length !== LORE_CATALOG.length) {
      throw new Error('Embedding count mismatch while indexing lore catalog.');
    }

    const mapped: EmbeddedLoreItem[] = LORE_CATALOG.map((entry, idx) => ({
      entry,
      embedding: vectors[idx]?.values ?? [],
    }));

    cachedLoreEmbeddings = mapped;
    return mapped;
  })();

  try {
    return await pendingEmbeddingPromise;
  } finally {
    pendingEmbeddingPromise = null;
  }
}

export async function searchLoreWithEmbeddings(options: {
  query?: string;
  imageBase64?: string;
  imageMimeType?: string;
}) {
  if (!process.env.GEMINI_API_KEY) {
    throw new GeminiServiceError(
      403,
      'Ключ GEMINI_API_KEY не налаштовано. Додайте його в Settings → Secrets.',
    );
  }

  const queryText = (options.query ?? '').trim();
  const hasImage = Boolean(options.imageBase64 && options.imageMimeType);

  if (!queryText && !hasImage) {
    throw new GeminiServiceError(400, 'Введіть текстовий запит або додайте зображення для пошуку.');
  }

  const parts: Array<string | { inlineData: { data: string; mimeType: string } }> = [];
  if (queryText) {
    parts.push(queryText);
  }
  if (hasImage && options.imageBase64 && options.imageMimeType) {
    parts.push({
      inlineData: {
        data: options.imageBase64,
        mimeType: options.imageMimeType,
      },
    });
  }

  try {
    const [catalogEmbeddings, queryResponse] = await Promise.all([
      ensureLoreEmbeddings(),
      standardAi.models.embedContent({
        model: 'gemini-embedding-2',
        contents: parts.length === 1 ? [parts[0]] : parts,
      }),
    ]);

    const queryVec = queryResponse.embeddings?.[0]?.values;
    if (!queryVec || queryVec.length === 0) {
      throw new Error('Failed to generate query embedding.');
    }

    const ranked = rankByCosineSimilarity(queryVec, catalogEmbeddings, 6);
    return ranked.map((item) => ({
      ...item.entry,
      similarity: Number(item.score.toFixed(4)),
    }));
  } catch (error) {
    const formatted = formatGeminiApiError(error);
    throw new GeminiServiceError(formatted.status, formatted.message);
  }
}
