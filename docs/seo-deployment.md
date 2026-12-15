# SEO e publicação da Impactaao

## O que já está preparado

- A página inicial e as páginas públicas de informação têm títulos, descrições, cartões de partilha e dados estruturados.
- A aplicação autenticada, a administração e os ecrãs de autenticação declaram `noindex` para não aparecerem nos resultados de pesquisa.
- Em `localhost`, redes privadas e domínios de desenvolvimento, o script público aplica `noindex, nofollow`.
- O ficheiro `robots.txt` impede o rastreio de `/api/` e `/backend/`.

## Quando o domínio oficial for escolhido

Publica os ficheiros estáticos sob HTTPS e executa:

```sh
node backend/scripts/generate-seo-files.js <URL-HTTPS-das-paginas> <URL-HTTPS-da-raiz> <pasta-publica>
```

Exemplo de formato, sem domínio predefinido: `https://dominio-escolhido/paginas/ https://dominio-escolhido/ ./public`.
O comando cria `sitemap.xml` e actualiza `robots.txt` com a localização absoluta do sitemap. Depois, publica ambos na raiz indicada e regista o sitemap nas ferramentas para administradores de motores de busca.

Não uses endereços `localhost`, IP privado ou domínio de exemplo na publicação. O domínio oficial ainda não foi definido, por isso o repositório não fixa um domínio canonical nem inclui um sitemap com endereços inventados. Em HTTPS público, a página calcula a canonical a partir do endereço real publicado.

## Limites

SEO técnico melhora a compreensão e o rastreio do site, mas não garante posição nos resultados. A indexação de conteúdo carregado apenas depois de iniciar sessão não é suportada: só as páginas públicas devem ser incluídas no sitemap.
