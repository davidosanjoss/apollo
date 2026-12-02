// Modo escuro forçado num site: inverte as cores da página (e desinverte imagens, vídeos e
// fundos com imagem, para continuarem com as cores certas). Entra antes de a página
// aparecer, sem piscar branco.
export const DARK_CSS = `
html { filter: invert(1) hue-rotate(180deg) !important; background: #fff !important; }
img, video, picture, canvas, iframe, embed, object, svg image, [style*="background-image"] {
  filter: invert(1) hue-rotate(180deg) !important;
}`;
