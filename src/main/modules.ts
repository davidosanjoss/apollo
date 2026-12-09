// Módulos do navegador que podem ser ligados/desligados (Configurações → Módulos).
// Anúncios/rastreadores/cookies/limpeza de links não estão aqui: já têm as camadas
// de privacidade (global → workspace → site → aba).
import type { ModuleId } from '../shared/types';

export interface ModuleDef { id: ModuleId; name: string; description: string }

export const MODULES: ModuleDef[] = [
  { id: 'gpc', name: 'Global Privacy Control', description: 'Envia o sinal "não venda/compartilhe meus dados" (Sec-GPC) a todos os sites.' },
  { id: 'safeBrowsing', name: 'Aviso de sites perigosos', description: 'Avisa antes de abrir sites de golpe (phishing) e de vírus, pelas listas públicas que o uBlock Origin usa. As listas são baixadas inteiras a cada 12 h: nenhum endereço visitado sai do computador.' },
  { id: 'cosmetics', name: 'Filtros cosméticos e scriptlets', description: 'Esconde espaços de anúncio e bloqueia anúncios dentro de sites como o YouTube.' },
  { id: 'vaultSave', name: 'Oferecer salvar senhas', description: 'Ao fazer login num site, pergunta se quer salvar/atualizar no Bitwarden.' },
  { id: 'hibernation', name: 'Hibernação automática', description: 'Libera a memória de abas paradas (as regras de cada workspace continuam valendo).' },
  { id: 'freezing', name: 'Congelar abas paradas', description: 'Pausa o JavaScript das abas fora da tela há 5 minutos (economiza processador e bateria). A página fica na memória e volta na hora, sem recarregar. Abas tocando som, com notificações liberadas ou marcadas como sempre ativas nunca congelam.' },
  { id: 'customizations', name: 'Personalizações', description: 'Aplica o seu CSS e JavaScript nos sites escolhidos.' },
];

/** Estado salvo (ids ausentes = ligado). */
export function parseModules(json: string | null): Record<ModuleId, boolean> {
  let saved: Record<string, unknown> = {};
  try { saved = JSON.parse(json ?? '{}') ?? {}; } catch { /* padrão */ }
  return Object.fromEntries(MODULES.map((m) => [m.id, saved[m.id] !== false])) as Record<ModuleId, boolean>;
}
