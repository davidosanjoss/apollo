'use strict';
// Título certo desde o começo: a aba nunca passa por "Erro ao carregar" quando o aviso é do
// modo foco ou do HTTPS (o título fixo no HTML aparecia por um instante).
(() => {
  const kind = new URLSearchParams(location.search).get('kind');
  const threat = new URLSearchParams(location.search).get('threat');
  document.title = kind === 'focus' ? 'Modo foco' : kind === 'https' ? 'Site sem conexão segura'
    : kind === 'danger' ? (threat === 'phishing' ? 'Site de golpe' : 'Site perigoso') : 'Erro ao carregar';
})();
