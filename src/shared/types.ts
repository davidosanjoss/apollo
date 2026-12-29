// Contrato entre a UI (renderer, sem privilégios) e o processo principal.
// A UI só recebe snapshots de estado e envia comandos; quem decide é o main.

import type { FocusSettings } from '../main/focus';

export interface WorkspaceInfo {
  id: string;
  name: string;
  color: string;
  home: string;
  /** Minutos sem uso para hibernar abas (0 = nunca, -1 = ao sair da aba). */
  hibernateAfterMin: number;
  /** Quando o workspace não está na tela (null = mesma regra, -1 = ao sair dele). */
  hiddenHibernateMin: number | null;
  /** Ícone na barra lateral (emoji); null = primeira letra do nome. */
  icon: string | null;
  /** Padrões do workspace (null = segue o global). */
  privacy: Record<PrivacyFeature, boolean | null>;
  /** Sessão só em memória; some ao fechar o Apollo. */
  temporary: boolean;
  /** O espaço Anônimo das abas anônimas (temporário; some ao fechar a última aba). */
  incognito: boolean;
  /** Proxy do workspace (null = o do sistema, como antes). A senha nunca vem para a UI. */
  proxy: (ProxySettings & { hasPassword: boolean }) | null;
}

/** Tradução local da página (Bergamot, no computador). */
export interface TranslateInfo {
  from: string;
  fromName: string;
  to: string;
  toName: string;
  status: 'idle' | 'downloading' | 'translating' | 'translated' | 'error';
  /** A baixar antes de traduzir (MB; 0 = modelos já no computador). */
  downloadMb: number;
  error: string | null;
}

/** Item da lista "Ler depois" (separada dos favoritos; por workspace). */
export interface SiteNote {
  /** Domínio registrável (ex.: ufpe.br): a nota vale para todas as páginas do site. */
  site: string;
  text: string;
  updatedAt: number;
}

/** Limite de uma nota (caracteres). */
export const NOTE_MAX = 20_000;

export interface ReadingItem {
  id: string;
  url: string;
  title: string;
  addedAt: number;
  /** Quando foi aberto pela lista (null = ainda não lido). */
  readAt: number | null;
  /** Cópia offline guardada em (null = sem cópia). */
  offlineAt: number | null;
}

/** Proxy por workspace: "direct" = sem proxy; os outros, um servidor fixo. */
export type ProxyScheme = 'direct' | 'http' | 'https' | 'socks5';
export interface ProxySettings {
  scheme: ProxyScheme;
  host: string;
  port: number;
  /** Endereços que não passam pelo proxy (separados por vírgula: "*.empresa.com, 10.0.0.0/8"). */
  bypass: string;
  username: string;
}

/** Site instalado como aplicativo (Configurações → Aplicativos). */
export interface WebAppInfo { id: string; name: string; url: string; workspaceId: string }

/** Prévia de link aberta (por cima da página). */
export interface PreviewInfo { url: string; title: string; loading: boolean }

/** Login no relatório de saúde das senhas (nunca a senha). */
export interface PasswordHealthItem { id: string; name: string; username: string | null; url: string | null }

/** Saúde das senhas (Configurações → Bitwarden). */
export interface PasswordHealthReport {
  status: 'checking' | 'done' | 'error';
  checkedAt: number;
  /** Logins com senha conferidos. */
  total: number;
  weak: PasswordHealthItem[];
  /** Grupos de logins com a mesma senha. */
  reused: PasswordHealthItem[][];
  /** Vazadas, com quantas vezes a senha aparece em vazamentos. */
  breached: (PasswordHealthItem & { count: number })[];
  breachCheck: 'skipped' | 'done' | 'error';
  /** Consultando os vazamentos: senhas conferidas / total. */
  progress: { done: number; total: number } | null;
}

/** Resultado do "Testar" do proxy (o IP e o país com que os sites veem você). */
export interface ProxyTestInfo {
  workspaceId: string;
  status: 'testing' | 'ok' | 'error';
  ip: string | null;
  country: string | null;
  error: string | null;
}

/** Opções de "hibernar abas inativas após" (minutos; 0 = nunca). */
/** Hibernar abas paradas após (min): 0 = nunca, -1 = ao sair da aba. */
export const HIBERNATE_OPTIONS_MIN = [-1, 0, 5, 15, 30, 60, 120, 240] as const;
/** Workspace fora da tela (min): null = mesma regra, -1 = ao sair do workspace. */
export const HIDDEN_HIBERNATE_OPTIONS_MIN = [null, -1, 5, 10, 30, 60] as const;
/** Painel fechado (min): null = sempre ativo, 0 = ao fechar. */
export const PANEL_HIBERNATE_OPTIONS_MIN = [null, 0, 30, 120, 480] as const;

export interface TabInfo {
  id: string;
  title: string;
  url: string;
  favicon: string | null;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  /** Ainda sem página carregada (será carregada ao ativar). Página inicial nunca conta como "dormindo". */
  dormant: boolean;
  /** Tem página (processo) carregada. Página inicial sem página = desenhada pela própria interface. */
  live: boolean;
  pinned: boolean;
  /** Nunca hiberna. */
  keepAwake: boolean;
  groupId: string | null;
  /** Tocando som agora. */
  audible: boolean;
  /** Som da aba desligado pelo usuário. */
  muted: boolean;
  /** A página está numa mini janela (sempre por cima). */
  mini: boolean;
}

export interface GroupInfo {
  id: string;
  name: string;
  color: string;
  collapsed: boolean;
  /** Salvo no workspace: ao fechar, fica na barra lateral para reabrir. */
  saved: boolean;
}

/** Grupo salvo no workspace (barra lateral): aberto ou fechado, com quantas abas guarda. */
export interface SavedGroupInfo {
  id: string;
  name: string;
  color: string;
  count: number;
  /** Já está aberto como grupo na faixa de abas (o clique só leva até ele). */
  open: boolean;
}

/** Cores de grupo (as mesmas ideias de Chrome/Opera). */
export const GROUP_COLORS = ['#8a8f98', '#4c8bf5', '#e5534b', '#e3b341', '#3fb950', '#db61a2', '#a371f7', '#39c5cf', '#f0883e'] as const;

export type PermissionKind =
  | 'media-video'
  | 'media-audio'
  | 'geolocation'
  | 'notifications'
  | 'clipboard-read'
  | 'display-capture'
  | 'midi'
  | 'open-external'
  | 'storage-access';

export type PermissionDecision = 'allow' | 'deny';

export interface PermissionPrompt {
  id: string;
  /** Pedido de uma aba ou de um painel lateral (um dos dois). */
  tabId: string | null;
  panelId: string | null;
  origin: string;
  kinds: PermissionKind[];
}

export interface SitePermissions {
  origin: string;
  entries: { kind: PermissionKind; decision: PermissionDecision | null }[];
}

export type UpdateStatus =
  | { stage: 'available'; version: string }
  | { stage: 'downloading'; percent: number }
  | { stage: 'downloaded'; version: string }
  | { stage: 'error' };

export interface SyncInfo {
  status: 'off' | 'connecting' | 'syncing' | 'ok' | 'error';
  provider: 'google' | 'onedrive' | null;
  lastSync: number | null;
  error: string | null;
  /** Há chaveiro do sistema: a conexão fica lembrada entre reinícios. */
  remembered: boolean;
}

export interface UpdateNotice {
  /** available = versão nova; whats-new = acabou de atualizar (mostra uma vez). */
  kind: 'available' | 'whats-new';
  version: string;
  notes: import('./release-notes').NoteBlock[];
  /** Página da release (oficial). */
  url: string;
  /** Esta instalação baixa e instala sozinha (senão: abrir a página de download). */
  canInstall: boolean;
  /** Instalado por um gerenciador de pacotes (AUR): atualizar por ele. */
  managedBy?: 'aur' | null;
}

export interface UpdateAbout {
  version: string;
  latest: string | null;
  checking: boolean;
  checked: number | null;
  failed: boolean;
  /** false no desenvolvimento (sem verificação). */
  enabled: boolean;
}

export interface MemoryTab {
  id: string;
  workspaceId: string;
  title: string;
  favicon: string | null;
  /** null = sem página carregada (hibernada, ou página inicial desenhada pela interface). */
  mb: number | null;
  home: boolean;
  visible: boolean;
  keepAwake: boolean;
  playing: boolean;
}

/** Só existe enquanto o monitor de memória está aberto (fechado = custo zero). */
export interface MemoryReport {
  totalMb: number;
  /** Navegador, GPU, rede etc. */
  otherMb: number;
  /** 0 = sem limite. */
  limitMb: number;
  tabs: MemoryTab[];
}

// ------------------------------------------------------------ folhas por cima da página
// Janela da chave (Bitwarden), proteção e permissões do site, monitor de memória: views próprias, por cima da página, desenhadas
// por src/pages/sheet a partir deste modelo. Cada clique volta como uma `key`; quem sabe o que fazer
// com ela é o processo principal (a página da folha nunca manda comandos).

export interface SheetAction { key: string; label: string; enabled?: boolean; primary?: boolean; danger?: boolean }
export interface SheetRow {
  key: string;
  name: string;
  sub?: string;
  /** Quadradinho com letra e cor (logins) ou bolinha de cor (workspace da aba). */
  mark?: { text: string; color: string };
  dot?: string;
  tag?: string;
  value?: string;
  dim?: boolean;
  /** Clique na linha. */
  open?: string;
  button?: SheetAction;
  /** Outras ações, num "⋯" que abre embaixo da linha. */
  more?: SheetAction[];
  /** Só aparece ao buscar (ex.: logins de outros sites). */
  searchOnly?: boolean;
  /** Interruptor no fim da linha (proteções do site); a key é o que acontece ao virar. */
  toggle?: { key: string; on: boolean; enabled: boolean };
  /** Botões lado a lado, um marcado (permissões: padrão / permitir / bloquear). */
  choice?: { key: string; label: string; on: boolean; tone?: 'ok' | 'no' }[];
}
export interface SheetModel {
  title: string;
  sub?: string;
  badge?: 'shield' | 'sliders';
  head?: SheetAction;
  close?: string;
  select?: { label: string; title?: string; value: string; options: { value: string; label: string }[] };
  total?: { big: string; rest: string; over: boolean; meter: number | null };
  search?: string;
  sections: { title?: string; rows: SheetRow[] }[];
  empty?: string;
  footer?: [string, string];
}

/** Opções do limite de memória do Apollo (MB; 0 = sem limite). */
export const MEMORY_LIMIT_OPTIONS_MB = [0, 1024, 2048, 3072, 4096, 6144, 8192] as const;

// ------------------------------------------------------------ privacidade

export type PrivacyFeature = 'ads' | 'trackers' | 'thirdPartyCookies' | 'urlCleaning' | 'httpsOnly' | 'fingerprinting' | 'clearOnClose';
export type PrivacyToggles = Record<PrivacyFeature, boolean>;
/** Camada de onde veio a decisão (default = padrão do Apollo). */
export type PrivacyLevel = 'tab' | 'site' | 'workspace' | 'global' | 'default';

export const PRIVACY_LABELS: Record<PrivacyFeature, string> = {
  ads: 'Bloquear anúncios',
  trackers: 'Bloquear rastreadores',
  thirdPartyCookies: 'Bloquear cookies de terceiros',
  urlCleaning: 'Limpar rastreio dos links',
  httpsOnly: 'Só conexões seguras (HTTPS)',
  fingerprinting: 'Proteção contra impressão digital',
  clearOnClose: 'Apagar dados do site ao fechar',
};

/** Proteção do site da aba ativa (painel ⚙). */
export interface SitePrivacy {
  site: string;
  toggles: PrivacyToggles;
  source: Record<PrivacyFeature, PrivacyLevel>;
  /** Regras salvas para este site neste workspace (null = segue o workspace). */
  siteRules: Record<PrivacyFeature, boolean | null>;
  /** Proteção pausada só nesta aba (até fechar). */
  tabPaused: boolean;
  blocked: { ads: number; trackers: number };
}

/** Estado do cofre do Bitwarden (nunca contém segredos). */
export interface VaultStatusInfo {
  status: 'disconnected' | 'locked' | 'unlocked';
  email: string | null;
  server: string | null;
  count: number;
  lastSync: number | null;
  lockAfterMin: number;
  busy: boolean;
  error: string | null;
  /** Há chaveiro do sistema: dá para lembrar a conexão entre reinícios. */
  canRemember: boolean;
}

export type DnsMode = 'secure' | 'automatic' | 'off';

export type SpellcheckMode = 'pt-en' | 'pt' | 'off';

export interface SettingsInfo {
  dns: { mode: DnsMode; dohUrl: string | null; provider: string | null };
  dnsTest: { status: 'idle' | 'testing' | 'ok' | 'fail'; ms?: number; error?: string };
  /** Camada global de privacidade (null = padrão do Apollo). */
  privacy: Record<PrivacyFeature, boolean | null>;
  spellcheck: SpellcheckMode;
  /** Perguntar onde salvar cada download (senão: pasta Downloads, nome único). */
  downloadAsk: boolean;
  /** Dias que a lista de downloads fica guardada (0 = só nesta sessão). */
  downloadKeepDays: number;
  /** Vídeo flutuante automático ao trocar de aba com um vídeo tocando. */
  autoPip: boolean;
  /** Vídeo flutuante sempre por cima das outras janelas (KDE Wayland: via KWin). */
  pipOnTop: boolean;
  /** Login do Google: identificar como Firefox em accounts.google.com (compatibilidade). */
  googleCompat: boolean;
  /** O Apollo é o navegador padrão do sistema (null = não dá para saber, ex.: Windows). */
  defaultBrowser: boolean | null;
  /** Senhas: logins sem regra própria valem no subdomínio exato (host) ou no domínio base. */
  vaultMatch: 'host' | 'domain';
  sync: SyncInfo;
  /** Guardar histórico de visitas (nunca nos workspaces temporários). */
  historyOn: boolean;
  /** Sugestões de pesquisa (Google) ao digitar na barra de endereço. */
  searchSuggest: boolean;
  /** Mostrar a barra de favoritos (Ctrl+Shift+B). */
  bookmarkBar: boolean;
  /** Tema do Apollo (Configurações → Aparência). */
  appearance: import('./appearance').Appearance;
  /** Tradução local: idioma para o qual as páginas são traduzidas e espaço dos modelos baixados. */
  translateTo: string;
  translateLanguages: { code: string; name: string }[];
  translateModelsMb: number;
  /** Painel de IA: provedores (a chave nunca vem para a UI) e se há chaveiro para guardá-las. */
  /** Ler depois: guardar cópia offline (MHTML) de cada página da lista; espaço usado. */
  readingOffline: { on: boolean; mb: number };
  /** Gestos do mouse (botão direito + arrastar). */
  gestures: boolean;
  /** Modo foco: sites, horário e workspaces. */
  focus: FocusSettings;
  /** Leitura em voz alta (Piper): voz ('auto' = pelo idioma da página), velocidade padrão, vozes e espaço usado. */
  speech: { voice: string; rate: number; voices: { id: string; name: string; lang: string; license: string; downloaded: boolean }[]; mb: number };
  ai: { providers: { id: import('./ai').AiProvider; name: string; hasKey: boolean; models: number; error: string | null; checking: boolean }[]; keyring: boolean };
}

export interface UiState {
  workspaces: WorkspaceInfo[];
  activeWorkspaceId: string;
  tabs: TabInfo[];
  groups: GroupInfo[];
  savedGroups: SavedGroupInfo[];
  activeTabId: string | null;
  permissionPrompt: PermissionPrompt | null;
  /** Permissões do site da aba ativa (para o painel ao lado da barra de endereço). */
  sitePermissions: SitePermissions | null;
  sitePrivacy: SitePrivacy | null;
  update: UpdateStatus | null;
  /** Janela de versão nova / novidades (null = nada a mostrar). */
  updateNotice: UpdateNotice | null;
  updateAbout: UpdateAbout;
  memory: MemoryReport | null;
  settings: SettingsInfo;
  vault: VaultStatusInfo;
  /** Logins do Bitwarden para o site da aba ativa (null = página não é web ou cofre desconectado). */
  vaultSite: { status: 'locked' | 'unlocked'; count: number } | null;
  /** Barra "salvar/atualizar senha" para a aba ativa (a senha nunca vem para a UI). */
  savePrompt: { id: string; site: string; username: string | null; mode: 'save' | 'update' | 'locked' } | null;
  generator: { length: number; symbols: boolean };
  /** Abas de todos os workspaces, só enquanto a paleta está aberta (fechada = custo zero). */
  paletteTabs: { id: string; title: string; url: string; workspaceId: string }[] | null;
  /** Histórico do workspace que casa com o que foi digitado na paleta (null = paleta fechada ou vazia). */
  paletteHistory: { url: string; title: string }[] | null;
  /** Sugestões da barra de endereço para o texto digitado (null = barra sem sugestões). */
  addressSuggest: { text: string; items: import('./suggest').Suggestion[]; inline: import('./suggest').InlineCompletion | null } | null;
  panels: PanelInfo[];
  /** Painel aberto (só um por vez). */
  activePanelId: string | null;
  modules: ModuleInfo[];
  customizations: CustomizationInfo[];
  /** Pedido de compartilhar tela aguardando a escolha do usuário. */
  screenPicker: ScreenPickerInfo | null;
  /** Pedido de passkey (entrar ou criar) da aba ativa, à espera da escolha. */
  passkeyPrompt: PasskeyPromptInfo | null;
  totpSetup: TotpSetupInfo | null;
  /** Resultado do "Testar" do proxy (diálogo do workspace). */
  proxyTest: ProxyTestInfo | null;
  passwordHealth: PasswordHealthReport | null;
  /** Elementos escondidos no site da aba ativa (null = não é um site). */
  hiddenElements: number | null;
  preview: PreviewInfo | null;
  webApps: WebAppInfo[];
  /** Ler depois: lista do workspace ativo (não lidos primeiro, mais novos no topo). */
  readingList: ReadingItem[];
  /** A página da aba ativa está na lista "Ler depois". */
  readingSaved: boolean;
  /** Modo escuro forçado no site da aba ativa (null = página que não é site). */
  darkSite: { site: string; on: boolean } | null;
  /** QR code do endereço da aba ativa (diálogo aberto), em SVG. */
  qr: { url: string; svg: string } | null;
  /** Tradução da página da aba ativa (null = mesma língua ou idioma sem modelo). */
  translate: TranslateInfo | null;
  /** Favoritos e pastas do workspace ativo, em ordem (cada nível pela posição). */
  bookmarks: BookmarkInfo[];
  /** Importar favoritos: navegadores encontrados (null = ainda não procurou) e o último resultado. */
  importSources: { id: string; label: string; count: number }[] | null;
  importResult: { label: string; count: number; error?: string } | null;
  /** Janela de histórico aberta (null = fechada). */
  historyView: HistoryViewInfo | null;
  /** Favorito da página da aba ativa (estrela acesa), ou null. */
  activeBookmarkId: string | null;
  /** Tela cheia: 'window' = F11 (interface escondida); 'page' = a página pediu (vídeo). */
  fullscreen: 'window' | 'page' | null;
  /** Tela dividida do workspace ativo (a = esquerda, b = direita), ou null. */
  /** Tela dividida do workspace: 2 a 4 abas, em colunas ou em grade (ver src/main/split.ts). */
  split: { tabs: string[]; ratio: number; rowRatio: number; layout: 'columns' | 'grid' } | null;
  /** Modo leitura da aba ativa: available = parece um artigo; active = em leitura. */
  reader: { available: boolean; active: boolean; style: import('../reader/template').ReaderStyle };
  /** Vídeo flutuante na aba ativa: available = tem vídeo; active = está flutuando. */
  pip: { available: boolean; active: boolean };
  /** Zoom da aba ativa, em % (100 = padrão). */
  zoom: number;
  /** Downloads desta sessão do Apollo (mais recente primeiro). */
  downloads: DownloadInfo[];
  /** Busca na página (Ctrl+F) da aba ativa: resultado atual / total. */
  find: { text: string; active: number; matches: number } | null;
  /** Painel de IA aberto (no espaço dos painéis laterais), a largura dele e os assistentes da barra
   * de cima: o site oficial (assinatura) de cada um ou a conversa com chave de API. */
  ai: {
    open: boolean;
    width: number;
    assistant: import('../main/ai/sites').AiAssistant;
    assistants: { id: import('../main/ai/sites').AiAssistant; name: string; loaded: boolean }[];
    loading: boolean;
    notice: string | null;
  };
  /** Captura de página aberta (a imagem chega pelo evento 'capture-image'). */
  capture: CaptureInfo | null;
  /** Notas por site: painel aberto; site da aba ativa (null = página sem site) e a nota dele;
   * com o painel aberto, as outras notas do workspace. hasNote acende o botão. */
  notes: { open: boolean; width: number; site: string | null; note: SiteNote | null; hasNote: boolean; others: SiteNote[] };
  /** Modo foco agora; blockedSite: a aba ativa mostra o aviso de bloqueio deste site. */
  focus: { active: boolean; until: number | null; reason: 'manual' | 'schedule' | null; blockedSite: string | null };
  /** A aba ativa mostra a cópia offline do "Ler depois" (sem internet). */
  offlineCopy: { savedAt: number } | null;
  /** Leitura em voz alta em andamento (de qualquer aba do workspace); null = parada. */
  speech: SpeechInfo | null;
}

export interface SpeechInfo {
  /** Identifica a leitura (os áudios e os avisos de "acabou de tocar" levam o mesmo id). */
  id: number;
  status: 'downloading' | 'loading' | 'playing' | 'paused' | 'error';
  tabId: string;
  title: string;
  /** Trecho atual (0…total-1). */
  index: number;
  total: number;
  sentence: string;
  voice: string;
  rate: number;
  /** Baixando a voz: quanto (MB). */
  downloadMb: number;
  error: string | null;
}

/** Altura de cada linha da barra no topo do painel de IA (px): assistentes; e, nos sites, as ações. */
export const AI_BAR_ROW = 44;
/** Painel de IA como cartão (como no protótipo): margem em volta e borda de 1px; a página fica dentro. */
export const AI_CARD_PAD = 8;
export const AI_CARD_RADIUS = 12;

/** Velocidades oferecidas na leitura em voz alta. */
export const SPEECH_RATES = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;

export interface CaptureInfo {
  mode: 'visible' | 'full';
  /** Tamanho da imagem, em pixels. */
  width: number;
  height: number;
  busy: boolean;
  /** Aviso (ex.: página inteira cortada por ser longa demais) ou erro. */
  notice: string | null;
  /** Arquivo salvo (para "mostrar na pasta"). */
  savedPath: string | null;
}

export interface CaptureRect { x: number; y: number; width: number; height: number }

export interface DownloadInfo {
  id: string;
  filename: string;
  url: string;
  state: 'progressing' | 'paused' | 'completed' | 'cancelled' | 'interrupted';
  received: number;
  /** 0 = tamanho desconhecido. */
  total: number;
  startedAt: number;
}

/** Por quantos dias a lista de downloads fica guardada (0 = só enquanto o Apollo está aberto). */
export const DOWNLOAD_KEEP_DAYS = [0, 1, 7, 30, 90] as const;
export const DEFAULT_DOWNLOAD_KEEP_DAYS = 7;

/** `folder`: abre a pasta onde o arquivo está sendo salvo (botão de progresso da barra de cima). */
export type DownloadAction = 'pause' | 'resume' | 'cancel' | 'open' | 'show' | 'folder' | 'remove';

export interface BookmarkInfo {
  id: string;
  title: string;
  /** '' nas pastas. */
  url: string;
  favicon: string | null;
  /** Pasta onde está (null = na barra de favoritos). */
  parentId: string | null;
  folder: boolean;
}

export interface HistoryViewInfo {
  query: string;
  entries: { url: string; title: string; lastVisit: number }[];
  /** Abas abertas nos outros aparelhos (sincronização ligada), o mais recente primeiro. */
  devices: { id: string; name: string; kind: 'desktop' | 'android'; updatedAt: number; tabs: { title: string; url: string }[] }[];
}

export interface ScreenSource {
  id: string;
  name: string;
  /** system = seletor do próprio sistema (Wayland: tela ou janela). */
  kind: 'screen' | 'window' | 'tab' | 'system';
  /** Miniatura (data: URL) ou null. */
  thumbnail: string | null;
}

/** Passkey: o site pediu para entrar com uma, ou para criar uma (salva no Bitwarden). */
export interface PasskeyPromptInfo {
  id: string;
  kind: 'get' | 'create';
  /** Site (rpId) da passkey. */
  site: string;
  vault: 'disconnected' | 'locked' | 'unlocked';
  /** get: as passkeys do site; create: onde salvar ('new' = login novo). */
  options: { id: string; label: string; detail: string | null; replaces: boolean }[];
  /** Opção que a janela já abre marcada (o botão de confirmar nunca começa desativado à toa). */
  selected: string | null;
  /** create: usuário que o site informou. */
  userName: string | null;
  /** Windows: dá para usar o Windows Hello / chave de segurança no lugar. */
  canFallback: boolean;
  /** Aviso no lugar da escolha (ex.: nenhuma passkey para o site). */
  message: string | null;
  busy: boolean;
  error: string | null;
}

export interface ScreenPickerInfo {
  id: string;
  origin: string;
  audioRequested: boolean;
  /** Áudio do sistema (loopback) só existe no Windows; áudio de aba em qualquer sistema. */
  systemAudio: boolean;
  sources: ScreenSource[];
}

export interface PanelInfo {
  id: string;
  workspaceId: string;
  url: string;
  title: string;
  favicon: string | null;
  width: number;
  mobile: boolean;
  /** Já carregado (continua vivo mesmo fechado, para mensagens chegarem). */
  loaded: boolean;
  /** Hibernar quando fechado: null = sempre ativo, 0 = ao fechar, N min. */
  hibernateMin: number | null;
}

export type ModuleId = 'gpc' | 'safeBrowsing' | 'cosmetics' | 'vaultSave' | 'hibernation' | 'freezing' | 'customizations';

export interface ModuleInfo { id: ModuleId; name: string; description: string; enabled: boolean }

export interface CustomizationInfo { id: string; name: string; sites: string; css: string; js: string; enabled: boolean }

/** Largura do painel (px): ajustada arrastando a borda; salva por painel. */
export const PANEL_MIN_WIDTH = 260;
export const PANEL_MAX_WIDTH = 1600;
export const PANEL_DEFAULT_WIDTH = 420;

/** Sugestões para o diálogo de novo painel. */
export const PANEL_SUGGESTIONS: { name: string; url: string; mobile?: boolean }[] = [
  { name: 'WhatsApp', url: 'https://web.whatsapp.com/' },
  { name: 'Telegram', url: 'https://web.telegram.org/' },
  { name: 'Teams', url: 'https://teams.microsoft.com/' },
  { name: 'Outlook Calendário', url: 'https://outlook.office.com/calendar/' },
  { name: 'Google Agenda', url: 'https://calendar.google.com/' },
  { name: 'Spotify', url: 'https://open.spotify.com/' },
];

/** Tamanhos oferecidos pelo gerador de senhas. */
export const GENERATOR_LENGTHS = [12, 16, 20, 24, 32, 48, 64] as const;

/** Linha de um menu por cima da página (src/main/popover.ts). `toggle`: tem interruptor (ligado ou não). */
export interface PopoverItem {
  id: string;
  label: string;
  hint?: string;
  tooltip?: string;
  icon?: { kind: 'svg'; d: string } | { kind: 'img'; src: string } | { kind: 'mark'; text: string; color: string };
  toggle?: boolean;
  /** Menus de contexto: linha divisória, item desativado, marcado (✓) e item que abre um submenu. */
  separator?: boolean;
  disabled?: boolean;
  checked?: boolean;
  submenu?: boolean;
}

export type UiCommand =
  /** `end`: no fim da barra e fora de qualquer grupo (botão +). */
  | { type: 'tab:new'; url?: string; end?: boolean }
  /** Aba anônima (Ctrl+Shift+N): no espaço Anônimo, que some ao fechar a última. */
  | { type: 'incognito:new'; url?: string }
  /** Bolinhas da janela (sem a barra de título do sistema). */
  | { type: 'window:minimize' } | { type: 'window:maximize' } | { type: 'window:close' }
  | { type: 'tab:reopen' }
  | { type: 'tab:close'; tabId: string }
  | { type: 'tab:activate'; tabId: string }
  | { type: 'tab:navigate'; url: string }
  | { type: 'tab:back' }
  | { type: 'tab:forward' }
  | { type: 'tab:reload' }
  | { type: 'tab:focus' }
  /** Arrastar: índice final e grupo de destino (null = sem grupo; ausente = mantém). */
  | { type: 'tab:move'; tabId: string; index: number; groupId?: string | null }
  | { type: 'tab:pin'; tabId: string; pinned: boolean }
  | { type: 'tab:keep-awake'; tabId: string; keepAwake: boolean }
  | { type: 'tab:duplicate'; tabId: string }
  | { type: 'tab:hibernate'; tabId: string }
  /** Mostra a aba, trocando de workspace se preciso (monitor de memória). */
  | { type: 'tab:reveal'; tabId: string }
  | { type: 'memory:toggle'; open: boolean }
  /** Regra de privacidade: site = site da aba ativa no workspace ativo; null = volta a herdar. */
  | { type: 'privacy:set'; scope: 'global' | 'workspace' | 'site'; feature: PrivacyFeature; enabled: boolean | null; workspaceId?: string }
  /** Pausa toda a proteção só na aba ativa, até ela fechar. */
  | { type: 'privacy:pause-tab'; paused: boolean }
  /** Volta o site da aba ativa ao padrão (remove todas as regras de proteção dele). */
  | { type: 'privacy:reset-site' }
  /** Menu nativo do escudo da barra de endereço em (x, y). */
  | { type: 'privacy:menu'; x: number; y: number }
  | { type: 'settings:dns'; mode: DnsMode; dohUrl: string | null }
  // Bitwarden. Segredos vão só neste sentido (UI → main) e nunca voltam no estado.
  | { type: 'vault:connect'; server: string; clientId: string; clientSecret: string; password: string }
  | { type: 'vault:unlock'; password: string }
  | { type: 'vault:lock' }
  | { type: 'vault:sync' }
  | { type: 'vault:disconnect' }
  | { type: 'vault:lock-after'; minutes: number }
  /** Menu da chave na barra de endereço (logins do site da aba ativa). */
  | { type: 'vault:menu'; x: number; y: number }
  | { type: 'vault:fill'; itemId: string }
  | { type: 'vault:copy'; itemId: string; what: 'username' | 'password' | 'totp' | 'card-number' | 'card-code' }
  | { type: 'vault:fill-card'; itemId: string }
  | { type: 'vault:fill-identity'; itemId: string }
  | { type: 'vault:open' }
  | { type: 'vault:autofill' }
  | { type: 'palette:toggle'; open: boolean }
  /** Texto digitado na paleta (para buscar no histórico). */
  | { type: 'palette:query'; text: string }
  /** Barra de endereço: texto digitado e onde fica a barra (para a lista de sugestões aparecer embaixo). */
  | { type: 'address:suggest'; text: string; x: number; y: number; width: number }
  /** Destaque da lista (-1 = nenhum), mudado pelas setas. */
  | { type: 'address:select'; index: number }
  | { type: 'address:close' }
  | { type: 'settings:history'; on: boolean }
  /** Sugestões de pesquisa do Google na barra de endereço. */
  | { type: 'settings:search-suggest'; on: boolean }
  /** Apaga o histórico de visitas de todos os workspaces. */
  | { type: 'history:clear' }
  | { type: 'panel:add'; url: string; workspaceId: string; mobile: boolean }
  | { type: 'panel:toggle'; panelId: string }
  | { type: 'panel:remove'; panelId: string }
  | { type: 'panel:set'; panelId: string; width?: number; mobile?: boolean; hibernateMin?: number | null }
  | { type: 'panel:hibernate'; panelId: string }
  | { type: 'panel:bounds'; x: number; y: number; width: number; height: number }
  | { type: 'panel:menu'; panelId: string; x: number; y: number }
  | { type: 'module:set'; moduleId: ModuleId; enabled: boolean }
  /** F11 / Ctrl+P / F12 a partir da interface (paleta). */
  | { type: 'view:fullscreen' }
  /** Sincronização: conectar (login no navegador do sistema), agora, cancelar, desconectar. */
  | { type: 'sync:connect'; provider: 'google' | 'onedrive'; clientId: string; clientSecret: string | null; passphrase: string }
  | { type: 'sync:now' }
  | { type: 'sync:cancel' }
  | { type: 'sync:disconnect' }
  /** Tela dividida: a aba ativa + `tabId` lado a lado. */
  | { type: 'split:open'; tabId: string }
  | { type: 'split:close' }
  | { type: 'split:swap' }
  | { type: 'split:ratio'; ratio?: number; rowRatio?: number }
  | { type: 'split:remove'; tabId: string }
  | { type: 'split:layout'; layout: 'columns' | 'grid' }
  /** Modo leitura da aba ativa: entra/sai. */
  | { type: 'reader:toggle' }
  | { type: 'reader:style'; style: import('../reader/template').ReaderStyle }
  /** Vídeo flutuante (picture-in-picture) da aba ativa: abre/fecha. */
  | { type: 'tab:pip' }
  | { type: 'settings:auto-pip'; on: boolean }
  | { type: 'settings:pip-on-top'; on: boolean }
  | { type: 'settings:google-compat'; on: boolean }
  /** Tornar o Apollo o navegador padrão do sistema. */
  | { type: 'default-browser:set' }
  | { type: 'settings:vault-match'; match: 0 | 1 }
  | { type: 'tab:print' }
  | { type: 'tab:devtools' }
  /** Zoom da aba ativa (guardado por site, em cada workspace). */
  | { type: 'zoom:set'; dir: 'in' | 'out' | 'reset' }
  | { type: 'download:action'; downloadId: string; action: DownloadAction }
  /** Tira da lista os downloads que já terminaram (os arquivos ficam). */
  | { type: 'download:clear' }
  | { type: 'settings:download-ask'; ask: boolean }
  | { type: 'settings:download-days'; days: number }
  /** Buscar na página da aba ativa (findNext = ir ao próximo/anterior do mesmo texto). */
  | { type: 'find:query'; text: string; forward: boolean; findNext: boolean }
  | { type: 'find:close' }
  /** Verificar versão agora (Configurações → Sobre). */
  | { type: 'update:check' }
  | { type: 'update:dismiss' }
  | { type: 'update:skip' }
  | { type: 'update:open-page' }
  /** Marca a página da aba ativa como favorita (no workspace dela). */
  | { type: 'bookmark:add' }
  /** Edita o favorito; parentId (se vier) move para o fim daquela pasta (null = barra). */
  | { type: 'bookmark:update'; bookmarkId: string; title: string; url: string; parentId?: string | null }
  | { type: 'bookmark:rename'; bookmarkId: string; title: string }
  | { type: 'bookmark:add-folder'; title: string; parentId: string | null }
  | { type: 'bookmark:remove'; bookmarkId: string }
  /** Move para a pasta (null = barra), na posição final `index` entre os filhos dela. */
  | { type: 'bookmark:move'; bookmarkId: string; parentId: string | null; index: number }
  /** Conteúdo de uma pasta como menu nativo (por cima da página); folderId null + from = sobra da barra. */
  | { type: 'bookmark:menu'; folderId: string | null; x: number; y: number; from?: number }
  /** Botão direito num favorito/pasta da barra (null = na barra vazia). */
  | { type: 'bookmark:context'; bookmarkId: string | null; x: number; y: number }
  | { type: 'settings:bookmark-bar'; show: boolean }
  | { type: 'settings:appearance'; appearance: import('./appearance').Appearance }
  /** Procurar navegadores instalados com favoritos / importar de um deles para um workspace. */
  | { type: 'import:scan' }
  | { type: 'import:bookmarks'; sourceId: string; workspaceId: string }
  /** Janela de histórico (abrir/fechar e o filtro digitado). */
  | { type: 'history:view'; open: boolean; query: string }
  | { type: 'history:delete'; url: string }
  /** Abrir o favorito: na aba ativa se ela estiver na página inicial, senão numa nova aba. */
  | { type: 'bookmark:open'; bookmarkId: string; newTab?: boolean }
  /** Escolha no seletor de compartilhar tela (sourceId null = cancelar). */
  | { type: 'screen:pick'; requestId: string; sourceId: string | null; audio: boolean }
  | { type: 'passkey:answer'; promptId: string; choice: string | null; fallback?: boolean }
  | { type: 'passkey:use'; optionId: string }
  | { type: 'vault:fill-totp'; itemId: string }
  | { type: 'vault:totp-codes'; open?: boolean }
  | { type: 'totp:scan' }
  | { type: 'totp:setup-answer'; setupId: string; target: string | null; secret?: string }
  /** Cria (sem id) ou edita uma personalização. */
  | { type: 'custom:save'; id?: string; name: string; sites: string; css: string; js: string; enabled: boolean }
  | { type: 'custom:delete'; id: string }
  | { type: 'vault:save-answer'; promptId: string; action: 'save' | 'dismiss' | 'never' }
  /** Gerar senha: preencher os campos de senha novos da página, ou copiar. */
  | { type: 'vault:generate'; fill: boolean }
  | { type: 'vault:generator'; length: number; symbols: boolean }
  | { type: 'settings:test-dns' }
  | { type: 'settings:spellcheck'; mode: SpellcheckMode }
  | { type: 'settings:memory-limit'; mb: number }
  | { type: 'tab:hibernate-others'; tabId: string }
  | { type: 'tab:mute'; tabId: string; muted: boolean }
  /** Silencia (ou devolve o som de) todas as abas de todos os workspaces. */
  | { type: 'tabs:mute-all'; muted: boolean }
  /** Fecha as cópias da mesma página no workspace atual (fica uma de cada). */
  | { type: 'tabs:close-duplicates' }
  /** Velocidade (0,25–3×) ou volume (1 = normal, até 5 = 500%) do vídeo da aba ativa. */
  | { type: 'video:rate'; rate: number }
  | { type: 'video:volume'; gain: number }
  /** Confere as senhas do cofre (fracas, repetidas; vazadas se `online`). */
  | { type: 'vault:health'; online: boolean }
  /** Seletor de elementos na aba ativa (clicar esconde) / mostrar de novo os escondidos do site. */
  | { type: 'page:pick-element' }
  | { type: 'page:unhide-elements' }
  /** Prévia de link: onde fica o miolo da moldura; fechar; levar para uma aba. */
  | { type: 'preview:bounds'; x: number; y: number; width: number; height: number }
  | { type: 'preview:close' }
  /** Instala o site da aba como aplicativo (janela própria + atalho no sistema); abre; remove. */
  | { type: 'app:install'; tabId: string }
  /** Leva a página da aba para uma mini janela sempre por cima (clicar na aba traz de volta). */
  | { type: 'tab:mini'; tabId: string }
  | { type: 'app:open'; appId: string }
  | { type: 'app:remove'; appId: string }
  | { type: 'preview:open-tab' }
  | { type: 'tab:close-others'; tabId: string }
  | { type: 'tab:close-right'; tabId: string }
  /** Abre o menu de contexto nativo da aba em (x, y) da janela. */
  | { type: 'tab:menu'; tabId: string; x: number; y: number }
  | { type: 'group:create'; tabId: string }
  | { type: 'group:add'; tabId: string; groupId: string | null }
  | { type: 'group:update'; groupId: string; name: string; color: string }
  | { type: 'group:collapse'; groupId: string; collapsed: boolean }
  | { type: 'group:ungroup'; groupId: string }
  | { type: 'group:close'; groupId: string }
  | { type: 'group:save'; groupId: string; saved: boolean }
  | { type: 'saved-group:open'; savedId: string }
  | { type: 'saved-group:forget'; savedId: string }
  | { type: 'saved-group:menu'; savedId: string; x: number; y: number }
  | { type: 'group:new-tab'; groupId: string }
  /** Arrastar o grupo: `index` na lista de abas sem as do grupo. */
  | { type: 'group:move'; groupId: string; index: number }
  | { type: 'group:menu'; groupId: string; x: number; y: number }
  | { type: 'workspace:switch'; workspaceId: string }
  | { type: 'workspace:create'; name: string; color: string; home: string; hibernateAfterMin?: number; hiddenHibernateMin?: number | null; temporary?: boolean; icon?: string | null }
  | { type: 'workspace:proxy'; workspaceId: string; proxy: ProxySettings | null; password?: string | null }
  | { type: 'workspace:proxy-test'; workspaceId: string }
  | { type: 'reading:toggle' }
  | { type: 'translate:page' }
  | { type: 'translate:restore' }
  | { type: 'translate:delete-models' }
  | { type: 'settings:translate-to'; lang: string }
  | { type: 'reading:open'; itemId: string }
  | { type: 'reading:remove'; itemId: string }
  | { type: 'reading:mark'; itemId: string; read: boolean }
  | { type: 'reading:open-offline'; itemId: string }
  | { type: 'reading:delete-offline' }
  | { type: 'settings:reading-offline'; on: boolean }
  | { type: 'settings:gestures'; on: boolean }
  | { type: 'focus:start'; minutes: number | null }
  | { type: 'focus:stop' }
  | { type: 'focus:allow' }
  | { type: 'focus:menu'; x: number; y: number }
  | { type: 'settings:focus'; settings: FocusSettings }
  /** Ler em voz alta a aba ativa (a seleção, se houver; senão o artigo ou a página). */
  | { type: 'speech:start' }
  | { type: 'speech:pause' }
  | { type: 'speech:resume' }
  | { type: 'speech:stop' }
  | { type: 'speech:skip'; delta: 1 | -1 }
  | { type: 'speech:rate'; rate: number }
  /** A UI terminou de tocar o trecho `index` da leitura `id`. */
  | { type: 'speech:played'; id: number; index: number }
  | { type: 'speech:show-tab' }
  | { type: 'speech:delete-voices' }
  | { type: 'settings:speech'; voice: string; rate: number }
  | { type: 'notes:toggle' }
  | { type: 'notes:save'; site: string; text: string }
  | { type: 'notes:width'; width: number }
  | { type: 'notes:open-site'; site: string }
  | { type: 'dark:toggle' }
  | { type: 'qr:show' }
  | { type: 'qr:close' }
  | { type: 'ai:toggle' }
  | { type: 'ai:assistant'; assistant: import('../main/ai/sites').AiAssistant }
  | { type: 'ai:new-chat' }
  | { type: 'ai:reload' }
  /** Põe o trecho selecionado na aba ativa no assistente. */
  | { type: 'ai:attach-selection' }
  /** Leva o texto escrito no assistente ativo para outro. */
  | { type: 'ai:send-to'; assistant: import('../main/ai/sites').AiAssistant }
  | { type: 'ai:dismiss' }
  /** Menu "Levar para…" (os outros assistentes). */
  | { type: 'ai:send-to-menu'; x: number; y: number }
  | { type: 'settings:ai-assistants'; assistants: import('../main/ai/sites').AiAssistant[] }
  /** Anexa o texto da página ativa no painel de IA (e abre o painel). */
  | { type: 'ai:attach-page' }
  | { type: 'ai:width'; width: number }
  | { type: 'ai:set-key'; provider: import('./ai').AiProvider; key: string | null }
  | { type: 'capture:start'; forAi?: boolean }
  | { type: 'capture:mode'; mode: 'visible' | 'full' }
  /** Ações sobre a captura (ou só o recorte escolhido). */
  | { type: 'capture:copy' | 'capture:save' | 'capture:ai'; rect: CaptureRect | null }
  | { type: 'capture:show-file' }
  | { type: 'capture:close' }
  | { type: 'workspace:update'; workspaceId: string; name: string; color: string; home: string; hibernateAfterMin?: number; hiddenHibernateMin?: number | null; icon?: string | null }
  | { type: 'workspace:delete'; workspaceId: string }
  | { type: 'layout:bounds'; x: number; y: number; width: number; height: number }
  | { type: 'layout:overlay'; open: boolean }
  /** A foto da página já está na tela (atrás do desfoque): a página nativa pode sumir. */
  | { type: 'layout:shot-shown'; token: number }
  /** Menu por cima da página; o clique volta como evento `popover-pick`. */
  | { type: 'popover:show'; menuId: string; x: number; y: number; side: 'left' | 'right'; align: 'top' | 'bottom'; title: string; items: PopoverItem[] }
  | { type: 'popover:hide' }
  | { type: 'permission:answer'; promptId: string; decision: PermissionDecision; remember: boolean }
  | { type: 'permission:set'; origin: string; kind: PermissionKind; decision: PermissionDecision | null }
  /** Menu nativo da engrenagem (permissões do site da aba ativa) em (x, y). */
  | { type: 'permission:menu'; x: number; y: number }
  | { type: 'update:download' }
  | { type: 'update:install' };

/** Eventos pontuais do main para a UI (além do snapshot de estado). */
/** Foto de uma página nativa (aba, painel), no lugar onde ela estava. */
export interface PageShot { url: string; x: number; y: number; width: number; height: number }

export type UiEvent =
  /** Camadas flutuantes à mostra: a interface tira a área de arrastar a janela debaixo delas. */
  | { type: 'drag-holes'; rects: { x: number; y: number; width: number; height: number }[] }
  /** Janela aberta no meio: fotos das páginas para ficarem desfocadas atrás dela. */
  | { type: 'page-shot'; token: number; shots: PageShot[] }
  | { type: 'focus-address' }
  /** Abrir a paleta de comandos (Ctrl+K com o foco na página). */
  | { type: 'open-palette' }
  /** Abrir o diálogo do cofre (ex.: "Desbloquear…" no menu da chave). */
  | { type: 'open-vault' }
  /** Abrir o diálogo de nome/cor do grupo (ex.: logo depois de criá-lo). */
  | { type: 'edit-group'; groupId: string }
  /** Abrir a barra de busca na página (Ctrl+F). */
  | { type: 'open-find' }
  /** Abrir o diálogo do favorito (Ctrl+D: acabou de marcar ou já estava marcado). */
  | { type: 'edit-bookmark'; bookmarkId: string }
  /** Pedir o nome de uma pasta nova (no menu do botão direito da barra). */
  | { type: 'new-bookmark-folder'; parentId: string | null }
  | { type: 'manage-bookmarks' }
  | { type: 'open-history' }
  /** Abrir a lista de códigos de verificação (TOTP) do cofre. */
  | { type: 'open-totp-list' }
  /** Códigos de verificação atuais (resposta a vault:totp-codes). */
  | { type: 'totp-codes'; items: TotpCodeInfo[] }
  /** Imagem da captura de página (só para mostrar; o original fica no main). */
  | { type: 'capture-image'; dataUrl: string }
  /** Abrir as Configurações numa seção (ex.: "IA" pelo painel). */
  | { type: 'open-settings'; section: string }
  /** Clique num menu por cima da página (`itemId` null: fechou sem escolher). */
  | { type: 'popover-pick'; menuId: string; itemId: string | null; action: 'open' | 'toggle'; newTab: boolean }
  /** Áudio de um trecho da leitura em voz alta (substitui o que estiver tocando). */
  | { type: 'speech-audio'; id: number; index: number; samples: Float32Array; sampleRate: number };

export interface TotpCodeInfo {
  id: string;
  name: string;
  username: string | null;
  code: string;
  period: number;
  /** Segundos até o código trocar. */
  remaining: number;
}

/** Cadastrar o app autenticador de um site no Bitwarden (QR code lido da página ou chave colada). */
export interface TotpSetupInfo {
  id: string;
  site: string;
  /** O que o QR code da página diz (null: não achou; o usuário pode colar a chave). */
  found: { issuer: string | null; account: string | null } | null;
  /** Onde salvar: logins do site ou 'new'. */
  targets: { id: string; label: string; hasTotp: boolean }[];
  /** Sugestão de onde salvar (o login preenchido há pouco ou o da conta do QR). */
  suggested: string;
  busy: boolean;
  error: string | null;
}

export const PERMISSION_LABELS: Record<PermissionKind, string> = {
  'media-video': 'Câmera',
  'media-audio': 'Microfone',
  geolocation: 'Localização',
  notifications: 'Notificações',
  'clipboard-read': 'Ler área de transferência',
  'display-capture': 'Compartilhar tela',
  midi: 'Dispositivos MIDI',
  'open-external': 'Abrir aplicativos externos',
  'storage-access': 'Acesso a cookies entre sites',
};

export const APOLLO_HOME = 'apollo://home';
export const isHomeUrl = (url: string | null | undefined): boolean => !url || url.startsWith('apollo://home');
