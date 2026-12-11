# Mapa do Campo

Aplicativo web (PWA) de mapa de satélite offline para fazenda.

- **Baixar**: salva no aparelho a imagem de satélite da área enquadrada (níveis 10 até 14–19).
- **Ponto**: marca local na mira ou no GPS, com nome, anotação e cor.
- **Área**: desenha o contorno tocando no mapa, na mira ou no GPS e mostra hectares e perímetro.
  Inclui calculadora: produto total, custo, calda, nº de tanques e produto por tanque.
- **Trilha**: grava o caminho pelo GPS (com a tela ligada) e pode virar área.
- **Meus itens**: busca, exportar KML/GPX, importar KML/GPX.

## Como instalar no iPhone
1. Abra o endereço do app no **Safari**.
2. Toque em Compartilhar → **Adicionar à Tela de Início**.
3. Abra pelo ícone, com internet, uma vez. Depois funciona offline.

## Limites
- Imagens: Esri World Imagery (uso pessoal, com atribuição). A data da foto varia por região.
- GPS do celular: erro típico de 3 a 10 m. Serve para estimativa, não substitui georreferenciamento (CAR/SIGEF).
- No iPhone, a gravação de trilha para se a tela bloquear ou o app sair da frente.
- Não abrir o `index.html` direto do arquivo: precisa estar hospedado em HTTPS (ex.: GitHub Pages).

## Versão 2 (pasta `v2/`)
Endereço: https://jt433440-netizen.github.io/mapa-campo/v2/

- Imagens: Sentinel-2 cloudless (EOX, ~10 m, pode baixar para uso offline; licença CC BY-NC-SA 4.0, uso não comercial) e Mapbox Satellite (alta resolução, só online — os termos da Mapbox só permitem cache offline pelos SDKs móveis oficiais; a chave fica só no aparelho).
- Baixar área: desenha o retângulo, escolhe o zoom máximo, mostra blocos e MB antes, barra de progresso.
- GPS com precisão, pontos (porteira, cocho, sede…) com exportar/importar GeoJSON, lista de áreas baixadas, armazenamento persistente.
- Usa banco de dados próprio (`mapa-campo-v2`), separado da versão da raiz.
