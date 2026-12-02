'use strict';
const params = new URLSearchParams(location.search);
const url = params.get('url') || '';
let host = url;
try { host = new URL(url).host || url; } catch { /* mantém o texto */ }
document.getElementById('host').textContent = host;

if (params.get('kind') === 'focus') {
  // Modo foco: liberar ou desligar fica na barra do Apollo (a página não consegue sozinha).
  document.title = 'Modo foco';
  document.body.classList.add('focus');
  document.querySelector('h1').textContent = 'Hora de focar';
  const until = Number(params.get('until'));
  const when = until > 0 ? ` até ${new Date(until).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '';
  document.getElementById('detail').textContent = `O modo foco está bloqueando este site${when}. Se precisar mesmo, use a barra acima para liberar por alguns minutos.`;
  document.getElementById('detail').classList.add('text');
  const back = document.getElementById('retry');
  back.textContent = 'Voltar';
  back.onclick = () => { if (history.length > 1) history.back(); else location.href = 'apollo://home/'; };
} else if (params.get('kind') === 'https') {
  // Só HTTPS: o site não tem versão segura. "Continuar" abre o http:// (o Apollo libera esse
  // endereço só nesta aba, e só porque o aviso está aberto).
  document.title = 'Site sem conexão segura';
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
