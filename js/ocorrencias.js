/* Ocorrências: o livro de novidades e avarias da Divisão de Máquinas.
 * Qualquer coisa nova vai aqui (avaria, anormalidade, novidade, observação),
 * com o equipamento, a condição em que ele ficou e as providências tomadas até
 * resolver. As ocorrências entram no Histórico junto com as OS concluídas, no
 * backup e na nuvem (ficam em DB.dados.ocorrencias). Uma OS aberta a partir
 * da ocorrência fica ligada a ela: concluir a OS resolve a ocorrência. */
'use strict';

const TIPOS_OCO = ['Avaria', 'Anormalidade', 'Novidade', 'Observação'];
const CONDICOES_OCO = ['Operando', 'Operando com restrição', 'Inoperante'];

function ocoEquipTxt(oc) { return oc.equipId ? linkEquip(oc.equipId) : '<span class="sub">Geral</span>'; }
function ocoNomeEquip(oc) { return oc.equipId ? DB.nomeEquip(oc.equipId) : 'Geral'; }
function seloCondicao(c) {
  if (c === 'Inoperante') return '<span class="selo-st st-vencida">Inoperante</span>';
  if (c === 'Operando com restrição') return '<span class="selo-st st-avencer">Com restrição</span>';
  return '';
}
function seloOco(oc) {
  return oc.status === 'Resolvida' ? '<span class="selo-st st-emdia">Resolvida</span>' : '<span class="selo-st st-avencer">Aberta</span>';
}

const Ocor = {
  fStatus: 'Aberta',

  lista() { return DB.dados.ocorrencias || (DB.dados.ocorrencias = []); },
  get(id) { return this.lista().find(o => o.id === id) || null; },
  abertas() { return this.lista().filter(o => o.status !== 'Resolvida'); },
  proximoNumero() {
    DB.dados.seqOco = (DB.dados.seqOco || 0) + 1;
    return String(DB.dados.seqOco).padStart(4, '0') + '/' + new Date().getFullYear();
  },
  /* Do mais recente para o mais antigo (data e hora da ocorrência). */
  ordenar(l) {
    return l.sort((a, b) => ((b.data || '') + (b.hora || '')).localeCompare((a.data || '') + (a.hora || '')) ||
      (b.numero || '').localeCompare(a.numero || ''));
  },
  texto(oc) { return [oc.numero, oc.descricao, oc.providencias, oc.responsavel, oc.tipo, ocoNomeEquip(oc)].join(' ').toLowerCase(); },

  filtradas() {
    const fEq = $('#fOcoEquip').value;
    const busca = $('#fOcoBusca').value.trim().toLowerCase();
    return this.ordenar(this.lista().filter(o =>
      (!this.fStatus || (this.fStatus === 'Aberta' ? o.status !== 'Resolvida' : o.status === 'Resolvida')) &&
      (!fEq || (fEq === '-' ? !o.equipId : o.equipId === fEq)) &&
      (!busca || this.texto(o).includes(busca))));
  },

  render() {
    opcoesEquip($('#fOcoEquip'), 'Todos os equipamentos');
    const fEq = $('#fOcoEquip');
    if (!fEq.querySelector('option[value="-"]')) fEq.insertBefore(new Option('Geral (sem equipamento)', '-'), fEq.options[1] || null);
    const l = this.filtradas();
    const ab = this.abertas();
    $('#nOco').textContent = ab.length + (ab.length === 1 ? ' aberta' : ' abertas');
    const inop = ab.filter(o => o.condicao === 'Inoperante').length;
    $('#ocoResumo').innerHTML = ab.length
      ? ab.length + (ab.length === 1 ? ' ocorrência aberta' : ' ocorrências abertas') +
        (inop ? ' · <b class="alerta">' + inop + (inop === 1 ? ' equipamento inoperante' : ' equipamentos inoperantes') + '</b>' : '')
      : 'Nenhuma ocorrência aberta.';
    $('#tabOco tbody').innerHTML = l.map(o => {
      const os = o.osId && DB.dados.os.find(x => x.id === o.osId);
      return '<tr><td class="mono nowrap">' + gancho('oco', o.id, esc(o.numero), 'Abrir a ocorrência') + '<div class="sub">' + dataBr(o.data) + (o.hora ? ' ' + esc(o.hora) : '') + '</div></td>' +
        '<td>' + ocoEquipTxt(o) + (seloCondicao(o.condicao) ? '<div>' + seloCondicao(o.condicao) + '</div>' : '') + '</td>' +
        '<td>' + esc(o.tipo) + '</td>' +
        '<td class="ocoTxt">' + esc(o.descricao) +
          (o.providencias ? '<div class="det">' + esc(o.providencias) + '</div>' : '') +
          (o.responsavel ? '<div class="sub">Responsável: ' + esc(o.responsavel) + '</div>' : '') + '</td>' +
        '<td>' + seloOco(o) + (o.status === 'Resolvida' && o.dataSolucao ? '<div class="sub">' + dataBr(o.dataSolucao) + '</div>' : '') +
          (os ? '<div class="sub">' + ganchoOs(os) + ' · ' + esc(os.status) + '</div>' : '') + '</td>' +
        '<td class="botoes">' + (o.status !== 'Resolvida'
          ? '<button class="mini ok" data-oc="resolver" data-id="' + o.id + '">Resolver</button>' +
            '<button class="mini" data-oc="andamento" data-id="' + o.id + '" title="Anotar uma providência com a data de hoje">Providência</button>' +
            (os ? '' : '<button class="mini" data-oc="os" data-id="' + o.id + '" title="Abrir uma OS corretiva ligada a esta ocorrência">Abrir OS</button>')
          : '<button class="mini" data-oc="reabrir" data-id="' + o.id + '">Reabrir</button>') +
        '<button class="mini" data-oc="editar" data-id="' + o.id + '">Editar</button>' +
        '<button class="mini del" data-oc="excluir" data-id="' + o.id + '">Excluir</button></td></tr>';
    }).join('');
    $('#vazioOco').classList.toggle('hidden', l.length > 0);
    $('#vazioOco').textContent = this.lista().length ? 'Nenhuma ocorrência neste filtro.' :
      'Nenhuma ocorrência registrada. Use “Nova ocorrência” para anotar qualquer avaria ou novidade, e depois o que foi feito para resolver.';
  },

  abrir(id, preset) {
    const dlg = $('#dlgOco'), f = $('form', dlg);
    opcoesEquip($('[name=equipId]', f), '— geral / sem equipamento —');
    $('[name=tipo]', f).innerHTML = TIPOS_OCO.map(t => '<option>' + t + '</option>').join('');
    $('[name=condicao]', f).innerHTML = '<option value="">— não se aplica —</option>' + CONDICOES_OCO.map(t => '<option>' + t + '</option>').join('');
    const agora = new Date();
    const o = id ? this.get(id) : Object.assign({
      data: hojeIso(), hora: String(agora.getHours()).padStart(2, '0') + ':' + String(agora.getMinutes()).padStart(2, '0'),
      tipo: 'Avaria', condicao: '', status: 'Aberta', equipId: ''
    }, preset || {});
    preencherForm(f, o);
    f.dataset.id = id || '';
    $('#dlgOcoTit').textContent = id ? 'Ocorrência ' + o.numero : 'Nova ocorrência';
    this.mostraSolucao(f);
    dlg.showModal();
  },
  mostraSolucao(f) {
    const res = $('[name=status]', f).value === 'Resolvida';
    $('.solucao', f).classList.toggle('hidden', !res);
    if (res && !$('[name=dataSolucao]', f).value) $('[name=dataSolucao]', f).value = hojeIso();
  },
  salvar(f) {
    const o = lerForm(f);
    if (o.status !== 'Resolvida') o.dataSolucao = '';
    const id = f.dataset.id;
    let reg;
    if (id) { reg = this.get(id); Object.assign(reg, o); }
    else { reg = Object.assign({ id: novoId('oc'), numero: this.proximoNumero(), osId: '', criado: new Date().toISOString() }, o); this.lista().push(reg); }
    reg.atualizado = new Date().toISOString();
    DB.salvar();
    toast('Ocorrência ' + reg.numero + ' salva.');
  },
  resolver(id) {
    this.abrir(id);
    const f = $('#dlgOco form');
    $('[name=status]', f).value = 'Resolvida';
    if ($('[name=condicao]', f).value && $('[name=condicao]', f).value !== 'Operando') $('[name=condicao]', f).value = 'Operando';
    this.mostraSolucao(f);
    $('[name=providencias]', f).focus();
  },
  /* Anota uma providência com a data de hoje, sem abrir a janela inteira. */
  andamento(id) {
    const o = this.get(id);
    const t = window.prompt('Providência tomada (fica anotada com a data de hoje) — ' + o.numero + ':', '');
    if (t == null || !t.trim()) return;
    o.providencias = (o.providencias ? o.providencias + '\n' : '') + dataBr(hojeIso()) + ' — ' + t.trim();
    o.atualizado = new Date().toISOString();
    DB.salvar();
    toast('Providência anotada.');
  },
  reabrir(id) {
    const o = this.get(id);
    o.status = 'Aberta'; o.dataSolucao = ''; o.atualizado = new Date().toISOString();
    DB.salvar();
  },
  excluir(id) {
    const o = this.get(id);
    if (!confirmar('Excluir a ocorrência ' + o.numero + '? Ela sai também do histórico.')) return;
    DB.dados.ocorrencias = this.lista().filter(x => x.id !== id);
    DB.salvar();
  },
  abrirOs(id) {
    const o = this.get(id);
    if (!DB.dados.equipamentos.length) { toast('Cadastre primeiro o equipamento.', true); return; }
    Manut.abrirOs(null, { equipId: o.equipId || '', tipo: 'Corretiva', status: 'Aberta', data: hojeIso(),
      descricao: o.descricao + ' (ocorrência ' + o.numero + ')', ocorrenciaId: o.id });
  },
  /* Chamado pela OS: liga a ocorrência e, se a OS foi concluída, resolve a ocorrência com o que foi executado. */
  daOs(os) {
    const o = os.ocorrenciaId && this.get(os.ocorrenciaId);
    if (!o) return;
    o.osId = os.id;
    if (os.status === 'Concluída' && o.status !== 'Resolvida') {
      o.status = 'Resolvida';
      o.dataSolucao = os.dataConclusao || hojeIso();
      if (o.condicao && o.condicao !== 'Operando') o.condicao = 'Operando';
      const feito = ['OS ' + os.numero + ' concluída', os.executado, os.pecas ? 'Peças: ' + os.pecas : ''].filter(Boolean).join('. ');
      o.providencias = (o.providencias ? o.providencias + '\n' : '') + dataBr(o.dataSolucao) + ' — ' + feito;
      if (!o.responsavel && os.executante) o.responsavel = os.executante;
      toast('Ocorrência ' + o.numero + ' resolvida pela OS ' + os.numero + '.');
    }
    o.atualizado = new Date().toISOString();
  },

  csv() {
    const linhas = [['Nº', 'Data', 'Hora', 'Equipamento', 'Tipo', 'Condição', 'Descrição', 'Providências', 'Responsável', 'Status', 'Solução', 'OS']];
    this.filtradas().forEach(o => {
      const os = o.osId && DB.dados.os.find(x => x.id === o.osId);
      linhas.push([o.numero, dataBr(o.data), o.hora, ocoNomeEquip(o), o.tipo, o.condicao, o.descricao, o.providencias, o.responsavel,
        o.status, dataBr(o.dataSolucao), os ? os.numero : '']);
    });
    baixarArquivo('ocorrencias.csv', paraCsv(linhas), 'text/csv;charset=utf-8');
  },

  acao(b) {
    const id = b.dataset.id;
    switch (b.dataset.oc) {
      case 'resolver': this.resolver(id); break;
      case 'andamento': this.andamento(id); break;
      case 'os': this.abrirOs(id); break;
      case 'reabrir': this.reabrir(id); break;
      case 'editar': this.abrir(id); break;
      case 'excluir': this.excluir(id); break;
    }
  },

  ligar() {
    $('#btnNovaOco').onclick = () => this.abrir();
    $('#btnOcoTopo').onclick = () => { irPara('ocorrencias'); this.abrir(); };
    $('#btnCsvOco').onclick = () => this.csv();
    $('#fOcoEquip').onchange = () => this.render();
    $('#fOcoBusca').oninput = () => this.render();
    $('#fOcoStatus').onclick = e => {
      const b = e.target.closest('[data-ocst]'); if (!b) return;
      $$('[data-ocst]', $('#fOcoStatus')).forEach(x => x.setAttribute('aria-pressed', x === b));
      this.fStatus = b.dataset.ocst; this.render();
    };
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-oc]'); if (b) this.acao(b);
    });
    const f = $('#dlgOco form');
    $('[name=status]', f).onchange = () => this.mostraSolucao(f);
    ligarDialogo('#dlgOco', fm => this.salvar(fm));
  }
};
