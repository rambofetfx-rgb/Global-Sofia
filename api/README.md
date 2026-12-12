# API de busca de mangás

Serviço REST independente para pesquisar o catálogo público do MangaDex. Por padrão, os resultados incluem apenas mangás com capítulos disponíveis em português do Brasil (`pt-br`). A API retorna metadados e URLs de capa; não hospeda nem fornece imagens de capítulos.

## Requisitos

- Node.js 18 ou superior
- Acesso à internet para consultar o MangaDex

## Executar

```sh
cd api
npm start
```

O serviço inicia na porta `3000`. Para escolher outra porta, defina `PORT`.

## Endpoints

- `GET /health` — estado do serviço.
- `GET /api/mangas?q=one%20piece&limit=20&offset=0&language=pt-br` — pesquisa paginada.

`q` é opcional; sem ele, a API retorna títulos mais seguidos. `limit` aceita valores de 1 a 100, `offset` é um inteiro não negativo e `language` aceita códigos como `pt-br`, `en` ou `es`. Se houver título ou descrição em português, a resposta dá preferência a esse texto; caso contrário, usa inglês e depois outro idioma disponível.

Exemplo de resposta:

```json
{
  "data": [
    {
      "id": "mangadex-id",
      "title": "Título do mangá",
      "description": "Descrição",
      "status": "ongoing",
      "year": 2024,
      "contentRating": "safe",
      "coverUrl": "https://uploads.mangadex.org/covers/...",
      "url": "https://mangadex.org/title/..."
    }
  ],
  "limit": 20,
  "offset": 0,
  "total": 1,
  "language": "pt-br"
}
```

## Testes

```sh
npm test
```
