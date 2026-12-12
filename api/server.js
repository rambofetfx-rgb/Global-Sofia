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

function validMangaDexId(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

async function fetchMangaDex(url, fetchImpl) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const upstream = await fetchImpl(url, {
      headers: { "User-Agent": "Global-Sofia-Manga-API/1.0" },
      signal: controller.signal,
    });
    if (!upstream.ok) return { error: "upstream_error", status: 502 };
    return { payload: await upstream.json() };
  } catch (error) {
    return {
      error: error.name === "AbortError" ? "upstream_timeout" : "upstream_unavailable",
      status: error.name === "AbortError" ? 504 : 502,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function sendUpstreamError(response, error) {
  const messages = {
    upstream_error: "Não foi possível consultar o catálogo de mangás.",
    upstream_timeout: "A consulta ao catálogo demorou demais.",
    upstream_unavailable: "Não foi possível conectar ao catálogo de mangás.",
  };
  jsonResponse(response, error.status, {
    error: error.error,
    message: messages[error.error],
  });
}

function validLanguage(language) {
  return /^[a-z]{2}(?:-[a-z]{2})?$/.test(language);
}

function parsePagination(requestUrl, defaultLimit) {
  const limit = parseInteger(requestUrl.searchParams.get("limit"), defaultLimit, 1, MAX_LIMIT);
  const offset = parseInteger(requestUrl.searchParams.get("offset"), 0, 0, 1_000_000);
  return limit === null || offset === null ? null : { limit, offset };
}

function sendInvalidPagination(response) {
  jsonResponse(response, 400, {
    error: "invalid_pagination",
    message: `limit deve estar entre 1 e ${MAX_LIMIT}; offset deve ser um inteiro não negativo.`,
  });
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

    const chaptersMatch = requestUrl.pathname.match(/^\/api\/mangas\/([^/]+)\/chapters$/);
    const pagesMatch = requestUrl.pathname.match(/^\/api\/chapters\/([^/]+)\/pages$/);
    const isMangaSearch = requestUrl.pathname === "/api/mangas";
    if (!isMangaSearch && !chaptersMatch && !pagesMatch) {
      jsonResponse(response, 404, { error: "not_found" });
      return;
    }

    if (chaptersMatch && !validMangaDexId(chaptersMatch[1])) {
      jsonResponse(response, 400, { error: "invalid_manga_id" });
      return;
    }
    if (pagesMatch && !validMangaDexId(pagesMatch[1])) {
      jsonResponse(response, 400, { error: "invalid_chapter_id" });
      return;
    }

    if (chaptersMatch) {
      const language = requestUrl.searchParams.get("language") || DEFAULT_LANGUAGE;
      if (!validLanguage(language)) {
        jsonResponse(response, 400, { error: "invalid_language", message: "language deve ser um código como pt-br ou en." });
        return;
      }
      const pagination = parsePagination(requestUrl, 100);
      if (!pagination) {
        sendInvalidPagination(response);
        return;
      }
      const upstreamUrl = new URL(`${MANGADEX_API}/manga/${encodeURIComponent(chaptersMatch[1])}/feed`);
      upstreamUrl.searchParams.set("limit", String(pagination.limit));
      upstreamUrl.searchParams.set("offset", String(pagination.offset));
      upstreamUrl.searchParams.append("translatedLanguage[]", language);
      upstreamUrl.searchParams.append("includes[]", "scanlation_group");
      upstreamUrl.searchParams.set("order[chapter]", "asc");
      const result = await fetchMangaDex(upstreamUrl, fetchImpl);
      if (result.error) {
        sendUpstreamError(response, result);
        return;
      }

      jsonResponse(response, 200, {
        data: (result.payload.data || []).map((chapter) => {
          const attributes = chapter.attributes || {};
          const group = (chapter.relationships || []).find(
            (relationship) => relationship.type === "scanlation_group",
          );
          return {
            id: chapter.id,
            chapter: attributes.chapter || null,
            volume: attributes.volume || null,
            title: attributes.title || "",
            pages: attributes.pages || 0,
            translatedLanguage: attributes.translatedLanguage || language,
            publishedAt: attributes.publishAt || null,
            scanlationGroup: group?.attributes?.name || null,
          };
        }),
        ...pagination,
        total: result.payload.total ?? null,
        language,
      });
      return;
    }

    if (pagesMatch) {
      const quality = requestUrl.searchParams.get("quality") || "full";
      if (!["full", "data-saver"].includes(quality)) {
        jsonResponse(response, 400, {
          error: "invalid_quality",
          message: "quality deve ser full ou data-saver.",
        });
        return;
      }
      const result = await fetchMangaDex(
        `${MANGADEX_API}/at-home/server/${encodeURIComponent(pagesMatch[1])}`,
        fetchImpl,
      );
      if (result.error) {
        sendUpstreamError(response, result);
        return;
      }
      const chapter = result.payload.chapter || {};
      const files = quality === "data-saver" ? chapter.dataSaver : chapter.data;
      if (!result.payload.baseUrl || !chapter.hash || !Array.isArray(files)) {
        jsonResponse(response, 502, {
          error: "invalid_upstream_response",
          message: "O catálogo retornou páginas inválidas para este capítulo.",
        });
        return;
      }
      const directory = quality === "data-saver" ? "data-saver" : "data";
      jsonResponse(response, 200, {
        chapterId: pagesMatch[1],
        quality,
        pages: files.map((file) => ({
          file,
          url: `${result.payload.baseUrl}/${directory}/${encodeURIComponent(chapter.hash)}/${encodeURIComponent(file)}`,
        })),
      });
      return;
    }

    const query = (requestUrl.searchParams.get("q") || "").trim();
    if (query.length > 200) {
      jsonResponse(response, 400, { error: "invalid_query", message: "q deve ter no máximo 200 caracteres." });
      return;
    }

    const language = requestUrl.searchParams.get("language") || DEFAULT_LANGUAGE;
    if (!validLanguage(language)) {
      jsonResponse(response, 400, { error: "invalid_language", message: "language deve ser um código como pt-br ou en." });
      return;
    }

    const pagination = parsePagination(requestUrl, 20);
    if (!pagination) {
      sendInvalidPagination(response);
      return;
    }

    const upstreamUrl = new URL(`${MANGADEX_API}/manga`);
    upstreamUrl.searchParams.set("limit", String(pagination.limit));
    upstreamUrl.searchParams.set("offset", String(pagination.offset));
    upstreamUrl.searchParams.append("includes[]", "cover_art");
    upstreamUrl.searchParams.append("availableTranslatedLanguage[]", language);
    upstreamUrl.searchParams.set(
      query ? "order[relevance]" : "order[followedCount]",
      "desc",
    );
    if (query) upstreamUrl.searchParams.set("title", query);

    const result = await fetchMangaDex(upstreamUrl, fetchImpl);
    if (result.error) {
      sendUpstreamError(response, result);
      return;
    }
    jsonResponse(response, 200, {
      data: (result.payload.data || []).map((manga) => normalizeManga(manga, language)),
      ...pagination,
      total: result.payload.total ?? null,
      language,
    });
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
