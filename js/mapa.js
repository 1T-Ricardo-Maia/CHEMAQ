/* Mapa mental do CHEMAQ e ganchos.
 *
 * Gancho: qualquer elemento com data-gancho="tipo:id" leva ao item ligado
 * (ficha do equipamento, OS, ocorrência, rotina, dispensa, SOLEMP, nota de
 * empenho, sobressalente, material, aba). Serve tanto para os nós do mapa
 * quanto para os números de OS, ocorrência e dispensa espalhados pelas abas.
 *
 * Mapa: três vistas desenhadas em SVG no estilo de mapa mental (raiz no
 * centro, ramos curvos para os dois lados):
 *  - Navio: sistemas › equipamentos, pendências e compras em andamento;
 *  - Equipamento: tudo o que está ligado a um equipamento;
 *  - Como tudo se liga: o caminho entre as abas, com as contagens atuais.
 * Clicar num ramo abre ou fecha; clicar num item (ou no gancho ↗ de um ramo)
 * leva até ele. O mapa só lê os dados; nada é gravado. */
'use strict';

/* ───────────── ganchos ───────────── */
const Gancho = {
  ir(valor) {
    const i = valor.indexOf(':');
    const tipo = i < 0 ? valor : valor.slice(0, i), id = i < 0 ? '' : valor.slice(i + 1);
    const fecha = () => { if (Ficha.id) Ficha.fechar(); };
    switch (tipo) {
      case 'equip': if (DB.equip(id)) Ficha.abrir(id); return;
      case 'mapa': fecha(); Mapa.focar(id); return;
      case 'os': fecha(); if (DB.dados.os.some(o => o.id === id)) Manut.abrirOs(id); else toast('Esta OS foi excluída.', true); return;
      case 'oco': fecha(); if (Ocor.get(id)) Ocor.abrir(id); else toast('Esta ocorrência foi excluída.', true); return;
      case 'dsd': fecha(); irPara('manutencao', 'ds');
        if (Delin.get(id)) Delin.abrir(id); else toast('Esta DS foi excluída.', true); return;
      case 'rot': fecha(); if (DB.rotina(id)) Manut.abrirRotina(id); return;
      case 'disp': fecha();
        if (!Dispensa.lista().some(P => P.id === id)) { toast('Esta dispensa foi excluída.', true); return; }
        irPara('dispensa'); Dispensa.abrir(id); return;
      case 'sol': { fecha(); const s = obt().solemps.find(x => x.id === id); irPara('obtencao', 'solemp'); if (s) Obt.abrirSolemp(s); return; }
      case 'ne': fecha(); irPara('obtencao', 'empenhos'); if (obt().nes.some(n => n.id === id)) Obt.abrirNe(id); return;
      case 'sob': fecha(); irPara('materiais', 'sobressalentes'); if (Sob.get(id)) Sob.abrir(id); return;
      case 'mat': {
        fecha(); Materiais.realce = new Set([id]); irPara('materiais', 'consumo'); Materiais.render();
        const tr = $('#tabMat tr.realce'); if (tr) tr.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      case 'plano': {   // plano de manutenção já filtrado (vencida, avencer, emdia ou '')
        fecha(); Manut.fRotEstado = id; $('#fRotEquip').value = '';
        $$('#fRotEstado [data-estado]').forEach(x => x.setAttribute('aria-pressed', x.dataset.estado === id));
        irPara('manutencao', 'plano'); Manut.renderPlano(); return;
      }
      case 'hor': Manut.atualizarHorimetro(id); return;
      case 'url': window.open(id, '_blank', 'noopener'); return;
      case 'aba': { fecha(); const [a, s] = id.split('.'); if ($('#tab-' + a)) irPara(a, s); return; }
    }
  },
  ligar() {
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-gancho]'); if (!b) return;
      e.preventDefault();
      Gancho.ir(b.dataset.gancho);
    });
  }
};

/* Texto clicável que leva ao item. */
function gancho(tipo, id, html, titulo) {
  return '<button type="button" class="link gancho" data-gancho="' + esc(tipo + ':' + id) + '"' +
    (titulo ? ' title="' + esc(titulo) + '"' : '') + '>' + html + '</button>';
}
const ganchoOs = o => o ? gancho('os', o.id, 'OS ' + esc(o.numero), 'Abrir a OS ' + o.numero) : '';
const ganchoOco = o => o ? gancho('oco', o.id, 'Ocorrência ' + esc(o.numero), 'Abrir a ocorrência ' + o.numero) : '';
const dispNome = P => 'Dispensa ' + (P.numeroDispensa || '') + (P.processoNum ? ' · ' + P.processoNum : '') +
  (P.servicoTitulo ? ' · ' + P.servicoTitulo : '');

/* Linha "ligado a": os ganchos para o que está ligado a uma OS ou a uma dispensa. */
function ligadosOs(o) {
  const oco = o.ocorrenciaId && Ocor.get(o.ocorrenciaId);
  const ds = Rel.dispensasDaOs(o.id);
  const dels = typeof Delin !== 'undefined' ? Delin.daOs(o.id) : [];
  const g = [].concat(oco ? [ganchoOco(oco)] : [], ds.map(P => gancho('disp', P.id, esc('Dispensa ' + (P.processoNum || P.numeroDispensa || '')).trim(), dispNome(P))),
    dels.map(d => gancho('dsd', d.id, 'DS ' + esc(d.ds || 's/nº') + ' · saldo R$ ' + moeda(dsResumo(d).saldoTaxas), 'Abrir o checklist da DS')));
  return g.length ? '<div class="sub">Ligado a: ' + g.join(' · ') + '</div>' : '';
}
function ligadosDisp(P) {
  const os = P.osId && Rel.osDe(P.osId);
  const sols = Rel.solempsDaDisp(P.id);
  const g = [].concat(P.equipId && DB.equip(P.equipId) ? [linkEquip(P.equipId)] : [], os ? [ganchoOs(os)] : [],
    sols.map(s => gancho('sol', s.id, 'SOLEMP ' + esc(s.numero || 's/nº') + ' · ' + esc(etapaSol(s)))));
  return g.length ? '<div class="sub">' + g.join(' · ') + '</div>' : '';
}

/* ───────────── relações entre os dados ───────────── */
const Rel = {
  osDe: id => DB.dados.os.find(o => o.id === id) || null,
  dispensasDaOs: id => Dispensa.lista().filter(P => P.osId === id),
  solempsDaDisp: id => obt().solemps.filter(s => s.dispensaId === id),
  nesDaSol: s => obt().nes.filter(n => (s.ne && neNorm(s.ne) === n.numero) ||
    (n.solemp && s.numero && String(n.solemp).replace(/^0+/, '') === String(s.numero).replace(/^0+/, ''))),
  /* Situação de um equipamento: alerta (vencida ou inoperante), aviso (pendência) ou ok. */
  estadoEquip(e) {
    const rots = DB.dados.rotinas.filter(r => r.equipId === e.id).map(situacaoRotina);
    const ocos = Ocor.abertas().filter(o => o.equipId === e.id);
    const os = DB.dados.os.filter(o => o.equipId === e.id && o.status === 'Aberta');
    const venc = rots.filter(s => s.estado === 'vencida').length;
    const inop = ocos.some(o => o.condicao === 'Inoperante');
    const pend = venc + ocos.length + os.length + rots.filter(s => s.estado === 'avencer').length;
    return { estado: venc || inop ? 'alerta' : pend ? 'aviso' : 'ok', pend, venc, ocos: ocos.length, os: os.length };
  }
};

/* ───────────── montagem das árvores ───────────── */
const MM_MAX = 9;   // itens mostrados por ramo antes do "mais N"

function mmNo(rotulo, o) { return Object.assign({ rotulo: String(rotulo || ''), filhos: [] }, o || {}); }
/* Lista longa: mostra os primeiros e um nó "mais N" que leva à aba. */
function mmLimite(itens, gMais) {
  if (itens.length <= MM_MAX) return itens;
  return itens.slice(0, MM_MAX - 1).concat(mmNo('mais ' + (itens.length - MM_MAX + 1) + '…', { gancho: gMais, tipo: 'mais' }));
}
const estRot = s => s.estado === 'vencida' ? 'alerta' : s.estado === 'avencer' || s.estado === 'semreg' ? 'aviso' : 'ok';
const estOco = o => o.status === 'Resolvida' ? 'ok' : o.condicao === 'Inoperante' ? 'alerta' : 'aviso';
const estSol = s => { const p = Obt.prazo(s); return p.g === 'atraso' ? 'alerta' : p.g === 'perto' || p.g === 'mudo' ? 'aviso' : ''; };
const etapaSol = s => (SOL_ETAPAS.find(e => e.v === s.etapa) || SOL_ETAPAS[0]).c;

function mmSolemp(s, ref) {
  return mmNo('SOLEMP ' + (s.numero || 's/nº') + ' · ' + etapaSol(s), {
    gancho: 'sol:' + s.id, estado: estSol(s), ref, dica: [s.fornecedor, s.ne ? 'NE ' + s.ne : '', brl(solTotal(s))].filter(Boolean).join(' · '),
    filhos: Rel.nesDaSol(s).map(n => mmNo('NE ' + n.numero + ' · ' + (NE_SIT[n.situacao] || ''), { gancho: 'ne:' + n.id, dica: n.favorecido }))
  });
}
function mmDispensa(P, ref) {
  return mmNo(maiusc1(P.servicoTitulo || 'Dispensa') + (P.processoNum ? ' · ' + P.processoNum : ''), {
    gancho: 'disp:' + P.id, ref, dica: dispNome(P) + (num(P.valor) != null ? ' · R$ ' + moeda(num(P.valor)) : ''),
    filhos: Rel.solempsDaDisp(P.id).map(s => mmSolemp(s, true))
  });
}

function arvoreNavio() {
  const d = DB.dados;
  const raiz = mmNo(d.navio.nome || 'Navio', { tipo: 'raiz', gancho: 'aba:painel', dica: 'Abrir o Painel' });
  const rot = rotinasOrdenadas();
  const venc = rot.filter(x => x.s.estado === 'vencida');
  const osAb = d.os.filter(o => o.status === 'Aberta');
  const ocAb = Ocor.ordenar(Ocor.abertas());
  const atras = obt().solemps.filter(s => Obt.prazo(s).g === 'atraso');
  const pend = mmNo('Pendências', { id: 'pend', gancho: 'aba:painel', filhos: [] });
  if (venc.length) pend.filhos.push(mmNo('Rotinas vencidas', { id: 'pend-venc', n: venc.length, estado: 'alerta', gancho: 'aba:manutencao.plano',
    filhos: mmLimite(venc.map(({ r }) => mmNo((DB.equip(r.equipId) || {}).tag + ' · ' + r.descricao, { gancho: 'rot:' + r.id, estado: 'alerta' })), 'aba:manutencao.plano') }));
  if (osAb.length) pend.filhos.push(mmNo('OS abertas', { id: 'pend-os', n: osAb.length, estado: 'aviso', gancho: 'aba:manutencao.os',
    filhos: mmLimite(osAb.map(o => mmNo('OS ' + o.numero + ' · ' + o.descricao, { gancho: 'os:' + o.id, dica: DB.nomeEquip(o.equipId) })), 'aba:manutencao.os') }));
  if (ocAb.length) pend.filhos.push(mmNo('Ocorrências abertas', { id: 'pend-oco', n: ocAb.length, estado: 'aviso', gancho: 'aba:ocorrencias',
    filhos: mmLimite(ocAb.map(o => mmNo(o.numero + ' · ' + o.descricao, { gancho: 'oco:' + o.id, estado: estOco(o), dica: ocoNomeEquip(o) })), 'aba:ocorrencias') }));
  if (atras.length) pend.filhos.push(mmNo('Entregas atrasadas', { id: 'pend-ent', n: atras.length, estado: 'alerta', gancho: 'aba:obtencao.entregas',
    filhos: mmLimite(atras.map(s => mmSolemp(s)), 'aba:obtencao.entregas') }));
  if (!pend.filhos.length) pend.filhos.push(mmNo('Nada pendente', { estado: 'ok', gancho: 'aba:painel' }));
  raiz.filhos.push(pend);

  SISTEMAS.forEach(sis => {
    const eqs = d.equipamentos.filter(e => e.sistema === sis).sort((a, b) => (a.tag || a.nome).localeCompare(b.tag || b.nome));
    if (!eqs.length) return;
    const estados = eqs.map(e => Rel.estadoEquip(e));
    raiz.filhos.push(mmNo(sis, {
      id: 'sis-' + sis, n: eqs.length, gancho: 'aba:manutencao.equipamentos',
      estado: estados.some(s => s.estado === 'alerta') ? 'alerta' : estados.some(s => s.estado === 'aviso') ? 'aviso' : '',
      filhos: eqs.map((e, i) => mmNo((e.tag ? e.tag + ' · ' : '') + e.nome, {
        gancho: 'mapa:' + e.id, estado: estados[i].estado, n: estados[i].pend || null, tipo: 'equip',
        dica: estados[i].pend ? estados[i].pend + ' pendência(s). Clique para ver o mapa do equipamento.' : 'Clique para ver o mapa do equipamento.'
      }))
    }));
  });
  if (!d.equipamentos.length) raiz.filhos.push(mmNo('Cadastrar equipamentos', { gancho: 'aba:manutencao.equipamentos', tipo: 'mais' }));

  const disps = Dispensa.lista().slice().sort((a, b) => (b.atualizado || '').localeCompare(a.atualizado || ''));
  const sols = obt().solemps.filter(s => !s.dispensaId || !disps.some(P => P.id === s.dispensaId))
    .filter(s => !['certificada'].includes(s.etapa));
  if (disps.length || sols.length) {
    raiz.filhos.push(mmNo('Compras', { id: 'compras', n: disps.length + sols.length, gancho: 'aba:dispensa',
      filhos: mmLimite(disps.map(P => mmDispensa(P)).concat(sols.map(s => mmSolemp(s))), 'aba:dispensa') }));
  }
  return raiz;
}

function arvoreEquip(e) {
  const d = DB.dados;
  const st = Rel.estadoEquip(e);
  const raiz = mmNo((e.tag ? e.tag + ' · ' : '') + e.nome, { tipo: 'raiz', gancho: 'equip:' + e.id, estado: st.estado,
    dica: 'Abrir a ficha do equipamento' });
  const g = (id, rotulo, filhos, o) => mmNo(rotulo, Object.assign({ id: e.id + '-' + id, n: filhos.length, filhos }, o));

  const rots = rotinasOrdenadas().filter(x => x.r.equipId === e.id);
  raiz.filhos.push(g('plano', 'Plano de manutenção', rots.map(({ r, s }) =>
    mmNo(r.descricao, { gancho: 'rot:' + r.id, estado: estRot(s), dica: periodicidade(r) + ' · ' + (s.faltaTxt || 'sem última execução') })),
  { gancho: 'aba:manutencao.plano' }));

  const oss = d.os.filter(o => o.equipId === e.id)
    .sort((a, b) => (a.status === 'Aberta' ? 0 : 1) - (b.status === 'Aberta' ? 0 : 1) || (b.data || '').localeCompare(a.data || ''));
  raiz.filhos.push(g('os', 'Ordens de serviço', mmLimite(oss.map(o => {
    const oco = o.ocorrenciaId && Ocor.get(o.ocorrenciaId);
    const rot = o.rotinaId && DB.rotina(o.rotinaId);
    return mmNo('OS ' + o.numero + ' · ' + o.descricao, {
      gancho: 'os:' + o.id, estado: o.status === 'Aberta' ? 'aviso' : 'ok',
      dica: o.tipo + ' · ' + o.status + (o.dataConclusao ? ' em ' + dataBr(o.dataConclusao) : ''),
      filhos: [].concat(
        oco ? [mmNo('Ocorrência ' + oco.numero, { gancho: 'oco:' + oco.id, ref: true, estado: estOco(oco), dica: oco.descricao })] : [],
        rot ? [mmNo('Rotina: ' + rot.descricao, { gancho: 'rot:' + rot.id, ref: true })] : [],
        Rel.dispensasDaOs(o.id).map(P => mmDispensa(P, true)))
    });
  }), 'aba:manutencao.os'), { gancho: 'aba:manutencao.os', estado: st.os ? 'aviso' : '' }));

  const ocos = Ocor.ordenar(Ocor.lista().filter(o => o.equipId === e.id));
  raiz.filhos.push(g('oco', 'Ocorrências', mmLimite(ocos.map(o => {
    const os = o.osId && Rel.osDe(o.osId);
    return mmNo(o.numero + ' · ' + o.descricao, { gancho: 'oco:' + o.id, estado: estOco(o), dica: o.tipo + ' · ' + o.status,
      filhos: os ? [mmNo('OS ' + os.numero + ' · ' + os.status, { gancho: 'os:' + os.id, ref: true })] : [] });
  }), 'aba:ocorrencias'), { gancho: 'aba:ocorrencias', estado: st.ocos ? 'aviso' : '' }));

  const sobs = Sob.lista().filter(s => (s.equipIds || []).includes(e.id));
  raiz.filhos.push(g('sob', 'Sobressalentes', mmLimite(sobs.map(s => {
    const r = Sob.referencia(s);
    return mmNo(s.nome + (s.pn ? ' · ' + s.pn : ''), { gancho: 'sob:' + s.id,
      dica: (s.cotacoes || []).length + ' cotação(ões)' + (r.ref != null ? ' · referência R$ ' + moeda(r.ref) : '') });
  }), 'aba:materiais.sobressalentes'), { gancho: 'aba:materiais.sobressalentes' }));

  const mats = Ficha.materiais(e);
  if (mats.length) raiz.filhos.push(g('mat', 'Materiais de consumo', mats.map(({ m, u, it }) =>
    mmNo(m.nome, { gancho: 'mat:' + m.id, dica: u.porTroca + ' un. por troca' + (it.estoque ? ' · ' + it.estoque + ' em estoque' : '') })),
  { gancho: 'aba:materiais.consumo' }));

  const disps = Ficha.dispensas(e);
  raiz.filhos.push(g('disp', 'Dispensas', disps.map(P => mmDispensa(P)), { gancho: 'aba:dispensa' }));

  const extra = [];
  extra.push(mmNo('Horímetro: ' + (e.horimetro !== '' && e.horimetro != null ? fmt(num(e.horimetro)) + ' h' : '—'), { gancho: 'hor:' + e.id, dica: 'Atualizar o horímetro' }));
  if (e.consome) extra.push(mmNo('Combustível e rendimento', { gancho: 'aba:combustivel' }));
  extra.push(mmNo('Montar serviço de manutenção', { gancho: 'aba:servicos', dica: 'Escopo, orçamentos e dispensa de serviço' }));
  MANUAIS.filter(m => m.teste.test([e.fabricante, e.modelo, e.nome].join(' '))).forEach(m =>
    extra.push(mmNo('Manual: ' + m.nome, { gancho: 'url:' + m.url })));
  raiz.filhos.push(g('mais', 'Dados e atalhos', extra, { n: null }));
  return raiz;
}

function arvoreLigacoes() {
  const d = DB.dados, o = obt();
  const c = (n, um, varios) => n ? ' (' + n + (um ? ' ' + (n === 1 ? um : varios || um + 's') : '') + ')' : '';
  const venc = rotinasOrdenadas().filter(x => x.s.estado === 'vencida').length;
  const osAb = d.os.filter(x => x.status === 'Aberta').length;
  const solAnd = o.solemps.filter(s => ['empenhada'].includes(s.etapa)).length;
  const L = (rotulo, gancho, filhos, x) => mmNo(rotulo, Object.assign({ gancho, filhos: filhos || [] }, x));
  const raiz = L('Equipamento' + c(d.equipamentos.length), 'aba:manutencao.equipamentos', [], { tipo: 'raiz', dica: 'Tudo no CHEMAQ parte do equipamento. Clique para ver a lista.' });
  raiz.filhos = [
    L('Plano de manutenção' + c(d.rotinas.length), 'aba:manutencao.plano', [
      L('Executar → OS preventiva' + c(venc, 'vencida'), 'aba:manutencao.os'),
      L('Troca com material → Dispensa anual', 'aba:materiais.consumo')], { id: 'l-plano' }),
    L('Ocorrências' + c(Ocor.abertas().length, 'aberta'), 'aba:ocorrencias', [
      L('Abrir OS corretiva', 'aba:manutencao.os'),
      L('Resolvida → Histórico', 'aba:manutencao.historico')], { id: 'l-oco' }),
    L('Ordens de serviço' + c(osAb, 'aberta'), 'aba:manutencao.os', [
      L('Concluída → Histórico' + c(d.os.filter(x => x.status === 'Concluída').length), 'aba:manutencao.historico'),
      L('Corretiva → Dispensa de serviço', 'aba:dispensa')], { id: 'l-os' }),
    L('Serviço (escopo e orçamentos)', 'aba:servicos', [L('Criar dispensa com o escopo', 'aba:dispensa')], { id: 'l-serv' }),
    L('Material de consumo', 'aba:materiais.consumo', [
      L('Criar rotinas de troca', 'aba:manutencao.plano'),
      L('Dispensa anual (filtros, baterias…)', 'aba:dispensa')], { id: 'l-mat' }),
    L('Sobressalentes' + c(Sob.lista().length, 'peça'), 'aba:materiais.sobressalentes', [
      L('Cotações → Pesquisa de preços', 'aba:obtencao.precos'),
      L('Dispensa de peças', 'aba:dispensa')], { id: 'l-sob' }),
    L('Dispensa' + c(Dispensa.lista().length), 'aba:dispensa', [
      L('SOLEMP' + c(o.solemps.length), 'aba:obtencao.solemp', [
        L('Nota de empenho' + c(o.nes.length), 'aba:obtencao.empenhos'),
        L('Entrega' + c(solAnd, 'aguardando', 'aguardando'), 'aba:obtencao.entregas')]),
      L('Limite por PDM', 'aba:obtencao.pdm'),
      L('Processos e atas (PNCP)', 'aba:obtencao.pncp')], { id: 'l-disp' }),
    L('Combustível' + (Comb.robAtual() != null ? ' (ROB ' + fmt(Comb.robAtual()) + ' L)' : ''), 'aba:combustivel', [
      L('Sondagem → horas dos MCP', 'aba:combustivel'),
      L('Trechos → Planejar comissão', 'aba:combustivel'),
      L('Rendimento por motor', 'aba:combustivel')], { id: 'l-comb' })
  ];
  return raiz;
}

/* ───────────── desenho ───────────── */
const MM = { H: 30, VG: 10, HG: 46, PAD: 28, FONTE: '500 13px "IBM Plex Sans", system-ui, sans-serif', FONTE_RAIZ: '700 17px "Saira Condensed", "Arial Narrow", sans-serif' };

const Mapa = {
  vista: 'navio',
  equipId: '',
  fechados: new Set(),
  abertos: new Set(),
  zoom: 1,
  busca: '',
  _ctx: null,

  focar(id) {
    if (!DB.equip(id)) return;
    this.vista = 'equip'; this.equipId = id;
    if (this.visivel()) this.render(true); else irPara('mapa');
  },
  visivel() { const s = $('#tab-mapa'); return !!s && !s.classList.contains('hidden'); },

  largura(txt, fonte) {
    if (!this._ctx) this._ctx = document.createElement('canvas').getContext('2d');
    this._ctx.font = fonte;
    return this._ctx.measureText(txt).width;
  },

  arvore() {
    if (this.vista === 'equip') {
      const e = DB.equip(this.equipId) || DB.dados.equipamentos[0];
      if (!e) { this.vista = 'navio'; return arvoreNavio(); }
      this.equipId = e.id;
      return arvoreEquip(e);
    }
    return this.vista === 'ligacoes' ? arvoreLigacoes() : arvoreNavio();
  },

  /* Ramos fundos começam fechados (o usuário abre e fecha à vontade e o mapa lembra). */
  fechado(no, prof) {
    if (!no.filhos.length || prof === 0 || !no.id) return false;   // só os grupos abrem e fecham
    const k = this.vista + ':' + (no.id || no.gancho || no.rotulo);
    no._k = k;
    if (this.fechados.has(k)) return true;
    if (this.abertos.has(k)) return false;
    return prof >= ({ navio: 2, equip: 3, ligacoes: 4 }[this.vista] || 3);
  },

  /* Posições: cada lado é uma árvore horizontal; os ramos do 1º nível se dividem
   * entre direita e esquerda equilibrando a altura (um lado só em tela estreita). */
  posicionar(raiz, umLado) {
    const medir = (no, prof) => {
      const txt = this.rotuloCurto(no, prof);
      no._txt = txt;
      no._prof = prof;
      no._h = prof === 0 ? 44 : MM.H;
      no._w = Math.ceil(this.largura(txt, prof === 0 ? MM.FONTE_RAIZ : MM.FONTE) * (prof === 0 ? 1.04 : 1.02) + (prof === 0 ? txt.length * 1.05 : 0)) + (prof === 0 ? 40 : 30) +
        (no.estado ? 14 : 0) + (no.n != null ? 12 + String(no.n).length * 8 : 0) + (no.id && no.gancho && no.filhos.length && prof ? 22 : 0) + (no.id && no.filhos.length && prof ? 14 : 0);
      no._fechado = this.fechado(no, prof);
      const vis = no._fechado ? [] : no.filhos;
      vis.forEach(f => medir(f, prof + 1));
      no._vis = vis;
      no._alt = Math.max(no._h, vis.reduce((a, f) => a + f._alt, 0) + Math.max(0, vis.length - 1) * MM.VG);
    };
    medir(raiz, 0);
    raiz.x = -raiz._w / 2; raiz.y = -raiz._h / 2;
    const dir = [], esq = [];
    if (umLado) dir.push(...raiz._vis);
    else {
      let hd = 0, he = 0;
      raiz._vis.forEach(f => { if (hd <= he) { dir.push(f); hd += f._alt + MM.VG; } else { esq.push(f); he += f._alt + MM.VG; } });
    }
    const pos = (no, lado) => {
      let y = no.y + no._h / 2 - (no._vis.reduce((a, f) => a + f._alt, 0) + Math.max(0, no._vis.length - 1) * MM.VG) / 2;
      no._vis.forEach(f => {
        f._lado = lado;
        f.y = y + f._alt / 2 - f._h / 2;
        f.x = lado > 0 ? no.x + no._w + MM.HG : no.x - MM.HG - f._w;
        pos(f, lado);
        y += f._alt + MM.VG;
      });
    };
    [[dir, 1], [esq, -1]].forEach(([lista, lado]) => {
      const tmp = { x: raiz.x, y: raiz.y, _w: raiz._w, _h: raiz._h, _vis: lista };
      pos(tmp, lado);
    });
    raiz._vis.forEach((f, i) => { f._cor = 's' + (i % 8 + 1); });
    const herda = no => no._vis.forEach(f => { if (no._prof > 0) f._cor = no._cor; herda(f); });
    herda(raiz);
  },

  rotuloCurto(no, prof) {
    if (prof === 0 && this._umLado && no.rotulo.includes(' · ')) return no.rotulo.split(' · ')[0];   // celular: só a tag
    const max = prof === 0 ? (this._umLado ? 22 : 60) : prof === 1 ? 40 : 46;
    return no.rotulo.length > max ? no.rotulo.slice(0, max - 1).trimEnd() + '…' : no.rotulo;
  },

  svg(raiz) {
    const nos = [];
    const junta = no => { nos.push(no); no._vis.forEach(junta); };
    junta(raiz);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    nos.forEach(n => { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + n._w); y1 = Math.max(y1, n.y + n._h); });
    x0 -= MM.PAD; y0 -= MM.PAD; x1 += MM.PAD; y1 += MM.PAD;
    const W = x1 - x0, H = y1 - y0;
    let ramos = '', caixas = '';
    const q = this.busca ? semAcento(this.busca) : '';
    nos.forEach(no => {
      no._vis.forEach(f => {
        const lado = f._lado;
        const ax = lado > 0 ? no.x + no._w : no.x, ay = no.y + no._h / 2;
        const bx = lado > 0 ? f.x : f.x + f._w, by = f.y + f._h / 2;
        const mx = (ax + bx) / 2;
        ramos += '<path class="mm-ramo c-' + f._cor + (f.ref ? ' ref' : '') + '" style="stroke-width:' + Math.max(1.3, 3.6 - f._prof * .8) + '" d="M' + ax + ' ' + ay +
          ' C' + mx + ' ' + ay + ' ' + mx + ' ' + by + ' ' + bx + ' ' + by + '"/>';
      });
      /* Grupo (tem id): clicar abre/fecha e o ↗ leva à aba. Item: clicar leva ao item. */
      const prof = no._prof, temFilhos = no.filhos.length > 0 && prof > 0 && !!no.id;
      const acao = temFilhos ? 'alternar' : 'gancho';
      const cls = ['mm-no', prof === 0 ? 'raiz' : temFilhos ? 'ramo' : 'item', no._cor ? 'c-' + no._cor : '', no.ref ? 'ref' : '',
        no.tipo === 'mais' ? 'mais' : '', q && semAcento(no.rotulo).includes(q) ? 'acha' : ''].filter(Boolean).join(' ');
      const rotAria = no.rotulo + (no.n != null ? ', ' + no.n : '') + (no.estado === 'alerta' ? ', atenção' : no.estado === 'aviso' ? ', pendente' : '') +
        (temFilhos ? (no._fechado ? ', ramo fechado' : ', ramo aberto') : no.gancho ? ', abre o item' : '');
      let x = no.x + (prof === 0 ? 20 : 14);
      const cy = no.y + no._h / 2;
      let dentro = '';
      if (no.estado) { dentro += '<circle class="mm-est ' + no.estado + '" cx="' + (x + 4) + '" cy="' + cy + '" r="4"/>'; x += 14; }
      dentro += '<text x="' + x + '" y="' + (cy + (prof === 0 ? 6 : 4.5)) + '">' + esc(no._txt) + '</text>';
      let xd = no.x + no._w - (prof === 0 ? 12 : 10);
      if (temFilhos) {
        dentro += '<text class="mm-sinal" x="' + (xd - 4) + '" y="' + (cy + 4.5) + '" text-anchor="middle">' + (no._fechado ? '+' : '–') + '</text>';
        xd -= 16;
      }
      if (no.n != null) {
        const wn = 8 + String(no.n).length * 8;
        dentro += '<rect class="mm-n" x="' + (xd - wn - (no.gancho && temFilhos ? 22 : 0)) + '" y="' + (cy - 9) + '" width="' + wn + '" height="18" rx="9"/>' +
          '<text class="mm-ntx" x="' + (xd - wn / 2 - (no.gancho && temFilhos ? 22 : 0)) + '" y="' + (cy + 4) + '" text-anchor="middle">' + esc(no.n) + '</text>';
      }
      const dica = '<title>' + esc(no.rotulo + (no.dica ? '\n' + no.dica : '')) + '</title>';
      caixas += '<g class="' + cls + '" tabindex="0" role="button" aria-label="' + esc(rotAria) + '" data-mm="' + acao + '"' +
        (no._k ? ' data-k="' + esc(no._k) + '"' : '') + (no.gancho && !temFilhos ? ' data-gancho="' + esc(no.gancho) + '"' : '') + '>' + dica +
        '<rect class="mm-cx" x="' + no.x + '" y="' + no.y + '" width="' + no._w + '" height="' + no._h + '" rx="' + (prof === 0 ? 10 : no._h / 2) + '"/>' +
        dentro + '</g>';
      if (no.gancho && temFilhos) {
        const gx = no.x + no._w - 37, gy = cy;
        caixas += '<g class="mm-gancho" tabindex="0" role="button" data-gancho="' + esc(no.gancho) + '" aria-label="Ir para ' + esc(no.rotulo) + '">' +
          '<title>Ir para ' + esc(no.rotulo) + '</title><circle cx="' + gx + '" cy="' + gy + '" r="9"/>' +
          '<path d="M' + (gx - 3) + ' ' + (gy + 3) + ' L' + (gx + 3) + ' ' + (gy - 3) + ' M' + (gx - 1.5) + ' ' + (gy - 3) + ' L' + (gx + 3) + ' ' + (gy - 3) + ' L' + (gx + 3) + ' ' + (gy + 1.5) + '"/></g>';
      }
    });
    return { html: '<svg class="mm-svg" xmlns="http://www.w3.org/2000/svg" viewBox="' + x0 + ' ' + y0 + ' ' + W + ' ' + H + '" width="' + Math.round(W * this.zoom) +
      '" height="' + Math.round(H * this.zoom) + '" role="group" aria-label="Mapa mental">' + '<g class="mm-ramos">' + ramos + '</g>' + caixas + '</svg>', W, H, x0, y0, raizX: raiz.x };
  },

  render(centrar) {
    if (!this.visivel()) return;
    const sel = $('#mmEquip');
    opcoesEquip(sel, '— escolha o equipamento —');
    sel.value = this.equipId || '';
    $$('#mmVistas [data-mmvista]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mmvista === this.vista));
    sel.closest('.mm-eqsel').classList.toggle('hidden', this.vista !== 'equip');
    const raiz = this.arvore();
    sel.value = this.equipId || '';
    const tela = $('#mmTela');
    const umLado = tela.clientWidth > 0 && tela.clientWidth < 700;
    this._umLado = umLado;
    this.posicionar(raiz, umLado);
    const antes = { l: tela.scrollLeft, t: tela.scrollTop };
    const r = this.svg(raiz);
    tela.innerHTML = r.html;
    this._dim = r;
    $('#mmCaminho').innerHTML = this.vista === 'equip'
      ? '<button type="button" class="link" data-mmvista="navio">' + esc(DB.dados.navio.nome || 'Navio') + '</button>' +
        ' › <b>' + esc(DB.nomeEquip(this.equipId)) + '</b> · ' + gancho('equip', this.equipId, 'abrir a ficha')
      : this.vista === 'ligacoes' ? 'Clique num ramo para abrir a aba; os números são os registros de agora.'
        : 'Clique num equipamento para ver o mapa dele; clique num ramo para abrir ou fechar.';
    if (this.busca) {
      const n = tela.querySelectorAll('.acha').length;
      $('#mmCaminho').innerHTML += ' <b class="mm-achou">' + (n ? n + ' achado(s) com “' + esc(this.busca) + '”' :
        'Nada com “' + esc(this.busca) + '” neste mapa' + (this.vista === 'navio' ? ': peças, rotinas e dispensas estão no mapa de cada equipamento' : '')) + '.</b>';
    }
    if (centrar === true) {   // vista nova: cabe na tela, sem ficar ilegível
      const z = Math.max(tela.clientWidth < 700 ? .9 : .8, Math.min(1, (tela.clientWidth - 8) / r.W, (tela.clientHeight - 8) / r.H));
      this.zoom = z;
      const svg = $('svg', tela); svg.setAttribute('width', Math.round(r.W * z)); svg.setAttribute('height', Math.round(r.H * z));
    }
    if (centrar) this.centrar(); else { tela.scrollLeft = antes.l; tela.scrollTop = antes.t; }
  },

  /* Põe a raiz (ponto 0,0) no meio da tela. */
  centrar() {
    const tela = $('#mmTela'), r = this._dim; if (!r) return;
    const cx = (-r.x0) * this.zoom, cy = (-r.y0) * this.zoom;
    /* Tela estreita (um lado só): a raiz fica encostada à esquerda e os ramos à direita. */
    tela.scrollLeft = this._umLado ? Math.max(0, (r.raizX - r.x0) * this.zoom - 8) : Math.max(0, cx - tela.clientWidth / 2);
    tela.scrollTop = Math.max(0, cy - tela.clientHeight / 2);
  },

  ajustar() {
    const tela = $('#mmTela'), r = this._dim; if (!r) return;
    this.zoom = Math.max(.35, Math.min(1.4, Math.min(tela.clientWidth / r.W, tela.clientHeight / r.H)));
    this.render('centrar');
  },
  mudarZoom(f) { this.zoom = Math.max(.35, Math.min(2, this.zoom * f)); this.render('centrar'); },

  alternar(k) {
    if (!k) return;
    const g = $('#mmTela [data-k="' + CSS.escape(k) + '"]');
    const fechadoAgora = g && /ramo fechado/.test(g.getAttribute('aria-label'));
    if (fechadoAgora) { this.fechados.delete(k); this.abertos.add(k); } else { this.abertos.delete(k); this.fechados.add(k); }
    this.render();
    const novo = $('#mmTela [data-k="' + CSS.escape(k) + '"]');
    if (novo) novo.focus({ preventScroll: true });
  },

  tudo(abrir) {
    const passa = (no, prof) => {
      if (no.filhos.length && prof > 0 && no.id) {
        const k = this.vista + ':' + (no.id || no.gancho || no.rotulo);
        if (abrir) { this.fechados.delete(k); this.abertos.add(k); } else { this.abertos.delete(k); this.fechados.add(k); }
      }
      no.filhos.forEach(f => passa(f, prof + 1));
    };
    passa(this.arvore(), 0);
    this.render('centrar');
  },

  ligar() {
    const tela = $('#mmTela');
    tela.addEventListener('click', e => {
      const g = e.target.closest('[data-mm="alternar"]');
      if (g && !e.target.closest('.mm-gancho')) { e.stopPropagation(); this.alternar(g.dataset.k); }
    });
    tela.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const g = e.target.closest('[data-mm], .mm-gancho'); if (!g) return;
      e.preventDefault();
      g.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    /* Arrastar o fundo para mover o mapa (mouse); no toque a rolagem já faz isso. */
    let arr = null;
    tela.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('.mm-no, .mm-gancho')) return;
      arr = { x: e.clientX, y: e.clientY, l: tela.scrollLeft, t: tela.scrollTop };
      tela.classList.add('arrastando');
    });
    window.addEventListener('pointermove', e => {
      if (!arr) return;
      tela.scrollLeft = arr.l - (e.clientX - arr.x); tela.scrollTop = arr.t - (e.clientY - arr.y);
    });
    window.addEventListener('pointerup', () => { arr = null; tela.classList.remove('arrastando'); });

    $('#tab-mapa').addEventListener('click', e => {
      const v = e.target.closest('[data-mmvista]');
      if (v) { e.preventDefault(); e.stopPropagation(); this.vista = v.dataset.mmvista; this.render(true); return; }
      const z = e.target.closest('[data-mmzoom]'); if (!z) return;
      const k = z.dataset.mmzoom;
      if (k === 'mais') this.mudarZoom(1.2);
      else if (k === 'menos') this.mudarZoom(1 / 1.2);
      else if (k === 'ajustar') this.ajustar();
      else if (k === 'abrir') this.tudo(true);
      else if (k === 'fechar') this.tudo(false);
    }, true);
    $('#mmEquip').addEventListener('change', e => { if (e.target.value) this.focar(e.target.value); });
    $('#mmBusca').addEventListener('input', e => {
      this.busca = e.target.value.trim();
      if (this.busca) this.tudo(true); else this.render();
      const a = $('#mmTela .acha');
      if (a) a.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
    });
    /* As fontes chegam depois: mede de novo quando carregarem. */
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => this.render());
    let rz = null;
    window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (this.visivel()) this.render(); }, 200); });
  }
};
