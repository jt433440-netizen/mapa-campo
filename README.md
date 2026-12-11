# Mapa Offline — satélite para o campo

Endereço: https://jt433440-netizen.github.io/mapa-campo/

Aplicativo web (PWA) de mapa de satélite que funciona sem internet, instalável no iPhone (Safari → Compartilhar → Adicionar à Tela de Início).

- Imagens: Sentinel-2 cloudless (EOX, ~10 m, pode baixar para uso offline; licença CC BY-NC-SA 4.0, uso não comercial) e Mapbox Satellite (alta resolução, só online — os termos da Mapbox só permitem cache offline pelos SDKs móveis oficiais; a chave fica só no aparelho).
- Baixar área: desenha o retângulo, escolhe o zoom máximo, mostra blocos e MB antes, barra de progresso.
- GPS com precisão, pontos (porteira, cocho, sede…) com exportar/importar GeoJSON, lista de áreas baixadas, armazenamento persistente.
- Na primeira abertura, traz os pontos da versão anterior (banco `mapa-campo`), sem apagar o banco antigo.
- `v2/` apenas redireciona para o endereço principal.

A versão anterior (Esri, áreas em hectares, trilhas, KML/GPX) continua no histórico do git (commit cb851d2).

Leaflet 1.9.4 (BSD-2, ver vendor/LEAFLET-LICENSE).
