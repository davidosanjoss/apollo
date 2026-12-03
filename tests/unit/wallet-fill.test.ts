// @vitest-environment happy-dom
// Preenchimento de cartão e endereço: formulários brasileiros e em inglês, com e sem autocomplete.
import { beforeEach, describe, expect, it } from 'vitest';
import { classify, fillCard, fillIdentity, type CardData, type IdentityData } from '../../src/preload/wallet-fill';

const card: CardData = { cardholderName: 'ANA M SOUZA', number: '4111 1111 1111 1111', expMonth: '3', expYear: '2029', code: '737' };
const me: IdentityData = {
  title: null, firstName: 'Ana', middleName: null, lastName: 'Souza', company: null, email: 'ana@exemplo.com',
  phone: '(81) 99999-0000', ssn: '123.456.789-09', address1: 'Rua do Sol, 100', address2: 'Apto 201', address3: 'Boa Vista',
  city: 'Recife', state: 'PE', postalCode: '50050-000', country: 'Brasil',
};
const val = (sel: string) => (document.querySelector(sel) as HTMLInputElement).value;

beforeEach(() => { document.body.innerHTML = ''; });

describe('cartão', () => {
  it('checkout brasileiro sem autocomplete: número, titular, validade MM/AA e CVV', () => {
    document.body.innerHTML = `<form>
      <label for="n">Número do cartão</label><input id="n">
      <label>Nome impresso no cartão <input id="t"></label>
      <input id="v" placeholder="MM/AA" name="validade">
      <input id="c" placeholder="CVV" maxlength="4">
      <input id="cpf" name="cpf"></form>`;
    expect(fillCard(document, card)).toBe(4);
    expect([val('#n'), val('#t'), val('#v'), val('#c')]).toEqual(['4111111111111111', 'ANA M SOUZA', '03/29', '737']);
    expect(val('#cpf')).toBe(''); // cartão não mexe em dados pessoais
  });

  it('Regressão: id e nome "validade" com placeholder MM/AA é a validade inteira (não só o mês)', () => {
    document.body.innerHTML = `<input id="validade" name="validade" placeholder="MM/AA">`;
    fillCard(document, card);
    expect(val('#validade')).toBe('03/29');
  });

  it('autocomplete padrão com <select> de mês e ano', () => {
    document.body.innerHTML = `<input autocomplete="cc-number"><input autocomplete="billing cc-name">
      <select id="m" autocomplete="cc-exp-month"><option value="">Mês</option>${[...Array(12)].map((_, i) => `<option value="${i + 1}">${String(i + 1).padStart(2, '0')}</option>`).join('')}</select>
      <select id="y" autocomplete="cc-exp-year"><option value="">Ano</option><option value="28">28</option><option value="29">29</option></select>
      <input autocomplete="cc-csc">`;
    expect(fillCard(document, card)).toBe(5);
    expect([val('#m'), val('#y')]).toEqual(['3', '29']);
  });

  it('mês por nome e ano com 4 dígitos', () => {
    document.body.innerHTML = `<select id="m" name="expiry_month"><option>Janeiro</option><option>Fevereiro</option><option>Março</option></select>
      <input id="y" name="expiry_year">`;
    fillCard(document, card);
    expect([val('#m'), val('#y')]).toEqual(['Março', '2029']);
  });

  it('não sobrescreve o que já foi digitado nem preenche campos escondidos', () => {
    document.body.innerHTML = `<input id="n" autocomplete="cc-number" value="5555"><input id="h" autocomplete="cc-csc" style="display:none">`;
    expect(fillCard(document, card)).toBe(0);
    expect(val('#n')).toBe('5555');
  });
});

describe('endereço e identidade', () => {
  it('cadastro brasileiro: nome, CPF, CEP, rua, complemento, bairro, cidade, UF e telefone', () => {
    document.body.innerHTML = `<form>
      <input name="nome_completo" id="nome"><input name="cpf" id="cpf"><input name="email" id="em" type="email">
      <input name="celular" id="tel" type="tel"><input name="cep" id="cep"><input name="endereco" id="rua">
      <input name="complemento" id="comp"><input name="bairro" id="bairro"><input name="cidade" id="cid">
      <select name="uf" id="uf"><option value="">UF</option><option value="PB">Paraíba</option><option value="PE">Pernambuco</option></select>
      <input name="numero_cartao" id="cc"></form>`;
    expect(fillIdentity(document, me)).toBe(10);
    expect(['#nome', '#cpf', '#em', '#tel', '#cep', '#rua', '#comp', '#bairro', '#cid', '#uf'].map(val)).toEqual(
      ['Ana Souza', '123.456.789-09', 'ana@exemplo.com', '(81) 99999-0000', '50050-000', 'Rua do Sol, 100', 'Apto 201', 'Boa Vista', 'Recife', 'PE']);
    expect(val('#cc')).toBe(''); // endereço não mexe no cartão
  });

  it('formulário em inglês com autocomplete; país "Brasil" casa com "BR"', () => {
    document.body.innerHTML = `<input autocomplete="shipping given-name" id="f"><input autocomplete="shipping family-name" id="l">
      <input autocomplete="shipping address-line1" id="a"><input autocomplete="shipping postal-code" id="z">
      <select autocomplete="shipping country" id="c"><option value="US">United States</option><option value="BR">Brazil</option></select>`;
    expect(fillIdentity(document, me)).toBe(5);
    expect(['#f', '#l', '#a', '#z', '#c'].map(val)).toEqual(['Ana', 'Souza', 'Rua do Sol, 100', '50050-000', 'BR']);
  });

  it('campos de login, busca e senha ficam de fora', () => {
    document.body.innerHTML = `<input name="username" id="u"><input name="q" placeholder="Pesquisar" id="s"><input type="password" name="name" id="p">`;
    expect(fillIdentity(document, me)).toBe(0);
  });

  it('classify: autocomplete vence o nome; "user[email]" ainda é e-mail', () => {
    document.body.innerHTML = `<input id="a" name="cidade" autocomplete="postal-code"><input id="b" name="user[email]">`;
    expect(classify(document.getElementById('a') as HTMLInputElement)).toBe('postal-code');
    expect(classify(document.getElementById('b') as HTMLInputElement)).toBe('email');
  });
});
