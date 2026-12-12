import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createServer } from "./server.js";

async function withServer(fetchImpl, run) {
  const server = createServer({ fetchImpl });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

test("health endpoint responds without querying the catalog", async () => {
  await withServer(() => {
    throw new Error("fetch should not be called");
  }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { status: "ok" });
  });
});

test("search filters translated chapters and normalizes manga results", async () => {
  let upstreamUrl;
  await withServer(async (url) => {
    upstreamUrl = new URL(url);
    return new Response(JSON.stringify({
      total: 1,
      data: [{
        id: "manga-id",
        attributes: {
          title: { "pt-br": "Título em português", en: "English title" },
          description: { en: "Description" },
          status: "ongoing",
          year: 2024,
          contentRating: "safe",
        },
        relationships: [{
          type: "cover_art",
          attributes: { fileName: "cover.jpg" },
        }],
      }],
    }), { status: 200 });
  }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/mangas?q=teste&limit=5`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(upstreamUrl.searchParams.get("title"), "teste");
    assert.equal(upstreamUrl.searchParams.get("availableTranslatedLanguage[]"), "pt-br");
    assert.equal(body.data[0].title, "Título em português");
    assert.equal(body.data[0].description, "Description");
    assert.equal(body.data[0].coverUrl, "https://uploads.mangadex.org/covers/manga-id/cover.jpg.256.jpg");
    assert.equal(body.total, 1);
  });
});

test("rejects invalid pagination without calling the catalog", async () => {
  await withServer(() => {
    throw new Error("fetch should not be called");
  }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/mangas?limit=500`);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, "invalid_pagination");
  });
});

test("reports upstream failures as gateway errors", async () => {
  await withServer(() => new Response("unavailable", { status: 503 }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/mangas?q=teste`);
    assert.equal(response.status, 502);
    assert.equal((await response.json()).error, "upstream_error");
  });
});

test("lists chapters translated into Portuguese", async () => {
  let upstreamUrl;
  await withServer(async (url) => {
    upstreamUrl = new URL(url);
    return new Response(JSON.stringify({
      total: 1,
      data: [{
        id: "22222222-2222-4222-8222-222222222222",
        attributes: {
          chapter: "1",
          title: "Começo",
          pages: 18,
          translatedLanguage: "pt-br",
        },
        relationships: [{
          type: "scanlation_group",
          attributes: { name: "Equipe PT" },
        }],
      }],
    }), { status: 200 });
  }, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/mangas/11111111-1111-4111-8111-111111111111/chapters`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(upstreamUrl.searchParams.get("translatedLanguage[]"), "pt-br");
    assert.equal(upstreamUrl.searchParams.get("order[chapter]"), "asc");
    assert.equal(body.data[0].chapter, "1");
    assert.equal(body.data[0].scanlationGroup, "Equipe PT");
    assert.equal(body.total, 1);
  });
});

test("returns readable page URLs for a chapter", async () => {
  await withServer(async () => new Response(JSON.stringify({
    baseUrl: "https://uploads.mangadex.org",
    chapter: {
      hash: "chapter-hash",
      data: ["001.jpg", "002 image.jpg"],
      dataSaver: ["001.jpg"],
    },
  }), { status: 200 }), async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/chapters/22222222-2222-4222-8222-222222222222/pages`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.pages.length, 2);
    assert.equal(body.pages[1].url, "https://uploads.mangadex.org/data/chapter-hash/002%20image.jpg");
  });
});

test("rejects malformed manga and chapter IDs", async () => {
  await withServer(() => {
    throw new Error("fetch should not be called");
  }, async (baseUrl) => {
    const mangaResponse = await fetch(`${baseUrl}/api/mangas/not-a-uuid/chapters`);
    const pagesResponse = await fetch(`${baseUrl}/api/chapters/not-a-uuid/pages`);
    assert.equal(mangaResponse.status, 400);
    assert.equal((await mangaResponse.json()).error, "invalid_manga_id");
    assert.equal(pagesResponse.status, 400);
    assert.equal((await pagesResponse.json()).error, "invalid_chapter_id");
  });
});
