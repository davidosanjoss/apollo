// Preenchimento de cartão e de endereço/identidade (itens do Bitwarden) na página. Roda no
// preload da aba (isolado da página); separado para ser testável com um DOM simulado.
// Casa os campos pelo `autocomplete` padrão (cc-number, postal-code…) e, sem ele, pelo
// nome/id/rótulo/placeholder, em português e inglês.
import { visible } from './fill';

export interface CardData {
  cardholderName: string | null;
  number: string | null;
  expMonth: string | null;
  expYear: string | null;
  code: string | null;
}

export interface IdentityData {
  title: string | null;
  firstName: string | null;
  middleName: string | null;
  lastName: string | null;
  company: string | null;
  email: string | null;
  phone: string | null;
  /** CPF (o Bitwarden chama de "SSN"). */
  ssn: string | null;
  address1: string | null;
  /** Complemento. */
  address2: string | null;
  /** Bairro. */
  address3: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  country: string | null;
}

type Kind =
  | 'cc-name' | 'cc-number' | 'cc-exp' | 'cc-exp-month' | 'cc-exp-year' | 'cc-csc'
  | 'name' | 'given-name' | 'additional-name' | 'family-name' | 'organization' | 'email' | 'tel' | 'cpf'
  | 'address-line1' | 'address-line2' | 'bairro' | 'address-level2' | 'address-level1' | 'postal-code' | 'country';

const AUTOCOMPLETE: Record<string, Kind> = {
  'cc-name': 'cc-name', 'cc-number': 'cc-number', 'cc-exp': 'cc-exp', 'cc-exp-month': 'cc-exp-month',
  'cc-exp-year': 'cc-exp-year', 'cc-csc': 'cc-csc', name: 'name', 'given-name': 'given-name',
  'additional-name': 'additional-name', 'family-name': 'family-name', organization: 'organization', email: 'email',
  tel: 'tel', 'tel-national': 'tel', 'street-address': 'address-line1', 'address-line1': 'address-line1',
  'address-line2': 'address-line2', 'address-line3': 'bairro', 'address-level3': 'bairro', 'address-level2': 'address-level2',
  'address-level1': 'address-level1', 'postal-code': 'postal-code', country: 'country', 'country-name': 'country',
};

/** Pela descrição do campo (sem acentos, minúsculas). A ordem importa: o mais específico antes. */
const HINTS: [RegExp, Kind][] = [
  [/cvv|cvc|csc|cod\w*\s*(de\s*)?seg|security\s*code|card\s*code|verification/, 'cc-csc'],
  [/(card|cartao)\s*(number|num|no\b)|numero\s*(do\s*)?cartao|cc-?num|cardnumber|ccnumber/, 'cc-number'],
  [/titular|holder|name\s*on\s*card|nome\s*(impresso\s*)?(no|do)\s*cartao|cc-?name|cardname/, 'cc-name'],
  // "MM/AA" no campo é a validade inteira, mesmo com "validade" ao lado (não só o mês).
  [/\bmm\s*\/\s*(aa|yy)/, 'cc-exp'],
  [/(exp|valid|venc)\w*\W{0,3}(month|mes\b|mm\b)|(month|mes)\W{0,3}(exp|valid|venc)|cc-?exp-?month|ccmonth|expmonth/, 'cc-exp-month'],
  [/(exp|valid|venc)\w*\W{0,3}(year|ano|yy|aa)|(year|ano)\W{0,3}(exp|valid|venc)|cc-?exp-?year|ccyear|expyear/, 'cc-exp-year'],
  [/expir|validade|vencimento|cc-?exp|\bmm\s*\/\s*(aa|yy)/, 'cc-exp'],
  [/\bcpf\b/, 'cpf'],
  [/e-?mail/, 'email'],
  [/\b(tel|telefone|fone|phone|celular|whatsapp|mobile)\b/, 'tel'],
  [/\b(cep|postal|zip|postcode)\b/, 'postal-code'],
  [/bairro|neighbou?rhood|district/, 'bairro'],
  [/complemento|address\s*(line\s*)?2|line\s*2|apto|apartment|suite/, 'address-line2'],
  [/cidade|city|municipio|town/, 'address-level2'],
  [/\b(estado|uf|state|province|region)\b/, 'address-level1'],
  [/\b(pais|country)\b/, 'country'],
  [/endereco|address|logradouro|\brua\b|street/, 'address-line1'],
  [/empresa|company|organi[sz]ation|razao\s*social/, 'organization'],
  [/sobrenome|last\s*name|surname|family\s*name|lastname/, 'family-name'],
  [/primeiro\s*nome|first\s*name|given\s*name|firstname/, 'given-name'],
  [/nome\s*do\s*meio|middle\s*name/, 'additional-name'],
  [/nome\s*completo|full\s*name|\bnome\b|\bname\b/, 'name'],
];

const CARD_KINDS = new Set<Kind>(['cc-name', 'cc-number', 'cc-exp', 'cc-exp-month', 'cc-exp-year', 'cc-csc']);
/** Campos de login: nunca recebem dados de cartão/endereço. */
const NOT_THESE = /\b(user\s*name|username|usuario|login|senha|password|search|busca|pesquis\w*|captcha|coupon|cupom)\b/;

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

function labelOf(el: Field): string {
  const byFor = el.id ? el.ownerDocument.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent ?? '' : '';
  const wrap = el.closest('label')?.textContent ?? '';
  return `${byFor} ${wrap}`;
}

export function classify(el: Field): Kind | null {
  const ac = (el.getAttribute('autocomplete') ?? '').toLowerCase().trim().split(/\s+/).at(-1) ?? '';
  if (AUTOCOMPLETE[ac]) return AUTOCOMPLETE[ac];
  const text = plain(`${el.getAttribute('name') ?? ''} ${el.id} ${el.getAttribute('placeholder') ?? ''} ${el.getAttribute('aria-label') ?? ''} ${labelOf(el)}`)
    .replace(/[_\-[\].]+/g, ' ');
  if (!text.trim() || NOT_THESE.test(text)) return null;
  return HINTS.find(([re]) => re.test(text))?.[1] ?? null;
}

const FILLABLE = new Set(['text', 'email', 'tel', 'number', 'search', '']);

function fields(doc: Document): Field[] {
  return [...doc.querySelectorAll<Field>('input, select, textarea')].filter((el) =>
    (el instanceof el.ownerDocument.defaultView!.HTMLInputElement ? FILLABLE.has(el.type) : true)
    && visible(el as HTMLInputElement));
}

function setValue(el: Field, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set;
  el.focus();
  if (setter) setter.call(el, value); else el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Escolhe a opção do <select> pelo valor ou texto (sem acento/maiúsculas; números sem zero à esquerda). */
function pickOption(sel: HTMLSelectElement, wanted: string[]): boolean {
  const norm = (s: string) => plain(s).trim().replace(/^0+(?=\d)/, '');
  const want = wanted.filter(Boolean).map(norm);
  const opt = [...sel.options].find((o) => want.includes(norm(o.value)) || want.includes(norm(o.textContent ?? '')));
  if (!opt) return false;
  setValue(sel, opt.value);
  return true;
}

function put(el: Field, value: string | null, alternatives: string[] = []): boolean {
  if (!value) return false;
  if (el instanceof el.ownerDocument.defaultView!.HTMLSelectElement) return pickOption(el, [value, ...alternatives]);
  if (el.value) return false; // o que a pessoa já digitou fica
  const max = (el as HTMLInputElement).maxLength;
  setValue(el, max > 0 ? value.slice(0, max) : value);
  return true;
}

const MONTHS = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MONTHS_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

export function fillCard(doc: Document, card: CardData): number {
  const month = card.expMonth ? card.expMonth.padStart(2, '0') : null;
  const year = card.expYear ? (card.expYear.length === 2 ? `20${card.expYear}` : card.expYear) : null;
  const m = month ? Number(month) - 1 : -1;
  let n = 0;
  for (const el of fields(doc)) {
    const kind = classify(el);
    if (!kind || !CARD_KINDS.has(kind)) continue;
    let ok = false;
    switch (kind) {
      case 'cc-name': ok = put(el, card.cardholderName); break;
      case 'cc-number': ok = put(el, card.number?.replace(/\s+/g, '') ?? null); break;
      case 'cc-csc': ok = put(el, card.code); break;
      case 'cc-exp-month': ok = put(el, month, m >= 0 ? [MONTHS[m], MONTHS_EN[m], MONTHS[m].slice(0, 3), MONTHS_EN[m].slice(0, 3)] : []); break;
      case 'cc-exp-year': {
        const short = year?.slice(2) ?? null;
        const two = (el as HTMLInputElement).maxLength === 2 || /\b(aa|yy)\b/i.test(el.getAttribute('placeholder') ?? '');
        ok = put(el, two ? short : year, short ? [short] : []);
        break;
      }
      case 'cc-exp': {
        if (!month || !year) break;
        const ph = plain(el.getAttribute('placeholder') ?? '');
        const max = (el as HTMLInputElement).maxLength;
        const value = /aaaa|yyyy/.test(ph) || max === 7 ? `${month}/${year}` : max === 4 ? `${month}${year.slice(2)}` : `${month}/${year.slice(2)}`;
        ok = put(el, value);
        break;
      }
    }
    if (ok) n++;
  }
  return n;
}

export function fillIdentity(doc: Document, id: IdentityData): number {
  const full = [id.firstName, id.middleName, id.lastName].filter(Boolean).join(' ') || null;
  const values: Partial<Record<Kind, [string | null, string[]?]>> = {
    name: [full], 'given-name': [id.firstName], 'additional-name': [id.middleName], 'family-name': [id.lastName],
    organization: [id.company], email: [id.email], tel: [id.phone], cpf: [id.ssn],
    'address-line1': [id.address1], 'address-line2': [id.address2], bairro: [id.address3], 'address-level2': [id.city],
    'address-level1': [id.state], 'postal-code': [id.postalCode], country: [id.country, countryAliases(id.country)],
  };
  let n = 0;
  for (const el of fields(doc)) {
    const kind = classify(el);
    if (!kind || CARD_KINDS.has(kind)) continue;
    const v = values[kind];
    if (v && put(el, v[0], v[1])) n++;
  }
  return n;
}

/** Brasil/Brazil/BR/BRA são o mesmo país nos <select>. */
function countryAliases(c: string | null): string[] {
  if (!c) return [];
  const p = plain(c).trim();
  const br = ['br', 'bra', 'brasil', 'brazil'];
  return br.includes(p) ? br : [];
}
