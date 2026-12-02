/* Delineamento de serviços (DS da BNVC) como checklist.
 *
 * A DS Detalhada que a Base Naval manda no orçamento traz três listas:
 *   - Etapas (serviços da própria oficina, medidos em HH, sem preço);
 *   - PST (serviços de terceiros, com preço unitário, quantidade e total);
 *   - PM (material direto, com código, unidade, preço e total).
 * Aqui cada item vira uma linha com caixa de marcar "feito" e, com os valores
 * de cada item, o CHEMAQ mostra quanto já foi executado e o saldo que resta.
 * Uma DS pode ser lida do PDF da BNVC (texto) ou do texto colado; os PDFs
 * escaneados não têm texto: aí se cola o texto do OCR ou se importa o .json.
 *
 * O total da DS (item 09) soma as taxas (TCI, TDA e TCO) sobre o material e os
 * serviços de terceiros; a Mão de Obra Direta (MOD) não entra. O valor com
 * taxas do executado é uma estimativa proporcional ao valor dos itens.
 * Os dados ficam em DB.dados.delineamentos e vão no backup e na nuvem. */
'use strict';

const DS_SECOES = {
  PST: { nome: 'Serviços de terceiros (PST)', curto: 'Serviços' },
  PM: { nome: 'Material (PM)', curto: 'Material' },
  ET: { nome: 'Etapas da oficina (HH)', curto: 'Etapas' }
};
const DS_CUSTOS = { '01': 'mod', '02': 'md', '03': 'std', '04': 'stab', '05': 'tci', '06': 'tda', '07': 'sub', '08': 'tco', '09': 'total' };

/* ───────────── leitura do texto da DS ───────────── */
const DS_VAL = '\\d{1,3}(?:\\.\\d{3})*,\\d{2}';
const DS_QTD = '\\d{1,6},\\d{3}';

/* Lê o texto (linhas) de um ou mais PDFs da DS Detalhada e devolve as DS
 * encontradas. Cada página repete o cabeçalho: os pedaços da mesma DS
 * (nº + aditamento) são juntados. Puro, sem tocar na tela (testável). */
function leDs(linhas) {
  const blocos = [];
  let b = null, modo = null, item = null, emissao = '';
  const fecha = () => { item = null; };
  linhas.forEach(bruta => {
    const l = String(bruta).replace(/\s+/g, ' ').trim();
    if (!l) return;
    let m;
    if ((m = l.match(/Emiss[aã]o:?\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i))) emissao = m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    if ((m = l.match(/Sequencial\s*\/\s*Ano da OS\s*:?\s*(\d+\s*\/\s*\d{4})/i))) {
      b = { os: m[1].replace(/\s/g, ''), ds: '', adit: '000', emissao, custos: {}, itens: [], conf: {}, desc: [] };
      blocos.push(b); modo = null; fecha();
      if ((m = l.match(/Tipo de Manuten[cç][aã]o\s*:?\s*(\S+)/i))) b.tipo = m[1];
      return;
    }
    if (!b) return;
    if ((m = l.match(/Tipo de Manuten[cç][aã]o\s*:?\s*(\S+)/i))) b.tipo = m[1];
    if ((m = l.match(/DS Detalhada N\S*\s*(\d+)/i))) b.ds = m[1];
    if ((m = l.match(/Aditamento N\S*\s*(\d+)/i))) b.adit = m[1];
    if ((m = l.match(/^Equipamento\s*:\s*(.*?)\s*[,.]?\s*(?:DS Detalhada.*)?$/i))) { b.equipamento = m[1].replace(/[\s,.-]+$/, ''); return; }
    if ((m = l.match(/^Oficina L[ií]der\s*:\s*(.*)$/i))) { b.oficina = m[1]; return; }
    if ((m = l.match(/^Descri[cç][aã]o do Servi[cç]o\s*:\s*(.*)$/i))) {
      modo = 'DESC'; b.desc.push(m[1].replace(/\s*Aditamento N\S*\s*\d+\s*$/i, '')); return;
    }
    if (/^Custo com Execu/i.test(l)) { modo = 'CUSTO'; return; }
    if (/^Etapas\s+Oficina/i.test(l)) { modo = 'ET'; fecha(); return; }
    if (/^PST\s+Descri/i.test(l)) { modo = 'PST'; fecha(); return; }
    if (/^PM\s+Oficina/i.test(l)) { modo = 'PM'; fecha(); return; }
    if (modo === 'DESC') { b.desc.push(l); return; }
    if ((m = l.match(new RegExp('^(0[1-9])\\s*-\\s*.*?(?:R\\$\\s*)?(' + DS_VAL + ')$')))) { b.custos[DS_CUSTOS[m[1]]] = numBR(m[2]); return; }
    if ((m = l.match(/^Total\s*:\s*(.*)$/i))) {
      if (modo === 'ET') { const h = m[1].match(/^(\d+)/); if (h) b.conf.ET = +h[1]; }
      else if (modo === 'PST' || modo === 'PM') { const v = m[1].match(new RegExp(DS_VAL)); if (v) b.conf[modo] = numBR(v[0]); }
      modo = null; fecha(); return;
    }
    if (modo !== 'ET' && modo !== 'PST' && modo !== 'PM') return;
    if (/^DS Detalhada para MB|^GERENTE|^Assinatura/i.test(l)) { modo = null; fecha(); return; }
    if ((m = l.match(/^Fornecedor\s*:\s*(.*)$/i))) { if (item) item.fornecedor = m[1]; return; }
    if (modo === 'ET' && (m = l.match(/^(\d{3})\s+(\d{2}\.\d{2})\s+(.*)$/))) {
      item = { sec: 'ET', n: m[1], oficina: m[2], txt: [m[3]] }; b.itens.push(item); return;
    }
    if (modo === 'PST' && (m = l.match(/^(\d{4})\s+(\D.*)$/))) {
      item = { sec: 'PST', n: m[1], txt: [m[2]] }; b.itens.push(item); return;
    }
    if (modo === 'PM' && (m = l.match(/^(\d{4})\s+(\d{2}\.\d{2})\s+(\S+)\s+(.*)$/))) {
      item = { sec: 'PM', n: m[1], oficina: m[2], codigo: m[3], txt: [m[4]] }; b.itens.push(item); return;
    }
    if (item) item.txt.push(l);
  });

  /* Separa preço, quantidade e total (e a unidade, no material) do texto do item. */
  const trio = un => new RegExp((un ? '(?:\\b([A-Z]{2})\\s*\\|?\\s*)?' : '()') + '(' + DS_VAL + ')\\s+(' + DS_QTD + ')\\s*\\|?\\s*(' + DS_VAL + ')');
  blocos.forEach(bl => bl.itens.forEach(it => {
    let txt = it.txt.join(' ');
    if (it.sec === 'ET') {
      for (const t of it.txt) { const h = t.match(/\s(\d{1,4})$/); if (h) { it.hh = +h[1]; break; } }
      if (it.hh != null) txt = txt.replace(new RegExp('\\s' + it.hh + '(\\s|$)'), ' ');
    } else {
      const m = txt.match(trio(it.sec === 'PM'));
      if (m) {
        if (it.sec === 'PM' && m[1]) it.un = m[1];
        it.preco = numBR(m[2]); it.qtd = numBR(m[3]); it.total = numBR(m[4]);
        txt = txt.replace(m[0], ' ');
      }
    }
    it.desc = txt.replace(/\s+/g, ' ').replace(/\s+([,.])/g, '$1').trim();
    delete it.txt;
  }));

  /* Junta as páginas da mesma DS. */
  const out = [];
  blocos.forEach(bl => {
    const chave = (bl.ds || '?') + '/' + bl.adit + '/' + bl.os;
    let d = out.find(x => x._chave === chave);
    if (!d) {
      d = { _chave: chave, ds: bl.ds, adit: bl.adit, os: bl.os, tipo: bl.tipo || '', emissao: bl.emissao || '', equipamento: bl.equipamento || '',
        oficina: bl.oficina || '', descricao: bl.desc.join(' ').replace(/\s+/g, ' ').replace(/-\s+(?=[a-zà-ú])/gi, '').trim(), custos: {}, itens: [], conf: {} };
      out.push(d);
    }
    ['tipo', 'emissao', 'equipamento', 'oficina'].forEach(k => { if (!d[k] && bl[k]) d[k] = bl[k]; });
    Object.keys(bl.custos).forEach(k => { if (d.custos[k] == null) d.custos[k] = bl.custos[k]; });
    Object.assign(d.conf, bl.conf);
    bl.itens.forEach(it => { if (!d.itens.some(x => x.sec === it.sec && x.n === it.n)) d.itens.push(it); });
  });
  out.forEach(d => delete d._chave);
  return out;
}

/* ───────────── contas ───────────── */
const dsValorItem = it => it.total != null ? it.total : (it.preco != null && it.qtd != null ? it.preco * it.qtd : 0);
function dsExecItem(it) {
  if (it.feito) return dsValorItem(it);
  if (it.qtdFeita && it.preco != null) return Math.min(it.qtdFeita, it.qtd || it.qtdFeita) * it.preco;
  return 0;
}
/* Resumo de uma DS: valores dos itens (PST + PM), executado, saldo, HH e a
 * estimativa com taxas (proporcional ao total 09). */
function dsResumo(d) {
  const r = { itens: 0, exec: 0, n: 0, feitos: 0, hh: 0, hhFeito: 0, sec: {} };
  Object.keys(DS_SECOES).forEach(s => { r.sec[s] = { valor: 0, exec: 0, n: 0, feitos: 0, hh: 0, hhFeito: 0 }; });
  (d.itens || []).forEach(it => {
    const s = r.sec[it.sec] || r.sec.PST;
    s.n++; r.n++;
    if (it.feito) { s.feitos++; r.feitos++; }
    if (it.sec === 'ET') { s.hh += it.hh || 0; if (it.feito) s.hhFeito += it.hh || 0; return; }
    const v = dsValorItem(it), e = dsExecItem(it);
    s.valor += v; s.exec += e; r.itens += v; r.exec += e;
  });
  r.hh = r.sec.ET.hh; r.hhFeito = r.sec.ET.hhFeito;
  r.saldo = r.itens - r.exec;
  r.frac = r.itens ? r.exec / r.itens : (r.n ? r.feitos / r.n : 0);
  const tot = d.custos && d.custos.total;
  r.total = tot != null ? tot : r.itens;
  r.execTaxas = r.itens ? r.total * r.exec / r.itens : 0;
  r.saldoTaxas = r.total - r.execTaxas;
  return r;
}
/* Conferência da leitura: soma dos itens contra o "Total" impresso de cada lista. */
function dsConfere(d) {
  const r = dsResumo(d), out = [];
  ['PST', 'PM'].forEach(s => {
    if (d.conf && d.conf[s] != null) out.push({ sec: s, ok: Math.abs(r.sec[s].valor - d.conf[s]) < 0.05, lido: r.sec[s].valor, impresso: d.conf[s] });
  });
  if (d.conf && d.conf.ET != null) out.push({ sec: 'ET', ok: r.sec.ET.hh === d.conf.ET, lido: r.sec.ET.hh, impresso: d.conf.ET, hh: true });
  return out;
}

/* ───────────── tela ───────────── */
const Delin = {
  atual: null,
  fSit: 'abertas',
  lido: [],

  lista() { return DB.dados.delineamentos || (DB.dados.delineamentos = []); },
  get(id) { return this.lista().find(d => d.id === id) || null; },
  nome(d) { return 'DS ' + (d.ds || 's/nº') + (d.adit && d.adit !== '000' ? ' adit. ' + d.adit : '') + ' · OS ' + (d.os || '—'); },
  daOs(osId) { return this.lista().filter(d => d.osId === osId); },

  render() {
    if (!$('#tabDs')) return;
    const todos = this.lista();
    const l = todos.filter(d => {
      const r = dsResumo(d);
      return this.fSit === '' || (this.fSit === 'abertas' ? r.feitos < r.n || !r.n : r.n && r.feitos === r.n);
    }).sort((a, b) => (b.emissao || '').localeCompare(a.emissao || '') || (b.ds || '').localeCompare(a.ds || ''));
    $('#nDs').textContent = todos.length;
    let tot = 0, exec = 0;
    todos.forEach(d => { const r = dsResumo(d); tot += r.total; exec += r.execTaxas; });
    $('#dsResumoGeral').innerHTML = todos.length
      ? 'Em ' + todos.length + (todos.length === 1 ? ' DS' : ' DS') + ': R$ ' + moeda(tot) + ' orçados (total 09), R$ ' + moeda(exec) +
        ' executados e <b>R$ ' + moeda(tot - exec) + ' de saldo</b> (valores com taxas, proporcionais aos itens feitos).'
      : '';
    $('#tabDs tbody').innerHTML = l.map(d => {
      const r = dsResumo(d), os = d.osId && DB.dados.os.find(o => o.id === d.osId);
      return '<tr' + (this.atual === d.id ? ' class="realce"' : '') + '><td class="mono nowrap">' + gancho('dsd', d.id, 'DS ' + esc(d.ds || 's/nº'), 'Abrir o checklist') +
          (d.adit && d.adit !== '000' ? '<div class="sub">aditamento ' + esc(d.adit) + '</div>' : '') + '<div class="sub">OS ' + esc(d.os || '—') + '</div></td>' +
        '<td>' + (d.equipId ? linkEquip(d.equipId) : esc(d.equipamento || '')) + '<div class="sub ds-desc">' + esc(d.descricao || '') + '</div>' +
          (os ? '<div class="sub">Ligada a ' + ganchoOs(os) + '</div>' : '') + '</td>' +
        '<td>' + dsBarra(r) + '<div class="sub">' + r.feitos + ' de ' + r.n + ' itens' + (r.hh ? ' · ' + fmt(r.hhFeito) + '/' + fmt(r.hh) + ' HH' : '') + '</div></td>' +
        '<td class="num">' + moeda(r.total) + '</td><td class="num">' + moeda(r.execTaxas) + '</td><td class="num"><b>' + moeda(r.saldoTaxas) + '</b></td>' +
        '<td class="botoes"><button class="mini ok" data-dsl="abrir" data-id="' + d.id + '">Checklist</button></td></tr>';
    }).join('');
    $('#vazioDs').classList.toggle('hidden', l.length > 0);
    $('#vazioDs').textContent = todos.length ? 'Nenhuma DS neste filtro.'
      : 'Nenhuma DS cadastrada. Use “Ler PDF da DS” com o PDF da DS Detalhada da BNVC (ou cole o texto), e cada item vira uma linha para marcar.';
    if (this.atual && !this.get(this.atual)) this.atual = null;
    this.renderDetalhe();
  },

  renderDetalhe() {
    const card = $('#dsDetalhe');
    const d = this.atual && this.get(this.atual);
    card.classList.toggle('hidden', !d);
    if (!d) return;
    const r = dsResumo(d);
    const c = d.custos || {};
    const conf = dsConfere(d);
    $('#dsTit').textContent = this.nome(d);
    opcoesEquip($('#dsEquip'), '— equipamento do CHEMAQ —');
    $('#dsEquip').value = d.equipId || '';
    $('#dsOs').innerHTML = '<option value="">— OS do CHEMAQ —</option>' + DB.dados.os.slice().sort((a, b) => (b.data || '').localeCompare(a.data || ''))
      .map(o => '<option value="' + o.id + '">' + esc('OS ' + o.numero + ' · ' + DB.nomeEquip(o.equipId) + ' · ' + (o.descricao || '').slice(0, 60)) + '</option>').join('');
    $('#dsOs').value = d.osId || '';
    $('#dsCab').innerHTML =
      '<p class="ds-descricao">' + esc(d.descricao || '') + '</p>' +
      '<div class="lida"><div class="campos">' +
        [['OS da BNVC', d.os], ['Tipo', d.tipo], ['Emissão', d.emissao ? dataBr(d.emissao) : ''], ['Equipamento (DS)', d.equipamento], ['Oficina líder', d.oficina],
          ['MOD (fora do total)', c.mod != null ? 'R$ ' + moeda(c.mod) : ''], ['Material (02)', c.md != null ? 'R$ ' + moeda(c.md) : ''],
          ['Terceiros (03)', c.std != null ? 'R$ ' + moeda(c.std) : ''], ['Taxas (05+06+08)', [c.tci, c.tda, c.tco].some(v => v != null) ? 'R$ ' + moeda((c.tci || 0) + (c.tda || 0) + (c.tco || 0)) : '']]
          .filter(x => x[1]).map(x => '<div>' + esc(x[0]) + '<b>' + esc(x[1]) + '</b></div>').join('') +
      '</div></div>' +
      (conf.length ? '<p class="hint">' + conf.map(k => k.ok
        ? '<span class="selo-st st-emdia">' + DS_SECOES[k.sec].curto + ' confere</span>'
        : '<span class="selo-st st-vencida" title="Soma lida ' + (k.hh ? k.lido + ' HH' : 'R$ ' + moeda(k.lido)) + ', impresso ' + (k.hh ? k.impresso + ' HH' : 'R$ ' + moeda(k.impresso)) + '">' +
          DS_SECOES[k.sec].curto + ': soma ' + (k.hh ? k.lido + ' HH' : 'R$ ' + moeda(k.lido)) + ' ≠ ' + (k.hh ? k.impresso + ' HH' : 'R$ ' + moeda(k.impresso)) + '</span>').join(' ') +
        (conf.every(k => k.ok) ? '' : ' <span class="alerta">Confira os itens com o PDF: algum valor foi lido errado ou falta item.</span>') + '</p>' : '');
    $('#dsKpis').innerHTML =
      kpi('Valor da DS', moeda(r.total), 'R$', c.total != null ? 'total 09, com taxas' : 'soma dos itens') +
      kpi('Executado', moeda(r.execTaxas), 'R$', fmt(r.frac * 100) + '% · itens R$ ' + moeda(r.exec)) +
      kpi('Saldo remanescente', moeda(r.saldoTaxas), 'R$', 'itens R$ ' + moeda(r.saldo), false) +
      kpi('Itens feitos', r.feitos + '/' + r.n, '', r.hh ? fmt(r.hhFeito) + ' de ' + fmt(r.hh) + ' HH da oficina' : (r.n - r.feitos) + ' faltando');

    const secoes = ['PST', 'PM', 'ET'].filter(s => d.itens.some(it => it.sec === s));
    $('#dsListas').innerHTML = secoes.map(s => {
      const its = d.itens.filter(it => it.sec === s), rs = r.sec[s], et = s === 'ET';
      return '<div class="ds-sec"><div class="cab"><h3 class="ds-h">' + DS_SECOES[s].nome + ' <span class="n">' + rs.feitos + '/' + rs.n + '</span></h3>' +
        '<div class="acoes"><span class="sub">' + (et ? fmt(rs.hhFeito) + ' de ' + fmt(rs.hh) + ' HH' : 'feito R$ ' + moeda(rs.exec) + ' · saldo R$ ' + moeda(rs.valor - rs.exec)) + '</span>' +
        '<button class="mini" data-dsl="todos" data-sec="' + s + '">Marcar todos</button><button class="mini" data-dsl="nenhum" data-sec="' + s + '">Desmarcar</button></div></div>' +
        '<ul class="ds-lista">' + its.map(it => {
          const parcial = !it.feito && it.qtdFeita > 0;
          return '<li class="' + (it.feito ? 'feito' : parcial ? 'parcial' : '') + '">' +
            '<label class="ds-ck"><input type="checkbox" data-dsck="' + it.id + '"' + (it.feito ? ' checked' : '') + ' aria-label="Item ' + esc(it.n) + ' feito"></label>' +
            '<div class="ds-txt"><span class="mono ds-n">' + esc(it.n) + '</span> ' + esc(it.desc) +
              '<div class="sub">' + [it.codigo ? 'cód. ' + esc(it.codigo) : '', it.fornecedor ? esc(it.fornecedor) : '',
                it.feito && it.data ? 'feito em ' + dataBr(it.data) : '', parcial ? 'parcial: ' + fmt(it.qtdFeita, 3).replace(/,?0+$/, '') + ' de ' + fmt(it.qtd, 3).replace(/,?0+$/, '') : '',
                it.obs ? esc(it.obs) : ''].filter(Boolean).join(' · ') + '</div></div>' +
            '<div class="ds-val">' + (et ? '<b>' + fmt(it.hh || 0) + '</b> HH'
              : '<b>' + moeda(dsValorItem(it)) + '</b><div class="sub">' + (it.qtd != null ? fmt(it.qtd, 3).replace(/,?0+$/, '') + (it.un ? ' ' + esc(it.un) : '') + ' × ' + moeda(it.preco) : '') + '</div>') + '</div>' +
            '<button class="mini" data-dsl="item" data-it="' + it.id + '" title="Data, parcial, observação ou corrigir o item">…</button></li>';
        }).join('') + '</ul></div>';
    }).join('') || '<p class="vazio">Esta DS ainda não tem itens. Use “Novo item”.</p>';
  },

  abrir(id) {
    this.atual = id;
    this.render();
    const c = $('#dsDetalhe');
    if (c && c.scrollIntoView) c.scrollIntoView({ behavior: 'smooth', block: 'start' });
  },

  marcar(itId, feito) {
    const d = this.get(this.atual); if (!d) return;
    const it = d.itens.find(x => x.id === itId); if (!it) return;
    it.feito = feito;
    it.data = feito ? (it.data || hojeIso()) : '';
    if (feito) it.qtdFeita = null;
    this.gravar(d);
  },
  marcarSecao(sec, feito) {
    const d = this.get(this.atual); if (!d) return;
    d.itens.filter(it => it.sec === sec).forEach(it => {
      if (!!it.feito === feito) return;
      it.feito = feito; it.data = feito ? hojeIso() : ''; if (feito) it.qtdFeita = null;
    });
    this.gravar(d);
  },
  gravar(d) {
    d.atualizado = new Date().toISOString();
    DB.salvar();
  },

  /* Lança as DS lidas. Se a DS (nº + aditamento) já existe, troca os itens mas
   * mantém o que já foi marcado (pelo número do item). */
  lancar(lidas) {
    let novas = 0, atual = 0, ultimo = null;
    lidas.forEach(x => {
      const itens = (x.itens || []).map(it => Object.assign({ id: novoId('dsi'), feito: false, data: '', qtdFeita: null, obs: '' }, it));
      let d = this.lista().find(y => y.ds && y.ds === x.ds && (y.adit || '000') === (x.adit || '000'));
      if (d) {
        itens.forEach(it => {
          const v = d.itens.find(o => o.sec === it.sec && o.n === it.n);
          if (v) Object.assign(it, { id: v.id, feito: v.feito, data: v.data, qtdFeita: v.qtdFeita, obs: v.obs });
        });
        Object.assign(d, { os: x.os, tipo: x.tipo, emissao: x.emissao, equipamento: x.equipamento, oficina: x.oficina, descricao: x.descricao,
          custos: x.custos || {}, conf: x.conf || {}, itens });
        atual++;
      } else {
        d = { id: novoId('ds'), ds: x.ds || '', adit: x.adit || '000', os: x.os || '', tipo: x.tipo || '', emissao: x.emissao || '',
          equipamento: x.equipamento || '', oficina: x.oficina || '', descricao: x.descricao || '', custos: x.custos || {}, conf: x.conf || {},
          equipId: x.equipId || this.adivinhaEquip(x.equipamento), osId: '', itens, criado: new Date().toISOString() };
        this.lista().push(d); novas++;
      }
      d.atualizado = new Date().toISOString();
      ultimo = d.id;
    });
    this.atual = ultimo;
    DB.salvar();
    toast((novas ? novas + (novas === 1 ? ' DS nova' : ' DS novas') : '') + (novas && atual ? ' e ' : '') +
      (atual ? atual + (atual === 1 ? ' DS atualizada (marcas mantidas)' : ' DS atualizadas (marcas mantidas)') : '') + '.');
  },
  /* Equipamento do CHEMAQ pela tag citada na DS (MCA de BB, MCP BE…). */
  adivinhaEquip(txt) {
    const t = String(txt || '').toUpperCase();
    const tipo = (t.match(/\b(MCA|MCP)\b/) || [])[1];
    if (!tipo) return '';
    const bordo = /\bBB\b/.test(t) ? 'BB' : /\bBE\b/.test(t) ? 'BE' : '';
    if (!bordo) return '';
    const e = DB.dados.equipamentos.find(x => new RegExp('^' + tipo + '.*' + bordo, 'i').test(x.tag || ''));
    return e ? e.id : '';
  },

  /* ---------- leitura: PDF, texto colado ou .json ---------- */
  async lerArquivos(files) {
    const st = $('#dsStatus');
    st.textContent = 'Lendo ' + files.length + ' arquivo(s)…';
    const lidas = [], erros = [];
    for (const f of files) {
      try {
        if (/\.json$/i.test(f.name)) {
          const j = JSON.parse(await f.text());
          const l = Array.isArray(j) ? j : (j.delineamentos || [j]);
          if (!l.every(x => x && Array.isArray(x.itens))) throw new Error('o .json não tem DS com itens');
          lidas.push(...l);
        } else {
          const linhas = /\.pdf$/i.test(f.name) ? await linhasDoPdf(await f.arrayBuffer()) : (await f.text()).split(/\r?\n/);
          const r = leDs(linhas);
          if (!r.length) throw new Error(linhas.length < 5 ? 'o PDF não tem texto (é escaneado). Cole o texto do OCR em “Colar texto”.' : 'não achei uma DS Detalhada no texto');
          lidas.push(...r);
        }
      } catch (e) { erros.push(f.name + ': ' + e.message); }
    }
    this.mostraLidas(lidas, erros);
  },
  lerTexto(txt) { this.mostraLidas(leDs(String(txt || '').split(/\r?\n/)), []); },
  mostraLidas(lidas, erros) {
    /* A mesma DS lida duas vezes (PDF e .json, por exemplo): fica a última. */
    const chave = d => (d.ds || '?') + '/' + (d.adit || '000');
    lidas = lidas.filter((d, i) => !d.ds || !lidas.slice(i + 1).some(x => chave(x) === chave(d)));
    this.lido = lidas;
    const st = $('#dsStatus');
    st.innerHTML = (lidas.length ? lidas.length + (lidas.length === 1 ? ' DS lida.' : ' DS lidas.') + ' Confira e clique em Lançar.' : 'Nenhuma DS lida.') +
      erros.map(e => '<div class="alerta">' + esc(e) + '</div>').join('');
    $('#dsLote').classList.toggle('hidden', !lidas.length);
    $('#dsLoteLista').innerHTML = lidas.map(d => {
      const r = dsResumo(d), conf = dsConfere(d), existe = this.lista().some(y => y.ds && y.ds === d.ds && (y.adit || '000') === (d.adit || '000'));
      return '<li><span><b>DS ' + esc(d.ds || 's/nº') + '</b>' + (d.adit && d.adit !== '000' ? ' adit. ' + esc(d.adit) : '') + ' · OS ' + esc(d.os || '—') + ' · ' + esc(d.equipamento || '') +
        '<div class="sub">' + ['PST', 'PM', 'ET'].filter(s => r.sec[s].n).map(s => r.sec[s].n + ' ' + DS_SECOES[s].curto.toLowerCase()).join(', ') +
        ' · itens R$ ' + moeda(r.itens) + (d.custos && d.custos.total != null ? ' · total 09 R$ ' + moeda(d.custos.total) : '') + '</div>' +
        '<div class="sub">' + conf.map(k => k.ok ? '<span class="selo-st st-emdia">' + DS_SECOES[k.sec].curto + ' confere</span>'
          : '<span class="selo-st st-vencida">' + DS_SECOES[k.sec].curto + ' não confere</span>').join(' ') +
          (existe ? ' <span class="selo-st st-avencer">já cadastrada: atualiza mantendo as marcas</span>' : '') + '</div></span></li>';
    }).join('');
  },

  /* ---------- janelas ---------- */
  abrirItem(itId) {
    const d = this.get(this.atual); if (!d) return;
    const it = itId ? d.itens.find(x => x.id === itId) : { sec: 'PST', n: '', desc: '', preco: null, qtd: 1, total: null, feito: false };
    const f = $('#dlgDsItem form');
    preencherForm(f, {
      sec: it.sec, n: it.n, desc: it.desc, fornecedor: it.fornecedor || '', un: it.un || '', codigo: it.codigo || '',
      preco: it.preco != null ? moeda(it.preco) : '', qtd: it.qtd != null ? String(it.qtd).replace('.', ',') : '',
      hh: it.hh != null ? it.hh : '', feito: !!it.feito, data: it.data || '', qtdFeita: it.qtdFeita ? String(it.qtdFeita).replace('.', ',') : '', obs: it.obs || ''
    });
    f.dataset.it = itId || '';
    $('#dlgDsItemTit').textContent = itId ? 'Item ' + it.n : 'Novo item';
    $('#btnDsItemExcluir').classList.toggle('hidden', !itId);
    $('#dlgDsItem').showModal();
  },
  gravarItem(f) {
    const d = this.get(this.atual); if (!d) return;
    const v = lerForm(f);
    if (!v.desc.trim()) { toast('Descreva o item.', true); return false; }
    let it = f.dataset.it && d.itens.find(x => x.id === f.dataset.it);
    if (!it) { it = { id: novoId('dsi') }; d.itens.push(it); }
    const preco = numBR(v.preco), qtd = numBR(v.qtd), qf = numBR(v.qtdFeita);
    const mudouValor = it.preco !== preco || it.qtd !== qtd;
    Object.assign(it, { sec: v.sec, n: v.n.trim() || String(d.itens.filter(x => x.sec === v.sec).length).padStart(v.sec === 'ET' ? 3 : 4, '0'),
      desc: v.desc.trim(), fornecedor: v.fornecedor.trim(), un: v.un.trim(), codigo: v.codigo.trim(), obs: v.obs.trim(),
      preco, qtd, hh: v.sec === 'ET' ? num(v.hh) : null, feito: !!v.feito, data: v.feito ? (v.data || hojeIso()) : '',
      qtdFeita: v.feito ? null : (qf && qf > 0 ? qf : null) });
    if (mudouValor || it.total == null) it.total = preco != null && qtd != null ? Math.round(preco * qtd * 100) / 100 : null;
    this.gravar(d);
  },
  excluirItem() {
    const d = this.get(this.atual), id = $('#dlgDsItem form').dataset.it;
    if (!d || !id || !confirmar('Excluir este item da DS?')) return;
    d.itens = d.itens.filter(x => x.id !== id);
    $('#dlgDsItem').close();
    this.gravar(d);
  },
  abrirCab(nova) {
    const d = nova ? { ds: '', adit: '000', os: '', tipo: '', emissao: hojeIso(), equipamento: '', descricao: '', custos: {} } : this.get(this.atual);
    if (!d) return;
    const f = $('#dlgDsCab form'), c = d.custos || {};
    preencherForm(f, { ds: d.ds, adit: d.adit, os: d.os, tipo: d.tipo, emissao: d.emissao, equipamento: d.equipamento, descricao: d.descricao,
      total: c.total != null ? moeda(c.total) : '', mod: c.mod != null ? moeda(c.mod) : '' });
    f.dataset.nova = nova ? '1' : '';
    $('#dlgDsCabTit').textContent = nova ? 'Nova DS' : this.nome(d);
    $('#dlgDsCab').showModal();
  },
  gravarCab(f) {
    const v = lerForm(f);
    let d;
    if (f.dataset.nova) {
      d = { id: novoId('ds'), itens: [], custos: {}, conf: {}, equipId: '', osId: '', criado: new Date().toISOString() };
      this.lista().push(d); this.atual = d.id;
    } else d = this.get(this.atual);
    if (!d) return;
    Object.assign(d, { ds: v.ds.trim(), adit: v.adit.trim() || '000', os: v.os.trim(), tipo: v.tipo.trim(), emissao: v.emissao,
      equipamento: v.equipamento.trim(), descricao: v.descricao.trim() });
    d.custos = Object.assign({}, d.custos, { total: numBR(v.total), mod: numBR(v.mod) });
    if (!d.equipId) d.equipId = this.adivinhaEquip(d.equipamento);
    this.gravar(d);
  },
  excluir() {
    const d = this.get(this.atual);
    if (!d || !confirmar('Excluir o checklist da ' + this.nome(d) + ' com todas as marcações?')) return;
    DB.dados.delineamentos = this.lista().filter(x => x.id !== d.id);
    this.atual = null;
    DB.salvar();
  },
  csv() {
    const d = this.get(this.atual); if (!d) return;
    const linhas = [['Lista', 'Nº', 'Descrição', 'Un', 'Preço', 'Qtd', 'Total', 'HH', 'Feito', 'Data', 'Executado', 'Saldo', 'Obs']];
    d.itens.forEach(it => {
      const e = it.sec === 'ET' ? '' : dsExecItem(it);
      linhas.push([DS_SECOES[it.sec].curto, it.n, it.desc, it.un || '', it.preco != null ? moeda(it.preco) : '', it.qtd != null ? String(it.qtd).replace('.', ',') : '',
        it.sec === 'ET' ? '' : moeda(dsValorItem(it)), it.hh != null ? it.hh : '', it.feito ? 'sim' : (it.qtdFeita ? 'parcial' : 'não'), it.data ? dataBr(it.data) : '',
        e === '' ? '' : moeda(e), e === '' ? '' : moeda(dsValorItem(it) - e), it.obs || '']);
    });
    const r = dsResumo(d);
    linhas.push([], ['Valor da DS (total 09)', '', '', '', '', '', moeda(r.total)], ['Executado (com taxas, proporcional)', '', '', '', '', '', moeda(r.execTaxas)],
      ['Saldo remanescente', '', '', '', '', '', moeda(r.saldoTaxas)]);
    baixarArquivo('DS-' + (d.ds || 'sn') + '-checklist.csv', paraCsv(linhas), 'text/csv;charset=utf-8');
  },

  ligar() {
    if (!$('#tabDs')) return;
    $('#fDsSit').addEventListener('click', e => {
      const b = e.target.closest('[data-dssit]'); if (!b) return;
      this.fSit = b.dataset.dssit;
      $$('#fDsSit [data-dssit]').forEach(x => x.setAttribute('aria-pressed', x === b));
      this.render();
    });
    $('#dsArquivo').addEventListener('change', e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) this.lerArquivos(fs); });
    $('#btnDsColar').onclick = () => { $('#dsTexto').value = ''; $('#dlgDsColar').showModal(); };
    $('#btnDsNova').onclick = () => this.abrirCab(true);
    $('#btnDsLancar').onclick = () => { if (this.lido.length) { this.lancar(this.lido); this.lido = []; $('#dsLote').classList.add('hidden'); $('#dsStatus').textContent = ''; } };
    $('#btnDsDescartar').onclick = () => { this.lido = []; $('#dsLote').classList.add('hidden'); $('#dsStatus').textContent = ''; };
    $('#btnDsFechar').onclick = () => { this.atual = null; this.render(); };
    $('#btnDsEditar').onclick = () => this.abrirCab(false);
    $('#btnDsNovoItem').onclick = () => this.abrirItem(null);
    $('#btnDsCsv').onclick = () => this.csv();
    $('#btnDsExcluir').onclick = () => this.excluir();
    $('#btnDsItemExcluir').onclick = () => this.excluirItem();
    $('#dsEquip').onchange = e => { const d = this.get(this.atual); if (d) { d.equipId = e.target.value; this.gravar(d); } };
    $('#dsOs').onchange = e => { const d = this.get(this.atual); if (d) { d.osId = e.target.value; this.gravar(d); } };
    $('#tab-manutencao').addEventListener('change', e => {
      const c = e.target.closest('[data-dsck]'); if (c) this.marcar(c.dataset.dsck, c.checked);
    });
    $('#tab-manutencao').addEventListener('click', e => {
      const b = e.target.closest('[data-dsl]'); if (!b) return;
      const a = b.dataset.dsl;
      if (a === 'abrir') this.abrir(b.dataset.id);
      else if (a === 'todos') this.marcarSecao(b.dataset.sec, true);
      else if (a === 'nenhum') this.marcarSecao(b.dataset.sec, false);
      else if (a === 'item') this.abrirItem(b.dataset.it);
    });
    ligarDialogo('#dlgDsItem', f => this.gravarItem(f));
    ligarDialogo('#dlgDsCab', f => this.gravarCab(f));
    ligarDialogo('#dlgDsColar', () => {
      const t = $('#dsTexto').value;
      if (!t.trim()) { toast('Cole o texto da DS.', true); return false; }
      this.lerTexto(t);
    });
  }
};

/* Barrinha de progresso (valor executado / valor dos itens). */
function dsBarra(r) {
  const p = Math.max(0, Math.min(100, Math.round(r.frac * 100)));
  return '<div class="ds-barra" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + p + '" title="' + p + '% executado"><i style="width:' + p + '%"></i><span>' + p + '%</span></div>';
}

if (typeof module !== 'undefined') module.exports = { leDs, dsResumo, dsConfere };
