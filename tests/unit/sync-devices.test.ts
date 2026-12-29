// Abas abertas de cada aparelho na sincronização (computador e celular).
import { describe, expect, it } from 'vitest';
import { emptyData, parseData } from '../../src/main/sync/merge';
import { DEVICE_STALE_MS, otherDevices, snapshot } from '../../src/main/sync/local';
import { memoryStore } from '../helpers';


function storeWithTabs() {
  const store = memoryStore();
  store.createWorkspace({ id: 'w1', name: 'Principal', color: '#7c5cff', home: 'apollo://home' });
  store.insertTab({ id: 't1', workspaceId: 'w1', url: 'https://a.com/', title: 'A' }, null);
  store.insertTab({ id: 't2', workspaceId: 'w1', url: 'apollo://home', title: 'Início' }, 't1');
  store.createWorkspace({ id: 'tmp', name: 'Anônimo', color: '#555', home: 'apollo://home', temporary: true });
  store.insertTab({ id: 't3', workspaceId: 'tmp', url: 'https://segredo.com/', title: 'S' }, null);
  return store;
}

describe('sincronização: abas de cada aparelho', () => {
  it('arquivo de versão anterior (sem "devices") abre', () => {
    const { devices: _d, ...old } = emptyData();
    expect(parseData(old).devices).toEqual({});
  });

  it('este computador manda as abas da web, sem o Anônimo; os outros aparelhos vêm da base', () => {
    const store = storeWithTabs();
    const base = { ...emptyData(), devices: {
      cel: { name: 'Pixel', kind: 'android' as const, updatedAt: 1000, tabs: [{ title: 'C', url: 'https://c.com/' }] },
      velho: { name: 'Antigo', kind: 'desktop' as const, updatedAt: 1000 - DEVICE_STALE_MS - 1, tabs: [] },
    } };
    const d = snapshot(store, {}, { id: 'pc', name: 'Meu PC' }, base, 2000);
    expect(d.devices.pc).toEqual({ name: 'Meu PC', kind: 'desktop', updatedAt: 2000, tabs: [{ title: 'A', url: 'https://a.com/' }] });
    expect(d.devices.cel).toEqual(base.devices.cel);
    expect(d.devices.velho).toBeUndefined(); // parado há mais de 30 dias: sai
  });

  it('sem mudança nas abas, a hora fica (não reenvia o arquivo à toa)', () => {
    const store = storeWithTabs();
    const first = snapshot(store, {}, { id: 'pc', name: 'Meu PC' }, null, 2000);
    expect(snapshot(store, {}, { id: 'pc', name: 'Meu PC' }, first, 9000).devices.pc.updatedAt).toBe(2000);
    store.insertTab({ id: 't9', workspaceId: 'w1', url: 'https://nova.com/', title: 'N' }, 't1');
    expect(snapshot(store, {}, { id: 'pc', name: 'Meu PC' }, first, 9000).devices.pc.updatedAt).toBe(9000);
  });

  it('sem o aparelho, o retrato não tem abas (o "mudou algo?" de cada minuto ignora abas)', () => {
    expect(snapshot(storeWithTabs(), {}).devices).toEqual({});
  });

  it('lista dos outros aparelhos: só com a sincronização ligada, sem este, mais recente primeiro', () => {
    const store = storeWithTabs();
    const base = { ...emptyData(), devices: {
      pc: { name: 'Meu PC', kind: 'desktop' as const, updatedAt: 5, tabs: [] },
      a: { name: 'Notebook', kind: 'desktop' as const, updatedAt: 3, tabs: [] },
      b: { name: 'Pixel', kind: 'android' as const, updatedAt: 9, tabs: [] },
    } };
    store.setKv('sync-base', JSON.stringify(base));
    store.setKv('sync-device-id', 'pc');
    expect(otherDevices(store)).toEqual([]); // desconectado
    store.setKv('sync-secret', 'x');
    expect(otherDevices(store).map((d) => d.name)).toEqual(['Pixel', 'Notebook']);
  });
});
