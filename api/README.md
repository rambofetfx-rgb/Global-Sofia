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
- `GET /api/mangas/:mangaId/chapters?language=pt-br&limit=100&offset=0` — lista capítulos traduzidos.
- `GET /api/chapters/:chapterId/pages?quality=data-saver` — retorna páginas do capítulo; `quality` aceita `full` ou `data-saver`.

`q` é opcional; sem ele, a API retorna títulos mais seguidos. `limit` aceita valores de 1 a 100, `offset` é um inteiro não negativo e `language` aceita códigos como `pt-br`, `en` ou `es`. Se houver título ou descrição em português, a resposta dá preferência a esse texto; caso contrário, usa inglês e depois outro idioma disponível.

## Usar no aplicativo Android

O app tem abas de mangás e vídeos. Na aba **Mangás**, informe a URL base da API publicada e toque em **Salvar servidor**. No emulador Android, `http://10.0.2.2:3000` acessa a porta 3000 do computador; em um aparelho físico use uma URL HTTPS publicada ou um endereço de rede acessível. A API precisa estar em execução e acessível pelo aparelho.

Pesquise um título, escolha um resultado e abra um capítulo. O leitor usa a qualidade `data-saver` para reduzir o consumo de dados e permite avançar ou voltar pelos capítulos disponíveis.

Os endpoints de capítulos e páginas apenas fornecem metadados e URLs servidas pelo MangaDex. Disponibilidade, qualidade, traduções e direitos dos capítulos dependem do catálogo e de seus grupos de tradução.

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
