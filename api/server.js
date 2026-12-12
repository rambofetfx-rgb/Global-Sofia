import { pathToFileURL } from "node:url";
import { createServer as createHttpServer } from "node:http";

const MANGADEX_API = "https://api.mangadex.org";
const DEFAULT_LANGUAGE = "pt-br";
const MAX_LIMIT = 100;
const REQUEST_TIMEOUT_MS = 10_000;

function jsonResponse(response, status, body) {
  response.writeHead(status, {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Content-Type": "application/json; charset=utf-8",
  });
  response.end(JSON.stringify(body));
}

function parseInteger(value, fallback, minimum, maximum) {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) return null;

  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum
    ? parsed
    : null;
}

function pickLocalizedText(values, language) {
  if (!values || typeof values !== "object") return "";
  return values[language] || values.en || Object.values(values).find(Boolean) || "";
}

function normalizeManga(manga, language) {
  const attributes = manga.attributes || {};
  const cover = (manga.relationships || []).find(
    (relationship) => relationship.type === "cover_art",
  );
  const coverFileName = cover?.attributes?.fileName;

  return {
    id: manga.id,
    title: pickLocalizedText(attributes.title, language),
    description: pickLocalizedText(attributes.description, language),
    status: attributes.status || null,
    year: attributes.year || null,
    contentRating: attributes.contentRating || null,
    coverUrl: coverFileName
      ? `https://uploads.mangadex.org/covers/${encodeURIComponent(manga.id)}/${encodeURIComponent(coverFileName)}.256.jpg`
      : null,
    url: `https://mangadex.org/title/${encodeURIComponent(manga.id)}`,
  };
}

export function createServer({ fetchImpl = globalThis.fetch } = {}) {
  return createHttpServer(async (request, response) => {
    if (request.method === "OPTIONS") {
      jsonResponse(response, 204, {});
      return;
    }

    if (request.method !== "GET") {
      jsonResponse(response, 405, { error: "method_not_allowed" });
      return;
    }

    const requestUrl = new URL(request.url, "http://localhost");
    if (requestUrl.pathname === "/health") {
      jsonResponse(response, 200, { status: "ok" });
      return;
    }
    if (requestUrl.pathname !== "/api/mangas") {
      jsonResponse(response, 404, { error: "not_found" });
      return;
    }

    const query = (requestUrl.searchParams.get("q") || "").trim();
    if (query.length > 200) {
      jsonResponse(response, 400, { error: "invalid_query", message: "q deve ter no máximo 200 caracteres." });
      return;
    }

    const language = requestUrl.searchParams.get("language") || DEFAULT_LANGUAGE;
    if (!/^[a-z]{2}(?:-[a-z]{2})?$/.test(language)) {
      jsonResponse(response, 400, { error: "invalid_language", message: "language deve ser um código como pt-br ou en." });
      return;
    }

    const limit = parseInteger(requestUrl.searchParams.get("limit"), 20, 1, MAX_LIMIT);
    const offset = parseInteger(requestUrl.searchParams.get("offset"), 0, 0, 1_000_000);
    if (limit === null || offset === null) {
      jsonResponse(response, 400, {
        error: "invalid_pagination",
        message: `limit deve estar entre 1 e ${MAX_LIMIT}; offset deve ser um inteiro não negativo.`,
      });
      return;
    }

    const upstreamUrl = new URL(`${MANGADEX_API}/manga`);
    upstreamUrl.searchParams.set("limit", String(limit));
    upstreamUrl.searchParams.set("offset", String(offset));
    upstreamUrl.searchParams.append("includes[]", "cover_art");
    upstreamUrl.searchParams.append("availableTranslatedLanguage[]", language);
    upstreamUrl.searchParams.set(
      query ? "order[relevance]" : "order[followedCount]",
      "desc",
    );
    if (query) upstreamUrl.searchParams.set("title", query);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const upstream = await fetchImpl(upstreamUrl, {
        headers: { "User-Agent": "Global-Sofia-Manga-API/1.0" },
        signal: controller.signal,
      });
      if (!upstream.ok) {
        jsonResponse(response, 502, {
          error: "upstream_error",
          message: "Não foi possível consultar o catálogo de mangás.",
        });
        return;
      }

      const payload = await upstream.json();
      jsonResponse(response, 200, {
        data: (payload.data || []).map((manga) => normalizeManga(manga, language)),
        limit,
        offset,
        total: payload.total ?? null,
        language,
      });
    } catch (error) {
      if (error.name === "AbortError") {
        jsonResponse(response, 504, {
          error: "upstream_timeout",
          message: "A consulta ao catálogo demorou demais.",
        });
        return;
      }
      jsonResponse(response, 502, {
        error: "upstream_unavailable",
        message: "Não foi possível conectar ao catálogo de mangás.",
      });
    } finally {
      clearTimeout(timeout);
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("PORT deve ser um número entre 1 e 65535.");
  }
  createServer().listen(port, () => {
    console.log(`API de mangás disponível na porta ${port}.`);
  });
}
