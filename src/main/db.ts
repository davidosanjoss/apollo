import { DatabaseSync } from 'node:sqlite';

// Migrações em ordem. Nunca editar uma já lançada: sempre adicionar uma nova.
const MIGRATIONS: string[] = [
  /* v1 */ `
  CREATE TABLE workspaces (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    color         TEXT NOT NULL,
    home          TEXT NOT NULL,
    position      INTEGER NOT NULL,
    active_tab_id TEXT,
    created_at    INTEGER NOT NULL
  );

  CREATE TABLE tab_groups (
    id           TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    color        TEXT NOT NULL,
    collapsed    INTEGER NOT NULL DEFAULT 0,
    position     INTEGER NOT NULL
  );

  CREATE TABLE tabs (
    id             TEXT PRIMARY KEY,
    workspace_id   TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    group_id       TEXT REFERENCES tab_groups(id) ON DELETE SET NULL,
    position       INTEGER NOT NULL,
    url            TEXT NOT NULL,
    title          TEXT NOT NULL DEFAULT '',
    favicon        TEXT,
    pinned         INTEGER NOT NULL DEFAULT 0,
    last_active_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX tabs_by_workspace ON tabs(workspace_id, position);

  -- Decisões de permissão por workspace + origem (ex.: microfone no Teams do Trabalho).
  CREATE TABLE site_permissions (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    origin       TEXT NOT NULL,
    kind         TEXT NOT NULL,
    decision     TEXT NOT NULL CHECK (decision IN ('allow', 'deny')),
    updated_at   INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, origin, kind)
  );

  CREATE TABLE kv (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,

  /* v2: fase 2 — histórico por aba, cookies de sessão, hibernação */ `
  ALTER TABLE tabs ADD COLUMN history TEXT;
  ALTER TABLE tabs ADD COLUMN keep_awake INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE workspaces ADD COLUMN hibernate_after_min INTEGER NOT NULL DEFAULT 30;

  -- Cookies de sessão de cada workspace, cifrados (ver session-cookies.ts).
  CREATE TABLE session_cookies (
    workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
    data         BLOB NOT NULL,
    saved_at     INTEGER NOT NULL
  );
  `,

  /* v3: fase 3 — regras de privacidade em camadas */ `
  -- global: ('', ''); workspace: (id, ''); site no workspace: (id, site).
  -- Regras da aba são temporárias e ficam só em memória.
  CREATE TABLE privacy_rules (
    workspace_id TEXT NOT NULL DEFAULT '',
    site         TEXT NOT NULL DEFAULT '',
    feature      TEXT NOT NULL,
    enabled      INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    PRIMARY KEY (workspace_id, site, feature)
  );
  `,

  /* v4: workspace temporário (sessão só em memória; apagado ao fechar) */ `
  ALTER TABLE workspaces ADD COLUMN temporary INTEGER NOT NULL DEFAULT 0;
  `,

  /* v5: painéis laterais (sites fixos à direita, na sessão de um workspace) */ `
  CREATE TABLE panels (
    id           TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    url          TEXT NOT NULL,
    title        TEXT NOT NULL DEFAULT '',
    favicon      TEXT,
    width        INTEGER NOT NULL DEFAULT 420,
    mobile       INTEGER NOT NULL DEFAULT 0,
    position     INTEGER NOT NULL
  );
  `,

  /* v6: personalizações por site (CSS/JS do usuário) */ `
  CREATE TABLE customizations (
    id       TEXT PRIMARY KEY,
    name     TEXT NOT NULL,
    sites    TEXT NOT NULL,
    css      TEXT NOT NULL DEFAULT '',
    js       TEXT NOT NULL DEFAULT '',
    enabled  INTEGER NOT NULL DEFAULT 1,
    position INTEGER NOT NULL
  );
  `,

  /* v7: hibernação mais agressiva (workspace fora da tela) e hibernação de painéis */ `
  -- Abas de um workspace que não está na tela: NULL = mesma regra, -1 = ao sair, N min.
  ALTER TABLE workspaces ADD COLUMN hidden_hibernate_min INTEGER DEFAULT 10;
  -- Painel fechado: NULL = sempre ativo (mensageiros), 0 = ao fechar, N min fechado.
  ALTER TABLE panels ADD COLUMN hibernate_min INTEGER;
  `,

  /* v8: favoritos (por workspace) */ `
  CREATE TABLE bookmarks (
    id           TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    title        TEXT NOT NULL,
    url          TEXT NOT NULL,
    favicon      TEXT,
    position     INTEGER NOT NULL,
    created_at   INTEGER NOT NULL
  );
  CREATE INDEX bookmarks_by_workspace ON bookmarks(workspace_id, position);
  `,

  /* v9: zoom por site (por workspace) */ `
  CREATE TABLE site_zoom (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    host         TEXT NOT NULL,
    factor       REAL NOT NULL,
    PRIMARY KEY (workspace_id, host)
  );
  `,

  /* v10: histórico de visitas (por workspace) */ `
  CREATE TABLE history (
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    url          TEXT NOT NULL,
    title        TEXT NOT NULL DEFAULT '',
    search       TEXT NOT NULL,
    visits       INTEGER NOT NULL DEFAULT 1,
    last_visit   INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, url)
  );
  CREATE INDEX history_recent ON history(workspace_id, last_visit);
  `,

  /* v11: pastas de favoritos (subpastas por parent_id) */ `
  ALTER TABLE bookmarks ADD COLUMN parent_id TEXT;
  ALTER TABLE bookmarks ADD COLUMN is_folder INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX bookmarks_by_parent ON bookmarks(workspace_id, parent_id, position);
  `,

  /* v12: lista de downloads (guardada pelo período escolhido) */ `
  CREATE TABLE downloads (
    id         TEXT PRIMARY KEY,
    filename   TEXT NOT NULL,
    url        TEXT NOT NULL,
    path       TEXT NOT NULL,
    state      TEXT NOT NULL,
    received   INTEGER NOT NULL,
    total      INTEGER NOT NULL,
    started_at INTEGER NOT NULL
  );
  CREATE INDEX downloads_recent ON downloads(started_at);
  `,

  /* v13: ícone do workspace (emoji; null = primeira letra do nome) */ `
  ALTER TABLE workspaces ADD COLUMN icon TEXT;
  `,

  /* v14: proxy por workspace (settings em JSON; senha cifrada pelo chaveiro do sistema) */ `
  CREATE TABLE workspace_proxy (
    workspace_id TEXT PRIMARY KEY,
    settings     TEXT NOT NULL,
    secret       BLOB
  );
  `,
  /* v15: lista "Ler depois" (por workspace) e sites com modo escuro forçado */ `
  CREATE TABLE reading_list (
    id           TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    url          TEXT NOT NULL,
    title        TEXT NOT NULL,
    added_at     INTEGER NOT NULL,
    read_at      INTEGER,
    UNIQUE (workspace_id, url)
  );
  CREATE TABLE dark_sites (site TEXT PRIMARY KEY);
  `,
  /* v16: "Ler depois" com cópia offline (MHTML em <userData>/reading-offline/<id>.mhtml) */ `
  ALTER TABLE reading_list ADD COLUMN offline_at INTEGER;
  ALTER TABLE reading_list ADD COLUMN offline_bytes INTEGER;
  `,
  /* v17: notas por site (por workspace; site = domínio registrável) */ `
  CREATE TABLE site_notes (
    workspace_id TEXT NOT NULL,
    site         TEXT NOT NULL,
    text         TEXT NOT NULL,
    updated_at   INTEGER NOT NULL,
    PRIMARY KEY (workspace_id, site)
  );
  `,
  /* v18: grupos salvos no workspace (fechar o grupo guarda as abas para reabrir de uma vez) */ `
  CREATE TABLE saved_groups (
    id           TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    color        TEXT NOT NULL,
    tabs         TEXT NOT NULL,
    position     INTEGER NOT NULL
  );
  ALTER TABLE tab_groups ADD COLUMN saved_id TEXT;
  `,
];

export function openDatabase(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  try {
    migrate(db);
  } catch (err) {
    // Sem fechar, o arquivo fica travado (no Windows não dá nem para apagar/restaurar).
    db.close();
    throw err;
  }
  return db;
}

function migrate(db: DatabaseSync): void {
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');

  const { user_version: current } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (current > MIGRATIONS.length) {
    throw new Error(`Banco de dados é de uma versão mais nova do Apollo (schema v${current}).`);
  }
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}
