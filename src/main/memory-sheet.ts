// Monitor de memória no visual do protótipo: folha flutuando no canto inferior esquerdo da página
// (src/main/sheet.ts), em vez de uma coluna que tirava espaço da página. Puro (testável).
import { MEMORY_LIMIT_OPTIONS_MB, type MemoryReport, type SheetModel, type UiCommand } from '../shared/types';

export const fmtMb = (mb: number): string => (mb >= 1024 ? `${(mb / 1024).toFixed(1).replace('.', ',')} GB` : `${Math.round(mb)} MB`);

export function memorySheet(r: MemoryReport, wsColor: Map<string, string>): { model: SheetModel; commands: Map<string, UiCommand> } {
  const commands = new Map<string, UiCommand>();
  commands.set('close', { type: 'memory:toggle', open: false });
  for (const mb of MEMORY_LIMIT_OPTIONS_MB) commands.set(`select:${mb}`, { type: 'settings:memory-limit', mb });
  const over = r.limitMb > 0 && r.totalMb > r.limitMb;
  const model: SheetModel = {
    title: 'Memória',
    close: 'close',
    select: {
      label: 'Limite',
      title: 'Passou do limite: hiberna as abas menos usadas',
      value: String(r.limitMb),
      options: MEMORY_LIMIT_OPTIONS_MB.map((mb) => ({ value: String(mb), label: mb === 0 ? 'Sem limite' : fmtMb(mb) })),
    },
    total: { big: fmtMb(r.totalMb), rest: `no total · navegador e GPU: ${fmtMb(r.otherMb)}`, over,
      meter: r.limitMb > 0 ? Math.min(1, r.totalMb / r.limitMb) : null },
    sections: [{
      rows: r.tabs.map((t) => {
        commands.set(`reveal:${t.id}`, { type: 'tab:reveal', tabId: t.id });
        commands.set(`hibernate:${t.id}`, { type: 'tab:hibernate', tabId: t.id });
        return {
          key: t.id,
          name: t.title,
          dot: wsColor.get(t.workspaceId) ?? 'transparent',
          tag: t.visible ? 'na tela' : t.playing ? '♪' : t.keepAwake ? 'sempre ativa' : undefined,
          value: t.home ? 'página inicial' : t.mb === null ? 'hibernada' : fmtMb(t.mb),
          dim: t.mb === null,
          open: `reveal:${t.id}`,
          button: { key: `hibernate:${t.id}`, label: 'Hibernar', enabled: t.mb !== null && !t.visible },
        };
      }),
    }],
    empty: 'Nenhuma aba aberta.',
  };
  return { model, commands };
}
