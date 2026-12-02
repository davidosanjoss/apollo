import { describe, expect, it } from 'vitest';
import { detectLanguage, normalizeLang } from '../../src/main/translate/detect';
import { route } from '../../src/main/translate/models';

const EN = 'The browser is fast and private. It does not send your data to anyone, and you can use it with your own accounts on the web. This is the main reason it was made, and it is not going to change in the future.';
const PT = 'O navegador é rápido e não envia seus dados para ninguém. Você pode usar com as suas contas, e isso também vale para os sites da faculdade. Foi feito para ser leve, mas com tudo que é preciso para o dia a dia.';
const ES = 'El navegador es rápido y no envía tus datos a nadie. Puedes usarlo con tus cuentas, y esta es la razón principal por la que se hizo. No va a cambiar en el futuro, pero se puede mejorar con el tiempo y con más funciones.';
const DE = 'Der Browser ist schnell und sendet deine Daten nicht an andere. Du kannst ihn mit deinen Konten auf den Seiten nutzen, und das ist auch der Grund, warum er gemacht wurde. Das wird sich in der Zukunft nicht ändern, und es ist gut so.';

describe('detectLanguage', () => {
  it('reconhece o idioma pelo texto', () => {
    expect(detectLanguage(EN)).toBe('en');
    expect(detectLanguage(PT)).toBe('pt');
    expect(detectLanguage(ES)).toBe('es');
    expect(detectLanguage(DE)).toBe('de');
  });

  it('o texto vence um lang errado (site com "en" do modelo); com pouco texto, vale o lang', () => {
    expect(detectLanguage(ES, 'en')).toBe('es');
    expect(detectLanguage('Entrar', 'pt-BR')).toBe('pt');
    expect(detectLanguage('Login', 'ja')).toBeNull(); // idioma sem modelo
  });

  it('normaliza tags de idioma', () => {
    expect(normalizeLang('pt-BR')).toBe('pt');
    expect(normalizeLang('EN_us')).toBe('en');
    expect(normalizeLang('no')).toBe('nb');
    expect(normalizeLang('zh-CN')).toBeNull();
  });
});

describe('route', () => {
  it('direto quando há modelo; pelo inglês quando não há; nada para o mesmo idioma', () => {
    expect(route('en', 'pt')).toEqual([{ from: 'en', to: 'pt' }]);
    expect(route('es', 'pt')).toEqual([{ from: 'es', to: 'en' }, { from: 'en', to: 'pt' }]);
    expect(route('pt', 'pt')).toBeNull();
    expect(route('ja', 'pt')).toBeNull();
  });
});
