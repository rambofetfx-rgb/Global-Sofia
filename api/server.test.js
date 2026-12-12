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
