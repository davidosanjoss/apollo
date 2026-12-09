'use strict';
const params = new URLSearchParams(location.search);
const url = params.get('url') || '';
let host = url;
try { host = new URL(url).host || url; } catch { /* mantém o texto */ }
document.getElementById('host').textContent = host;
// Ícone de cada aviso (o padrão, sem conexão, já está no HTML).
const icon = (d) => document.getElementById('badge-icon').setAttribute('d', d);

if (params.get('kind') === 'focus') {
  // Modo foco: liberar ou desligar fica na barra do Apollo (a página não consegue sozinha).
  document.body.classList.add('focus');
  icon('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2');
  document.querySelector('h1').textContent = 'Hora de focar';
  const until = Number(params.get('until'));
  const when = until > 0 ? ` até ${new Date(until).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '';
  document.getElementById('detail').textContent = `O modo foco está bloqueando este site${when}. Se precisar mesmo, use a barra acima para liberar por alguns minutos.`;
  document.getElementById('detail').classList.add('text');
  const back = document.getElementById('retry');
  back.textContent = 'Voltar';
  back.onclick = () => { if (history.length > 1) history.back(); else location.href = 'apollo://home/'; };
} else if (params.get('kind') === 'danger') {
  // Site de golpe ou vírus (listas públicas). "Continuar" abre o site (o Apollo libera esse site
  // só nesta aba, e só porque o aviso está aberto).
  const phishing = params.get('threat') === 'phishing';
  document.body.classList.add('danger');
  icon('M12 3l9 16H3zM12 10v4M12 17h.01');
  document.querySelector('h1').textContent = phishing ? 'Este site pode ser um golpe' : 'Este site pode ter vírus';
  document.getElementById('detail').textContent = phishing
    ? 'Ele aparece numa lista pública de sites de golpe (phishing): páginas que imitam bancos, lojas ou logins para roubar senhas, '
      + 'cartões e códigos. Não digite nada nele.'
    : 'Ele aparece numa lista pública de sites que espalham vírus e programas maliciosos. Abrir ou baixar algo dele pode '
      + 'danificar o computador ou roubar seus dados.';
  document.getElementById('detail').classList.add('text');
  const back = document.getElementById('retry');
  back.textContent = 'Voltar para um lugar seguro';
  back.onclick = () => { if (history.length > 1) history.back(); else location.href = 'apollo://home/'; };
  const go = document.getElementById('continue');
  go.textContent = 'Entendo o risco, continuar';
  go.hidden = false;
  // O Apollo intercepta este endereço e abre o site (só com este aviso aberto).
  go.onclick = () => { if (/^https?:\/\//i.test(url)) location.href = `apollo://error/continue?${new URLSearchParams({ url })}`; };
} else if (params.get('kind') === 'https') {
  // Só HTTPS: o site não tem versão segura. "Continuar" abre o http:// (o Apollo libera esse
  // endereço só nesta aba, e só porque o aviso está aberto).
  document.body.classList.add('https');
  icon('M7 11V7a5 5 0 0 1 9.6-2M5 11h14v10H5zM12 15v2');
  document.querySelector('h1').textContent = 'Este site não oferece conexão segura';
  document.getElementById('detail').textContent =
    'O Apollo tentou abrir a versão segura (HTTPS), mas o site não respondeu por ela. Sem HTTPS, '
    + 'quem estiver na mesma rede pode ver ou alterar o que você envia e recebe — evite digitar senhas.';
  document.getElementById('detail').classList.add('text');
  const retry = document.getElementById('retry');
  retry.textContent = 'Voltar';
  retry.onclick = () => { if (history.length > 1) history.back(); else location.href = 'apollo://home/'; };
  const go = document.getElementById('continue');
  go.hidden = false;
  go.onclick = () => { if (/^http:\/\//i.test(url)) location.href = url; };
} else {
  document.getElementById('detail').textContent = `${params.get('desc') || 'Erro desconhecido'} (${params.get('code') || '?'})`;
  document.getElementById('retry').onclick = () => {
    // Só tenta de novo endereços web; nada de javascript:, file: etc.
    if (/^https?:\/\//i.test(url)) location.href = url;
  };
}
