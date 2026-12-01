'use strict';
const params = new URLSearchParams(location.search);
const url = params.get('url') || '';
let host = url;
try { host = new URL(url).host || url; } catch { /* mantém o texto */ }
document.getElementById('host').textContent = host;

if (params.get('kind') === 'https') {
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
