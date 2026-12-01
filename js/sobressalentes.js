/* Sobressalentes e cotações (aba Material › Sobressalentes e cotações).
 *
 * Guarda as peças já pesquisadas, com o nº de peça e o catálogo do fabricante
 * de onde saíram, os equipamentos onde vão e cada cotação achada (loja, link,
 * preço, data e hora do acesso). A busca rápida monta a pesquisa pronta no
 * Google, Google Shopping, Mercado Livre, Amazon, PNCP e nas lojas do ramo a
 * partir do nº de peça ou do nome; o link achado é colado de volta e vira
 * cotação.
 *
 * Preço de referência: só cotações de até 6 meses (IN SEGES/ME nº 65/2021,
 * art. 5º, III); média quando os preços variam até 25%, senão mediana.
 *
 * Os dados ficam em DB.dados.sobressalentes e DB.dados.sobCfg (entram no
 * backup e na nuvem). As tabelas dos catálogos de peças ficam em
 * dados/catalogo-pecas.json. */
'use strict';

const SOB_LOJAS_PADRAO = ['rgmartifer.com.br'];
const SOB_VALIDADE_DIAS = 183;   /* 6 meses */

/* "rgmartifer.com.br" a partir do link do produto. */
function sobDominio(url) {
  try { return new URL(url).hostname.replace(/^www\d?\./i, '').toLowerCase(); } catch (e) { return ''; }
}
/* Nome provável do produto pelo endereço: o maior trecho do caminho com letras. */
function sobNomeDoLink(url) {
  let partes = [];
  try { partes = new URL(url).pathname.split('/').map(decodeURIComponent); } catch (e) { return ''; }
  const p = partes.filter(x => /[a-z]{3,}/i.test(x) && !/^(prod|produto|product|p|item|dp)[-_]?\d+$/i.test(x))
    .sort((a, b) => b.length - a.length)[0] || '';
  return p.replace(/\.(html?|php|aspx?)$/i, '').replace(/[-_+]+/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
}
/* Parece nº de peça: um bloco só, com 5 ou mais algarismos. */
function sobEhPn(t) { return /^[A-Z0-9][A-Z0-9.\-/ ]*$/i.test(t.trim()) && (t.match(/\d/g) || []).length >= 5 && !/\s{2,}/.test(t); }
function sobNormPn(t) { return String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function sobIdade(c) { return c.data ? diasEntre(c.data, hojeIso()) : 9999; }

const Sob = {
  catalogo: null,
  _catalogo: null,
  marcados: new Set(),
  sel: null,         /* peça escolhida na busca rápida (botão Buscar da tabela) */

  lista() { return DB.dados.sobressalentes || (DB.dados.sobressalentes = []); },
  get(id) { return this.lista().find(s => s.id === id) || null; },
  cfg() {
    const c = DB.dados.sobCfg || (DB.dados.sobCfg = {});
    if (!Array.isArray(c.lojas)) c.lojas = SOB_LOJAS_PADRAO.slice();
    return c;
  },
  /* Lojas configuradas mais as das cotações salvas (sem marketplaces que já têm botão próprio). */
  lojas() {
    const s = new Set(this.cfg().lojas.map(l => l.trim().toLowerCase()).filter(Boolean));
    this.lista().forEach(p => (p.cotacoes || []).forEach(c => {
      const d = sobDominio(c.link);
      if (d && !/mercadolivre|mercadolibre|amazon|google|shopee|aliexpress|magazineluiza|americanas/.test(d)) s.add(d);
    }));
    return [...s];
  },
  equipTxt(s) { return (s.equipIds || []).filter(id => DB.equip(id)).map(id => DB.equip(id).tag || DB.equip(id).nome); },

  /* ---------- preço de referência ---------- */
  validas(s) { return (s.cotacoes || []).filter(c => numBR(c.preco) > 0 && sobIdade(c) <= SOB_VALIDADE_DIAS); },
  referencia(s) {
    const v = this.validas(s).map(c => numBR(c.preco)).sort((a, b) => a - b);
    const n = v.length;
    if (!n) return { n: 0, ref: null };
    const media = v.reduce((a, x) => a + x, 0) / n;
    const dp = n > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - media) ** 2, 0) / (n - 1)) : 0;
    const cv = media ? dp / media * 100 : 0;
    const metodo = cv <= 25 ? 'média' : 'mediana';
    const ref = metodo === 'média' ? media : mediana(v);
    return { n, ref: Math.round(ref * 100) / 100, menor: v[0], maior: v[n - 1], metodo, cv };
  },
  qtdComprar(s) {
    if (numBR(s.comprar) != null) return numBR(s.comprar);
    const n = Math.max(1, (s.equipIds || []).length) * (numBR(s.qtdEquip) || 1) - (numBR(s.estoque) || 0);
    return Math.max(0, n);
  },

  /* ---------- busca rápida ---------- */
  atalhos(termo, equipId, comModelo) {
    termo = (termo || '').trim();
    if (!termo) return [];
    const e = DB.equip(equipId);
    const pn = sobEhPn(termo);
    const fab = e && e.fabricante ? e.fabricante : '';
    const extra = comModelo && e ? [fab, e.modelo].filter(Boolean).join(' ') : '';
    /* nº de peça vai entre aspas no Google (busca exata) e só com o fabricante nos marketplaces */
    const qG = (pn ? '"' + termo + '"' : termo) + (extra ? ' ' + extra : '');
    const qM = (termo + ' ' + (pn ? (comModelo ? fab : '') : extra)).replace(/\s+/g, ' ').trim();
    const g = (q, tbm) => 'https://www.google.com/search?' + (tbm ? 'tbm=' + tbm + '&' : '') + 'q=' + encodeURIComponent(q);
    const lojas = this.lojas();
    const l = [
      { r: 'Google', u: g(qG), t: 'Busca geral: ' + qG },
      { r: 'Google Shopping', u: g(qM, 'shop'), t: 'Compara preços entre lojas: ' + qM },
      { r: 'Mercado Livre', u: 'https://lista.mercadolivre.com.br/' + encodeURIComponent(qM.replace(/\s+/g, '-')), t: qM },
      { r: 'Amazon', u: 'https://www.amazon.com.br/s?k=' + encodeURIComponent(qM), t: qM },
      { r: 'Imagens', u: g(qG, 'isch'), t: 'Para conferir se a peça é a mesma do catálogo' }
    ];
    if (pn && sobNormPn(termo) !== termo.toUpperCase()) l.push({ r: 'Nº sem pontos', u: g('"' + sobNormPn(termo) + '"' + (extra ? ' ' + extra : '')), t: 'O mesmo nº escrito sem pontos e traços' });
    if (lojas.length) l.push({ r: 'Lojas do ramo', u: g(qG + ' (' + lojas.map(x => 'site:' + x).join(' OR ') + ')'), t: 'Todas as lojas da lista de uma vez', dest: true });
    lojas.forEach(x => l.push({ r: x.replace(/\.com(\.br)?$|\.net(\.br)?$|\.ind\.br$/, ''), u: g(qG + ' site:' + x), t: 'Só em ' + x, loja: true }));
    const qP = pn && this.achar(termo).length ? this.achar(termo)[0].nome : (pn ? '' : termo);
    if (qP) l.push({ r: 'PNCP', u: Precos.linkPncpBusca(qP), t: 'Compras públicas parecidas (editais e atas)' });
    return l;
  },
  /* Peças já cadastradas que batem com o termo (nº de peça, outros números ou nome). */
  achar(termo) {
    const t = (termo || '').trim(); if (!t) return [];
    const pn = sobNormPn(t), tl = t.toLowerCase();
    return this.lista().filter(s => (pn.length >= 5 && [s.pn].concat(String(s.outros || '').split(',')).some(x => sobNormPn(x) && sobNormPn(x).includes(pn))) ||
      (!sobEhPn(t) && tl.length >= 3 && (s.nome || '').toLowerCase().includes(tl)));
  },
  renderBusca() {
    const f = $('#formSobBusca'); if (!f) return;
    const atual = f.elements.equipId.value;
    opcoesEquip(f.elements.equipId, '— qualquer equipamento —');
    f.elements.equipId.value = atual;
    const termo = f.elements.termo.value;
    const at = this.atalhos(termo, f.elements.equipId.value, f.elements.comModelo.checked);
    $('#sobAtalhos').innerHTML = at.length ? at.map(a => '<a class="mini' + (a.dest ? ' ok' : '') + (a.loja ? ' loja' : '') + '" href="' + esc(a.u) +
      '" target="_blank" rel="noopener" title="' + esc(a.t) + '">' + esc(a.r) + '</a>').join('') : '<span class="sub">Os atalhos aparecem quando você digitar o nº de peça ou o nome.</span>';
    const eqSel = f.elements.equipId.value;
    const ja = this.achar(termo).sort((a, b) => (eqSel && (b.equipIds || []).includes(eqSel)) - (eqSel && (a.equipIds || []).includes(eqSel)));
    $('#sobJa').innerHTML = ja.length ? '<p class="sub">Já pesquisado: ' + ja.slice(0, 5).map(s => {
      const r = this.referencia(s);
      return '<b>' + esc(s.nome) + '</b>' + (s.pn ? ' <span class="mono">' + esc(s.pn) + '</span>' : '') +
        (this.equipTxt(s).length ? ' (' + esc(this.equipTxt(s).join(', ')) + ')' : '') + ' · ' +
        (r.ref != null ? 'R$ ' + moeda(r.ref) + ' (' + r.n + ' cot.)' : (s.cotacoes || []).length ? 'cotações vencidas' : 'sem cotação') +
        ' <button type="button" class="mini" data-sb="ver" data-id="' + s.id + '">Ver</button>';
    }).join(' · ') + '</p>' : '';
  },

  /* ---------- tabela ---------- */
  filtradas() {
    const fEq = $('#fSobEquip').value, b = $('#fSobBusca').value.trim().toLowerCase(), bpn = sobNormPn(b);
    return this.lista().filter(s => (!fEq || (s.equipIds || []).includes(fEq)) &&
      (!b || [s.nome, s.pn, s.outros, s.fabricante, s.catalogo, s.tabela, s.espec].concat((s.cotacoes || []).map(c => c.loja + ' ' + c.link))
        .join(' ').toLowerCase().includes(b) || (bpn.length >= 4 && sobNormPn(s.pn).includes(bpn))))
      .sort((a, c) => (this.equipTxt(a)[0] || 'zz').localeCompare(this.equipTxt(c)[0] || 'zz') || (a.catalogo || '').localeCompare(c.catalogo || '') ||
        (a.tabela || '').localeCompare(c.tabela || '') || (a.pos || '').localeCompare(c.pos || '') || a.nome.localeCompare(c.nome));
  },
  render() {
    if (!$('#tabSob')) return;
    const fEq = $('#fSobEquip'), v = fEq.value;
    opcoesEquip(fEq, 'Todos os equipamentos'); fEq.value = v;
    this.renderBusca();
    const l = this.filtradas();
    $('#nSob').textContent = this.lista().length;
    $('#tabSob tbody').innerHTML = l.map(s => {
      const r = this.referencia(s);
      const cots = (s.cotacoes || []).slice().sort((a, b) => (numBR(a.preco) || 0) - (numBR(b.preco) || 0));
      const eqs = (s.equipIds || []).filter(id => DB.equip(id));
      const cat = [s.fabricante, s.catalogo ? 'cat. ' + s.catalogo : '', s.tabela ? 'tab. ' + s.tabela : '', s.pos ? 'pos. ' + s.pos : ''].filter(Boolean).join(' · ');
      return '<tr' + (this.marcados.has(s.id) ? ' class="realce"' : '') + '><td><input type="checkbox" data-sbmarca="' + s.id + '"' + (this.marcados.has(s.id) ? ' checked' : '') + ' aria-label="Marcar para a dispensa"></td>' +
        '<td><b>' + esc(s.nome) + '</b>' + (s.pn ? '<div class="mono">' + esc(s.pn) + '</div>' : '') +
          (s.outros ? '<div class="sub">outros nºs: ' + esc(s.outros) + '</div>' : '') +
          (s.espec ? '<div class="sub" title="' + esc(s.espec) + '">' + esc(cortar(s.espec, 90)) + '</div>' : '') + '</td>' +
        '<td>' + (eqs.length ? eqs.map(id => '<button class="link" data-ficha="' + id + '" title="' + esc(DB.nomeEquip(id)) + '">' + esc(DB.equip(id).tag || DB.equip(id).nome) + '</button>').join(', ') : '<span class="sub">sem equipamento</span>') +
          (s.qtdEquip ? '<div class="sub">' + esc(s.qtdEquip) + ' ' + esc(s.un || 'un.') + ' por equipamento' + (s.estoque ? ' · ' + esc(s.estoque) + ' a bordo' : '') + '</div>' : '') +
          (cat ? '<div class="sub">' + esc(cat) + '</div>' : '') + '</td>' +
        '<td class="sobCots">' + (cots.length ? cots.map(c => {
          const velha = sobIdade(c) > SOB_VALIDADE_DIAS;
          return '<div class="cot' + (velha ? ' apagado' : '') + '" title="' + esc([c.obs, c.prazo, c.tipo === 'fornecedor' ? 'pesquisa direta' : c.tipo === 'nf' ? 'nota fiscal' : 'sítio eletrônico'].filter(Boolean).join(' · ')) + '">' +
            '<b>R$ ' + moeda(numBR(c.preco)) + '</b> ' + (c.link ? '<a href="' + esc(c.link) + '" target="_blank" rel="noopener">' + esc(c.loja || sobDominio(c.link)) + '</a>' : esc(c.loja)) +
            '<span class="sub"> · ' + dataBr(c.data) + (velha ? ' (mais de 6 meses)' : '') + (c.original ? ' · original' : '') + (numBR(c.frete) ? ' · frete ' + moeda(numBR(c.frete)) : '') + '</span>' +
            ' <button class="mini" data-sb="editcot" data-id="' + s.id + '" data-cot="' + c.id + '" title="Editar cotação">✎</button>' +
            '<button class="mini del" data-sb="delcot" data-id="' + s.id + '" data-cot="' + c.id + '" title="Apagar cotação">×</button></div>';
        }).join('') : '<span class="sub">Nenhuma cotação.</span>') + '</td>' +
        '<td class="num">' + (r.ref != null ? '<b>' + moeda(r.ref) + '</b><div class="sub">' + r.metodo + ' de ' + r.n + (r.n < 3 ? ' · faltam ' + (3 - r.n) : '') + '</div>' : '—') + '</td>' +
        '<td class="botoes"><button class="mini ok" data-sb="buscar" data-id="' + s.id + '" title="Montar a busca na internet com este nº de peça">Buscar</button>' +
          '<button class="mini" data-sb="cot" data-id="' + s.id + '">+ Cotação</button>' +
          '<button class="mini" data-sb="pesquisa" data-id="' + s.id + '" title="Levar as cotações à Pesquisa de preços (Obtenção)">Pesquisa</button>' +
          '<button class="mini" data-sb="editar" data-id="' + s.id + '">Editar</button>' +
          '<button class="mini del" data-sb="excluir" data-id="' + s.id + '">Excluir</button></td></tr>';
    }).join('');
    $('#vazioSob').classList.toggle('hidden', l.length > 0);
    $('#vazioSob').textContent = this.lista().length ? 'Nenhuma peça neste filtro.' :
      'Nenhuma peça cadastrada. Use a busca rápida acima e salve a cotação, ou cadastre as peças direto do catálogo do fabricante.';
    const marc = this.lista().filter(s => this.marcados.has(s.id));
    const tot = marc.reduce((a, s) => a + this.qtdComprar(s) * (this.referencia(s).ref || 0), 0);
    $('#sobResumo').innerHTML = marc.length ? '<b>' + marc.length + ' peça(s) marcada(s) · R$ ' + moeda(tot) + '</b>' +
      (marc.some(s => this.referencia(s).ref == null) ? ' <span class="alerta">há peças sem cotação válida</span>' : '') : '<span class="sub">Marque as peças para criar a dispensa.</span>';
  },

  /* ---------- cadastro ---------- */
  equipsHtml(box, marcados) {
    box.innerHTML = DB.dados.equipamentos.length ? DB.dados.equipamentos.slice().sort((a, b) => (a.tag || a.nome).localeCompare(b.tag || b.nome))
      .map(e => '<label><input type="checkbox" value="' + e.id + '"' + (marcados.includes(e.id) ? ' checked' : '') + '> ' +
        esc(e.tag ? e.tag + ' · ' + e.nome : e.nome) + '</label>').join('') : '<span class="sub">Cadastre os equipamentos na aba Manutenção.</span>';
  },
  equipsLidos(box) { return $$('input:checked', box).map(i => i.value); },
  abrir(id, preset) {
    const dlg = $('#dlgSob'), f = $('form', dlg);
    const s = id ? this.get(id) : Object.assign({ un: 'UN', equipIds: [] }, preset || {});
    preencherForm(f, s);
    this.equipsHtml($('#sobEquips'), s.equipIds || []);
    f.dataset.id = id || '';
    $('#dlgSobTit').textContent = id ? 'Sobressalente: ' + s.nome : 'Novo sobressalente';
    dlg.showModal();
  },
  salvar(f) {
    const o = lerForm(f);
    o.equipIds = this.equipsLidos($('#sobEquips'));
    const id = f.dataset.id;
    if (!id && o.pn) {
      const dup = this.lista().find(s => sobNormPn(s.pn) === sobNormPn(o.pn));
      if (dup && !confirmar('Já existe a peça ' + dup.nome + ' com o nº ' + dup.pn + '. Cadastrar outra mesmo assim?')) return false;
    }
    let reg;
    if (id) { reg = this.get(id); Object.assign(reg, o); }
    else { reg = Object.assign({ id: novoId('sob'), cotacoes: [], criado: new Date().toISOString() }, o); this.lista().push(reg); }
    reg.atualizado = new Date().toISOString();
    DB.salvar();
    toast('Peça ' + reg.nome + ' salva.');
  },
  excluir(id) {
    const s = this.get(id);
    if (!confirmar('Excluir ' + s.nome + (s.pn ? ' (' + s.pn + ')' : '') + ' e as ' + (s.cotacoes || []).length + ' cotações?')) return;
    DB.dados.sobressalentes = this.lista().filter(x => x.id !== id);
    this.marcados.delete(id);
    DB.salvar();
  },

  /* ---------- cotações ---------- */
  abrirCot(sobId, cotId, preset) {
    const dlg = $('#dlgCot'), f = $('form', dlg);
    const sel = $('[name=sobId]', f);
    sel.innerHTML = '<option value="__nova">+ nova peça</option>' + this.lista().slice().sort((a, b) => a.nome.localeCompare(b.nome))
      .map(s => '<option value="' + s.id + '">' + esc(s.nome + (s.pn ? ' · ' + s.pn : '') + (this.equipTxt(s).length ? ' · ' + this.equipTxt(s).join(', ') : '')) + '</option>').join('');
    const agora = new Date();
    const s = sobId && this.get(sobId);
    const c = s && cotId ? (s.cotacoes || []).find(x => x.id === cotId) : Object.assign({ data: hojeIso(), tipo: 'site',
      hora: String(agora.getHours()).padStart(2, '0') + ':' + String(agora.getMinutes()).padStart(2, '0') }, preset || {});
    preencherForm(f, Object.assign({}, c, { sobId: s ? s.id : '__nova' }));
    if (c.link && !c.loja) $('[name=loja]', f).value = sobDominio(c.link);
    f.dataset.cot = cotId || '';
    f.dataset.nova = preset && preset._nova ? JSON.stringify(preset._nova) : '';
    $('#dlgCotTit').textContent = cotId ? 'Editar cotação' : 'Nova cotação';
    dlg.showModal();
    (c.link ? $('[name=preco]', f) : $('[name=link]', f)).focus();
  },
  salvarCot(f) {
    const o = lerForm(f);
    if (!(numBR(o.preco) > 0)) { toast('Informe o preço.', true); return false; }
    let s = o.sobId !== '__nova' && this.get(o.sobId);
    if (!s) {
      const n = f.dataset.nova ? JSON.parse(f.dataset.nova) : {};
      const nome = n.nome || sobNomeDoLink(o.link) || 'Peça sem nome';
      s = { id: novoId('sob'), nome, pn: n.pn || '', equipIds: n.equipIds || [], un: 'UN', cotacoes: [], criado: new Date().toISOString() };
      this.lista().push(s);
    }
    const cotId = f.dataset.cot;
    delete o.sobId;
    s.cotacoes = s.cotacoes || [];
    if (cotId) Object.assign(s.cotacoes.find(x => x.id === cotId), o);
    else {
      /* mesma loja e mesmo link: atualiza o preço em vez de repetir */
      const igual = o.link && s.cotacoes.find(x => x.link === o.link);
      if (igual && confirmar('Esta peça já tem cotação deste link (R$ ' + moeda(numBR(igual.preco)) + ' em ' + dataBr(igual.data) + '). Guardar como nova cotação? (Cancelar substitui a antiga.)')) s.cotacoes.push(Object.assign({ id: novoId('cot') }, o));
      else if (igual) Object.assign(igual, o);
      else s.cotacoes.push(Object.assign({ id: novoId('cot') }, o));
    }
    s.atualizado = new Date().toISOString();
    DB.salvar();
    $('#sobLink').value = ''; $('#sobPreco').value = '';
    toast('Cotação de R$ ' + moeda(numBR(o.preco)) + ' salva em ' + s.nome + '.' + (s.pn || s.equipIds.length ? '' : ' Edite a peça para pôr o nº e o equipamento.'));
  },
  excluirCot(id, cotId) {
    const s = this.get(id);
    if (!confirmar('Apagar esta cotação?')) return;
    s.cotacoes = s.cotacoes.filter(c => c.id !== cotId);
    DB.salvar();
  },
  /* Botão "Salvar cotação" da busca rápida: liga o link à peça buscada (ou cria a peça). */
  salvarDoLink() {
    const link = $('#sobLink').value.trim();
    if (!/^https?:\/\//i.test(link)) { toast('Cole o link do produto (começando com https://).', true); return; }
    const f = $('#formSobBusca'), termo = f.elements.termo.value.trim(), eq = f.elements.equipId.value;
    /* peça escolhida pelo botão Buscar; senão a única cadastrada que bate com o termo e com o equipamento */
    const cands = this.achar(termo).filter(x => !eq || !(x.equipIds || []).length || x.equipIds.includes(eq));
    const s = (this.sel && this.get(this.sel)) || (cands.length === 1 ? cands[0] : null);
    const preset = { link, loja: sobDominio(link), preco: $('#sobPreco').value.trim() };
    if (!s) preset._nova = { nome: termo && !sobEhPn(termo) ? maiusc1(termo) : sobNomeDoLink(link), pn: sobEhPn(termo) ? termo : '', equipIds: eq ? [eq] : [] };
    this.abrirCot(s ? s.id : null, null, preset);
  },
  buscar(id) {
    const s = this.get(id), f = $('#formSobBusca');
    this.sel = id;
    f.elements.termo.value = s.pn || s.nome;
    f.elements.equipId.value = (s.equipIds || [])[0] || '';
    this.renderBusca();
    $('#sobBuscaCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    toast('Busca montada para ' + s.nome + '. Abra os sites, cole o link achado e salve.');
  },

  /* ---------- catálogo de peças ---------- */
  carregarCatalogo() {
    if (this.catalogo) return Promise.resolve(this.catalogo);
    if (!this._catalogo) this._catalogo = fetch('dados/catalogo-pecas.json').then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(j => { this.catalogo = j; return j; }).catch(e => { this._catalogo = null; throw e; });
    return this._catalogo;
  },
  async abrirCatalogo() {
    let cat = { tabelas: [] };
    try { cat = await this.carregarCatalogo(); } catch (e) { toast('Não foi possível ler os catálogos (' + e.message + '). Use “Colar linhas”.', true); }
    this.catColado = null;
    const sel = $('#sobCatTab');
    sel.innerHTML = cat.tabelas.map((t, i) => '<option value="' + i + '">' + esc(t.equipamento + ' · cat. ' + t.catalogo + ' · tab. ' + t.tabela + ' · ' + t.titulo) + '</option>').join('') +
      '<option value="colar">Linhas coladas</option>';
    this.renderCatItens();
    $('#dlgSobCat').showModal();
  },
  catTabela() {
    const v = $('#sobCatTab').value;
    if (v === 'colar') return this.catColado || { itens: [], catalogo: '', tabela: '', fabricante: '', teste: '' };
    return this.catalogo && this.catalogo.tabelas[Number(v)];
  },
  renderCatItens() {
    const t = this.catTabela();
    if (!t) { $('#sobCatItens').innerHTML = ''; return; }
    const jaPn = new Set(this.lista().map(s => sobNormPn(s.pn)));
    $('#sobCatItens').innerHTML = t.itens.length ? '<table class="tabela"><thead><tr><th><input type="checkbox" id="sobCatTodos" checked aria-label="Marcar todas"></th><th>Pos.</th><th>Nº de peça</th><th>Denominação</th><th class="num">Qtd</th><th>Obs.</th></tr></thead><tbody>' +
      t.itens.map(([pos, pn, nome, en, qtd, un, obs], i) => '<tr><td><input type="checkbox" data-catit="' + i + '" checked></td><td>' + esc(pos) + '</td><td class="mono">' + esc(pn) +
        (jaPn.has(sobNormPn(pn)) ? ' <span class="tagIA">já cadastrada</span>' : '') + '</td><td>' + esc(nome) + (en ? '<div class="sub">' + esc(en) + '</div>' : '') + '</td><td class="num">' + esc(qtd) + '</td><td class="sub">' + esc(obs) + '</td></tr>').join('') +
      '</tbody></table>' : '<p class="sub">Nenhuma linha. Cole as linhas da tabela e clique em “Ler as linhas”.</p>';
    const re = t.teste ? new RegExp(t.teste, 'i') : null;
    this.equipsHtml($('#sobCatEquips'), re ? DB.dados.equipamentos.filter(e => re.test([e.fabricante, e.modelo, e.nome].join(' '))).map(e => e.id) : []);
  },
  /* "01 4441400010 MUFLA 1" ou "4441400010;Mufla;1" → [pos, pn, nome, '', qtd, '', ''] */
  lerColado() {
    const linhas = $('#sobCatColar').value.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
    const itens = linhas.map(l => {
      const c = l.split(/\t|;/).map(x => x.trim());
      if (c.length >= 3) {
        const temPos = /^\d{1,3}$/.test(c[0]) && c.length >= 4;
        const [pos, pn, nome, qtd] = temPos ? c : [''].concat(c);
        return [pos, pn, maiusc1((nome || '').toLowerCase()), '', numBR(qtd) || 1, '', c.slice(temPos ? 4 : 3).join(' ')];
      }
      const m = l.match(/^(?:(\d{1,3})\s+)?([A-Z0-9][A-Z0-9.\-/]{4,})\s+(.+?)(?:\s+(\d+(?:[.,]\d+)?)\s*(?:[A-Z]{1,3})?)?$/i);
      return m ? [m[1] || '', m[2], maiusc1(m[3].toLowerCase()), '', numBR(m[4]) || 1, '', ''] : null;
    }).filter(Boolean);
    this.catColado = { itens, catalogo: $('#sobCatNum').value.trim(), tabela: $('#sobCatTabNum').value.trim(), fabricante: $('#sobCatFab').value.trim(), teste: '' };
    $('#sobCatTab').value = 'colar';
    this.renderCatItens();
    toast(itens.length + ' linha(s) lida(s) de ' + linhas.length + '.', itens.length < linhas.length);
  },
  importarCatalogo() {
    const t = this.catTabela(); if (!t) return false;
    const eqs = this.equipsLidos($('#sobCatEquips'));
    const idx = $$('[data-catit]:checked', $('#sobCatItens')).map(i => Number(i.dataset.catit));
    if (!idx.length) { toast('Marque ao menos uma peça.', true); return false; }
    let novas = 0, juntas = 0;
    idx.forEach(i => {
      const [pos, pn, nome, en, qtd, un, obs] = t.itens[i];
      const ja = pn && this.lista().find(s => sobNormPn(s.pn) === sobNormPn(pn));
      if (ja) {
        ja.equipIds = [...new Set((ja.equipIds || []).concat(eqs))];
        ['catalogo', 'tabela', 'pos', 'fabricante'].forEach(k => { if (!ja[k]) ja[k] = { catalogo: t.catalogo, tabela: t.tabela, pos, fabricante: t.fabricante }[k] || ''; });
        ja.atualizado = new Date().toISOString(); juntas++;
        return;
      }
      this.lista().push({ id: novoId('sob'), nome, pn, fabricante: t.fabricante || '', catalogo: t.catalogo || '', tabela: t.tabela || '', pos,
        qtdEquip: qtd ? String(qtd) : '', un: un && un !== 'EA' ? un : 'UN', espec: [en ? en : '', obs].filter(Boolean).join(' · '),
        equipIds: eqs.slice(), cotacoes: [], criado: new Date().toISOString(), atualizado: new Date().toISOString() });
      novas++;
    });
    DB.salvar();
    toast(novas + ' peça(s) cadastrada(s)' + (juntas ? ', ' + juntas + ' já existia(m) e ganhou(aram) os equipamentos' : '') + '.');
  },

  /* ---------- ligações com a pesquisa de preços e a dispensa ---------- */
  levarPesquisa(id) {
    const s = this.get(id);
    const val = this.validas(s);
    if (Precos.P.fontes.length || Precos.P.desc) Precos.guardar(true);
    Precos.dados().atual = Precos.nova({ desc: [s.nome, s.pn ? 'nº ' + s.pn : '', s.fabricante].filter(Boolean).join(' '), tipo: 'M', codigo: s.catmat || '',
      qtd: this.qtdComprar(s) || 1 });
    Precos.P.fontes = val.map(c => ({ k: 'sob-' + c.id, origem: 'site', preco: numBR(c.preco), qtd: 1, un: s.un || 'UN', orgao: c.loja || sobDominio(c.link), uf: '',
      data: c.data, hora: c.hora || '', objeto: [s.nome, s.pn, c.obs].filter(Boolean).join(' · '), desc: c.tipo === 'fornecedor' ? 'pesquisa direta com fornecedor' : c.tipo === 'nf' ? 'nota fiscal' : 'sítio eletrônico, acesso em ' + dataBr(c.data) + (c.hora ? ' às ' + c.hora : ''),
      link: c.link || '' }));
    Precos.gravar(false);
    irPara('obtencao', 'precos');
    toast(val.length + ' cotação(ões) levada(s) à pesquisa de preços.' + (val.length < (s.cotacoes || []).length ? ' As de mais de 6 meses ficaram de fora.' : ''));
  },
  criarDispensa() {
    const ls = this.lista().filter(s => this.marcados.has(s.id));
    if (!ls.length) { toast('Marque as peças na primeira coluna.', true); return; }
    const itens = ls.map(s => {
      const r = this.referencia(s), eqs = this.equipTxt(s);
      return { id: s.id, nome: maiusc1(s.nome) + (s.pn ? ' (P/N ' + s.pn + ')' : ''), marca: s.fabricante || '', catmat: s.catmat || '', un: s.un || 'UN',
        qtd: this.qtdComprar(s) || 1, preco: r.ref || 0,
        espec: [s.espec, s.pn ? 'Número de peça do fabricante ' + s.pn + (s.fabricante ? ' (' + s.fabricante + ')' : '') : '',
          s.catalogo ? 'catálogo de peças ' + s.catalogo + (s.tabela ? ', tabela ' + s.tabela : '') + (s.pos ? ', posição ' + s.pos : '') : '',
          s.outros ? 'referências: ' + s.outros : ''].filter(Boolean).join('; '),
        onde: eqs.join(', ') };
    });
    const eqIds = [...new Set(ls.flatMap(s => s.equipIds || []))].filter(id => DB.equip(id));
    const valor = itens.reduce((a, i) => a + i.qtd * i.preco, 0);
    /* "o motor ... (MCP-BB) e do motor ... (MCP-BE)": o gerador põe o "de" só no primeiro */
    const alvos = eqIds.map(id => Dispensa.dadosEquip(id).alvo);
    const base = eqIds.length === 1 ? Dispensa.dadosEquip(eqIds[0]) : { equipId: '', alvo: alvos.length ? enumerar([alvos[0]].concat(alvos.slice(1).map(contr))) : '' };
    irPara('dispensa');
    Dispensa.nova(Object.assign(base, { tipoObjeto: 'Material de consumo', catTipo: 'CATMAT', unidade: 'UN', qtd: String(itens.length),
      servicoTitulo: 'sobressalentes', carater: 'preventivo e corretivo', prazo: '30', vigencia: '6', garantia: '90',
      valor: valor.toFixed(2).replace('.', ','), itens, referencias: 'os catálogos de peças e manuais dos fabricantes' }));
    this.marcados.clear();
    toast('Dispensa criada com ' + itens.length + ' peça(s). Itens sem cotação válida ficaram com preço zero: use “Preços” em cada item.', itens.some(i => !i.preco));
  },

  csv() {
    const linhas = [['Peça', 'Nº de peça', 'Fabricante', 'Catálogo', 'Tabela', 'Posição', 'Equipamentos', 'Qtd/equip.', 'Loja', 'Preço (R$)', 'Frete (R$)', 'Data', 'Hora', 'Link', 'Observações']];
    this.filtradas().forEach(s => {
      const base = [s.nome, s.pn, s.fabricante, s.catalogo, s.tabela, s.pos, this.equipTxt(s).join(', '), s.qtdEquip];
      const cots = s.cotacoes || [];
      if (!cots.length) linhas.push(base.concat(['', '', '', '', '', '', s.espec || '']));
      cots.forEach(c => linhas.push(base.concat([c.loja, moeda(numBR(c.preco)), numBR(c.frete) ? moeda(numBR(c.frete)) : '', dataBr(c.data), c.hora || '', c.link || '', c.obs || ''])));
    });
    baixarArquivo('sobressalentes.csv', paraCsv(linhas), 'text/csv;charset=utf-8');
  },

  acao(b) {
    const id = b.dataset.id;
    switch (b.dataset.sb) {
      case 'buscar': this.buscar(id); break;
      case 'cot': this.abrirCot(id); break;
      case 'editcot': this.abrirCot(id, b.dataset.cot); break;
      case 'delcot': this.excluirCot(id, b.dataset.cot); break;
      case 'pesquisa': this.levarPesquisa(id); break;
      case 'editar': this.abrir(id); break;
      case 'excluir': this.excluir(id); break;
      case 'ver': irPara('materiais', 'sobressalentes'); $('#fSobBusca').value = this.get(id).pn || this.get(id).nome; this.render(); break;
    }
  },

  ligar() {
    const fb = $('#formSobBusca');
    fb.addEventListener('input', () => { this.sel = null; this.renderBusca(); });
    fb.addEventListener('change', () => this.renderBusca());
    fb.addEventListener('submit', e => e.preventDefault());
    $('#sobLink').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); this.salvarDoLink(); } });
    $('#btnSobSalvarLink').onclick = () => this.salvarDoLink();
    $('#btnSobNovo').onclick = () => this.abrir();
    $('#btnSobCsv').onclick = () => this.csv();
    $('#btnSobCatalogo').onclick = () => this.abrirCatalogo();
    $('#btnSobDispensa').onclick = () => this.criarDispensa();
    $('#fSobEquip').onchange = () => this.render();
    $('#fSobBusca').oninput = () => this.render();
    $('#tabSob').addEventListener('change', e => {
      const c = e.target.closest('[data-sbmarca]'); if (!c) return;
      if (c.checked) this.marcados.add(c.dataset.sbmarca); else this.marcados.delete(c.dataset.sbmarca);
      this.render();
    });
    document.addEventListener('click', e => { const b = e.target.closest('[data-sb]'); if (b) this.acao(b); });
    $('#btnSobLojas').onclick = () => {
      const f = $('#dlgSobLojas form');
      f.elements.lojas.value = this.cfg().lojas.join('\n');
      $('#dlgSobLojas').showModal();
    };
    ligarDialogo('#dlgSobLojas', f => {
      this.cfg().lojas = [...new Set(f.elements.lojas.value.split(/[\n,;]+/).map(x => sobDominio(/^https?:/i.test(x.trim()) ? x.trim() : 'https://' + x.trim()) || '').filter(Boolean))];
      DB.salvar();
    });
    ligarDialogo('#dlgSob', f => this.salvar(f));
    ligarDialogo('#dlgCot', f => this.salvarCot(f));
    const fc = $('#dlgCot form');
    $('[name=link]', fc).addEventListener('change', () => { const l = $('[name=link]', fc); if (l.value && !$('[name=loja]', fc).value) $('[name=loja]', fc).value = sobDominio(l.value); });
    $('#sobCatTab').onchange = () => this.renderCatItens();
    $('#btnSobCatLer').onclick = () => this.lerColado();
    $('#sobCatItens').addEventListener('change', e => {
      if (e.target.id === 'sobCatTodos') $$('[data-catit]', $('#sobCatItens')).forEach(i => { i.checked = e.target.checked; });
    });
    ligarDialogo('#dlgSobCat', () => this.importarCatalogo());
  }
};
