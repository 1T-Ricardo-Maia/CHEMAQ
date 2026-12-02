/* Processo completo da dispensa eletrônica.
 *
 * Um formulário único de metadados (nº da dispensa, NUP, assunto, finalidade...)
 * alimenta todas as peças do processo, na ordem da Dispensa 26/2026:
 * 01 Capa, 02 Termo de Autuação, 03 DFD, 04 ETP, 05 Ato de Aprovação do ETP,
 * 06 Autorização de Abertura, 07 Mapa de Riscos, 09 Declaração Orçamentária,
 * 12 Aviso, 13 TR e 14 Ato de Aprovação do TR — como a planilha de metadados
 * fazia, aba por aba.
 *
 * Os textos dos atos são modelos com {campos}. Quando um texto é ajustado numa
 * dispensa, "Salvar como modelo" troca os valores daquela dispensa pelos
 * {campos} e guarda o modelo para as próximas: o conhecimento cresce a cada
 * processo, sem ficar preso ao TR. */
'use strict';

/* ---------- modelos dos atos (redação da Dispensa 26/2026) ---------- */
const MODELOS_ATOS_ORIGINAIS = {
  autuacao: 'Dou comissão ao {comissionado} para rubricar as folhas do processo administrativo NUP {nup} referente à ' +
    'Dispensa Eletrônica de Licitação nº {dispensa}, desta OM (UASG {uasg}).',
  atoEtp: 'O presente Estudo Técnico Preliminar, cuja finalidade é {finalidade}, bem como, intenta-se por intermédio deste ' +
    'instrumento, fornecer informações necessárias para subsidiar o respectivo certame. Destarte, encontram-se evidenciados todos os ' +
    'elementos necessários à identificação do problema a ser resolvido e a melhor solução dentre as possíveis, de modo a permitir com ' +
    'clareza a avaliação da viabilidade técnica e socioeconômica da contratação.',
  autorizacao: 'AUTORIZO a abertura do Processo Administrativo NUP nº {nup}, referente à Dispensa Eletrônica de Licitação nº ' +
    '{dispensa} desta OM (UASG {uasg}), para {finalidade}, conforme preconizado no artigo 72, inciso II, da Lei nº 14.133/2021.',
  declaracao: 'Declarar que a despesa decorrente da {assuntoMin} contribui para {contribuicao}. A presente despesa encontra-se ' +
    'adequada, em termos orçamentários e financeiros, com a Lei Orçamentária Anual e compatível com o Plano Plurianual e com a Lei de ' +
    'Diretrizes Orçamentárias.',
  atoTr: 'O presente Termo de Referência tem como finalidade {finalidade}, bem como, intenta-se por intermédio deste instrumento, ' +
    'fornecer informações necessárias para subsidiar o respectivo certame. Destarte, encontram-se evidenciados todos os elementos ' +
    'necessários à identificação do objeto, os custos inerentes da contratação e todos os critérios para participação de forma clara e ' +
    'concisa, parametrizando a escolha da proposta mais vantajosa.'
};
CAMPOS.atos = [
  ['autuacao', '02. Termo de Autuação'],
  ['atoEtp', '05. Ato de Aprovação do ETP'],
  ['autorizacao', '06. Autorização de Abertura'],
  ['declaracao', '09. Declaração Orçamentária (RESOLVE)'],
  ['atoTr', '14. Ato de Aprovação do TR']
];
const CAMPOS_VARS = [
  ['dispensa', 'nº da dispensa'], ['nup', 'NUP'], ['assunto', 'assunto'], ['assuntoMin', 'assunto em minúscula'],
  ['finalidade', 'finalidade'], ['contribuicao', 'contribuição'], ['comissionado', 'quem rubrica'], ['om', 'OM'],
  ['uasg', 'UASG'], ['ordFuncao', 'função do ordenador']
];

function modelosAtos() { return DB.dados.modelosDisp || (DB.dados.modelosDisp = {}); }
function modeloAto(k) { const m = modelosAtos()[k]; return m && m.texto ? m.texto : MODELOS_ATOS_ORIGINAIS[k]; }

/* Valores automáticos dos metadados (usados quando o campo fica em branco). */
function metaAuto(P, t) {
  const C = DB.dados.dispCfg || {};
  const assunto = (t._assunto || '[assunto]').replace(/\.$/, '') + '.';
  const sem = assunto.replace(/\.$/, '');
  const finalidade = /^Contratação de serviço de /i.test(sem) ? 'realizar a ' + sem.replace(/^Contratação de serviço de /i, '')
    : /^Aquisição de /i.test(sem) ? 'adquirir ' + sem.replace(/^Aquisição de /i, '')
      : sem.charAt(0).toLowerCase() + sem.slice(1);
  const doOm = C.om ? ' ' + contr('o ' + C.om) : null;
  return {
    assunto, finalidade: doOm && finalidade.endsWith(doOm) ? finalidade.slice(0, -doOm.length) + ' da OM' : finalidade,
    contribuicao: 'a prontidão operativa da OM',
    comissionado: [C.respPosto, (C.respNome || '').toUpperCase()].filter(Boolean).join(' ') || '[posto e nome]',
    dataCapa: hojeIso()
  };
}

function metaVars(P, t) {
  const C = DB.dados.dispCfg || {};
  const a = metaAuto(P, t);
  const v = k => (P[k] && String(P[k]).trim()) || a[k];
  const assunto = v('assunto');
  const sem = assunto.replace(/\.$/, '');
  return {
    dispensa: P.numeroDispensa || '[nº/ano]', nup: P.processoNum || '[NUP]', assunto,
    assuntoMin: sem.charAt(0).toLowerCase() + sem.slice(1), finalidade: v('finalidade').replace(/\.$/, ''),
    contribuicao: v('contribuicao').replace(/\.$/, ''), comissionado: v('comissionado'), om: C.om || '[OM]',
    uasg: C.uasg || '[UASG]', ordFuncao: C.ordFuncao || 'Ordenador de Despesas', dataCapa: v('dataCapa')
  };
}

function preencherModelo(txt, vars) { return txt.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)); }

/* Texto concreto → modelo: troca os valores desta dispensa pelos {campos}, do mais longo ao mais curto. */
function generalizar(txt, vars) {
  const pares = CAMPOS_VARS.map(([k]) => [k, String(vars[k] || '')]).filter(([, val]) => val.length >= 3 && !/^\[/.test(val))
    .sort((a, b) => b[1].length - a[1].length);
  let s = txt;
  pares.forEach(([k, val]) => { s = s.split(val).join('{' + k + '}'); });
  return s;
}

function textosAtos(P, t) {
  const vars = metaVars(P, t);
  CAMPOS.atos.forEach(([k]) => { t[k] = preencherModelo(modeloAto(k), vars); });
  return t;
}

/* ---------- peças do processo ---------- */
/* Classificação orçamentária (opcional): sai na Declaração Orçamentária quando preenchida. */
function dotacaoTxt(P) {
  const d = [['Programa de Trabalho (PTRES)', P.ptres], ['Fonte de Recursos', P.fonte], ['Natureza da Despesa', P.natureza], ['Plano Interno', P.planoInterno]]
    .filter(([, v]) => String(v || '').trim());
  return d.length ? 'A despesa correrá à conta da seguinte classificação orçamentária: ' + d.map(([r, v]) => r + ' ' + v).join('; ') + '.' : '';
}

const PECAS = [
  { n: '01', nome: 'Capa', arq: 'CAPA', gera: 'capa' },
  { n: '02', nome: 'Termo de Autuação', arq: 'TERMO_DE_AUTUACAO', gera: 'autuacao' },
  { n: '03', nome: 'Documento de Formalização da Demanda (DFD)', arq: 'DFD', gera: 'dfd' },
  { n: '04', nome: 'Estudo Técnico Preliminar (ETP)', arq: 'ETP', gera: 'etp', compras: 'etp' },
  { n: '05', nome: 'Ato de Aprovação do ETP', arq: 'ATO_DE_APROVACAO_ETP', gera: 'atoEtp' },
  { n: '06', nome: 'Autorização de Abertura', arq: 'AUTORIZACAO_DE_ABERTURA', gera: 'autorizacao' },
  { n: '07', nome: 'Mapa de Riscos', arq: 'MAPA_DE_RISCOS', gera: 'riscos' },
  { n: '09', nome: 'Declaração Orçamentária (LRF)', arq: 'DECLARACAO_ORCAMENTARIA', gera: 'declaracao' },
  { n: '12', nome: 'Aviso de Contratação Direta', arq: 'AVISO', gera: 'aviso', compras: 'aviso', soServico: true },
  { n: '13', nome: 'Termo de Referência (TR)', arq: 'TR', gera: 'tr', compras: 'tr', soServico: true },
  { n: '14', nome: 'Ato de Aprovação do TR', arq: 'ATO_DE_APROVACAO_TR', gera: 'atoTr' }
];
/* Aviso e TR em Word só existem no modelo de serviço; na dispensa de material saem os textos do Compras.gov.br. */
const temWord = (x, P) => x.gera && !(x.soServico && ehMaterial(P));

const TIPOS_DFD = ['Serviço não continuado', 'Serviço continuado SEM dedicação exclusiva de mão de obra',
  'Serviço continuado COM dedicação exclusiva de mão de obra', 'Material de consumo', 'Material permanente/equipamento'];

/* Texto do CHEMAQ em parágrafos (uma linha por parágrafo). Com espaco, intercala parágrafos vazios, como no ETP e no DFD. */
function paragrafos(txt, espaco) {
  const l = String(txt || '').split(/\n+/).map(x => x.trim()).filter(Boolean);
  return espaco ? l.flatMap((x, i) => i ? ['', x] : [x]) : l;
}
const comPrefixo = (pre, linhas) => linhas.map((l, i) => i ? l : pre + l);
const diasTxt = n => n + ' (' + extensoInteiro(n) + ') dias';
const regimeTxt = P => 'empreitada por preço ' + (criterioDe(P).id === 'item' && (P.itens || []).length > 1
  ? 'unitário (art. 6º, inciso XXVIII, da Lei nº 14.133/2021)' : 'global (art. 6º, inciso XXIX, da Lei nº 14.133/2021)');

/* Linhas da tabela do TR (texto "ITEM | ESPECIFICAÇÃO | ..." do CHEMAQ) na ordem das colunas do modelo. */
function itensTabela(txt) {
  const ls = String(txt || '').split('\n').filter(l => l.trim());
  const cab = (ls.shift() || '').split('|').map(c => c.trim().toUpperCase());
  const col = re => cab.findIndex(c => re.test(c));
  const ix = { item: 0, espec: col(/ESPECIF/), cod: col(/CAT|C[ÓO]D/), un: col(/UNID/), qtd: col(/QTD|QUANT/), vu: col(/UNIT/), vt: col(/TOTAL/) };
  return ls.map(l => l.split('|').map(c => c.trim())).filter(c => !/^TOTAL$/i.test(c[0])).map(c => /^\d+$/.test(c[0])
    ? Object.fromEntries(Object.entries(ix).map(([k, i]) => [k, i >= 0 ? c[i] || '' : '']))
    : { item: '', espec: c[0], cod: '', qtd: '', un: '', vu: '', vt: c[c.length - 1] || '' });
}

/* ---- Textos do Compras.gov.br em Word: um .docx por documento, campo a campo, na casca do modelo da peça ---- */
const COMPRAS_DOC = {
  etp: { n: '04', arq: 'ETP', modelo: '04-ETP', titulo: 'Estudo Técnico Preliminar', num: 'numETP' },
  aviso: { n: '12', arq: 'AVISO', modelo: '12-AVISO', titulo: 'Aviso de Contratação Direta', num: 'numAviso' },
  tr: { n: '13', arq: 'TR', modelo: '13-TR', titulo: 'Termo de Referência', num: 'numTR' }
};
const wx = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const TNR = '<w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman"/>';
/* Parágrafo no padrão das peças: op = {jc, b, sz, tnr, i, cor, antes, depois, keep} */
function wp(txt, op) {
  op = op || {};
  const rpr = (op.tnr ? TNR : '') + (op.b ? '<w:b/>' : '<w:b w:val="0"/>') + (op.i ? '<w:i/>' : '') +
    (op.cor ? '<w:color w:val="' + op.cor + '"/>' : '') + (op.sz ? '<w:sz w:val="' + op.sz + '"/>' : '');
  return '<w:p><w:pPr>' + (op.keep ? '<w:keepNext/>' : '') + '<w:spacing w:before="' + (op.antes || 0) + '" w:after="' +
    (op.depois == null ? 100 : op.depois) + '"/><w:jc w:val="' + (op.jc || 'both') + '"/></w:pPr>' +
    (txt ? '<w:r><w:rPr>' + rpr + '</w:rPr><w:t xml:space="preserve">' + wx(txt) + '</w:t></w:r>' : '') + '</w:p>';
}
/* Tabela no estilo do modelo (TableGrid, cabeçalho cinza). */
function wtab(linhas, larg, cab) {
  return '<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:type="dxa" w:w="' + larg.reduce((a, b) => a + b, 0) +
    '"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>' + larg.map(w => '<w:gridCol w:w="' + w + '"/>').join('') + '</w:tblGrid>' +
    linhas.map((l, i) => '<w:tr>' + larg.map((w, j) => '<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="' + w + '"/>' +
      (cab && !i ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : '') + '</w:tcPr>' +
      [].concat(l[j] == null ? '' : l[j]).map(t => wp(t, { jc: cab && !i ? 'center' : 'both', b: cab && !i, sz: cab ? 18 : null, depois: 60 })).join('') +
      '</w:tc>').join('') + '</w:tr>').join('') + '</w:tbl>';
}
/* Estrutura de cada documento como o Compras.gov.br pede (ETP digital e modelos da AGU de TR e Aviso que o sistema carrega),
 * na ordem e com os nomes das seções do sistema. Cada seção traz os campos do CHEMAQ que a preenchem:
 *   'chave'            texto do CHEMAQ (CAMPOS);
 *   [rótulo, fn(P, v)] texto montado aqui com os dados da dispensa;
 *   null               seção que fica com o texto-padrão do modelo da AGU (só conferir). */
const ESTRUTURA_COMPRAS = {
  etp: [
    ['1. Informações Básicas', [['Número do processo', (P, v) => v.nup]]],
    ['2. Descrição da necessidade', ['necessidade']],
    ['3. Área requisitante', ['etpArea']],
    ['4. Descrição dos Requisitos da Contratação', ['requisitos']],
    ['5. Levantamento de Mercado', ['mercado']],
    ['6. Descrição da solução como um todo', ['solucao']],
    ['7. Estimativa das Quantidades a serem Contratadas', ['quantidades']],
    ['8. Estimativa do Valor da Contratação', ['etpValor']],
    ['9. Justificativa para o Parcelamento ou não da Solução', ['parcelamento']],
    ['10. Contratações Correlatas e/ou Interdependentes', ['correlatas']],
    ['11. Alinhamento entre a Contratação e o Planejamento', ['alinhamento']],
    ['12. Benefícios a serem alcançados com a contratação', ['beneficiosTxt']],
    ['13. Providências a serem Adotadas', ['providencias']],
    ['14. Possíveis Impactos Ambientais', ['impactos']],
    ['15. Declaração de Viabilidade', ['viabilidade']]
  ],
  tr: [
    ['1. Condições gerais da contratação', ['trObjeto', 'trTabela', 'trDivergencia', 'trVigencia']],
    ['2. Fundamentação e descrição da necessidade da contratação', [['2.1. Fundamentação', (P, v, tf) => tf('necessidade')], 'trPar']],
    ['3. Descrição da solução como um todo', [['3.1. Descrição da solução', (P, v, tf) => tf('solucao')]]],
    ['4. Requisitos da contratação', ['trRequisitos']],
    ['5. Modelo de execução do objeto', ['trExecucao', 'trGarantia']],
    ['6. Modelo de gestão do contrato', null],
    ['7. Sanções administrativas', null],
    ['8. Critérios de medição e de pagamento', null],
    ['9. Forma e critérios de seleção do fornecedor', [['9.1. Forma de seleção', () => 'O fornecedor será selecionado por meio de dispensa eletrônica, com fundamento no art. 75, inciso II, da Lei nº 14.133/2021.']]],
    ['10. Estimativas do valor da contratação', [['10.1. Valor máximo aceitável', (P, v) => 'O custo estimado total da contratação é de ' + v.valorExtenso + ', conforme a pesquisa de preços que instrui o processo.']]],
    ['11. Adequação orçamentária', [['11.1. Dotação', P => dotacaoTxt(P) || 'A despesa correrá à conta dos recursos consignados no orçamento da União para o exercício, na dotação a ser indicada pela UGE.']]],
    ['12. Informações não sigilosas', null]
  ],
  aviso: [
    ['Preâmbulo', ['avisoPreambulo']],
    ['1. Objeto da contratação direta', ['avisoObjeto', 'avisoItem', 'avisoGerais']],
    ['2. Registro de preços', [['2.1', () => 'Não se aplica.']]],
    ['3. Participação na dispensa eletrônica', [['3.2. Participação exclusiva', P => {
      const val = num(P.valor) != null ? num(P.valor) : numBR(P.valor);
      return !(val >= 80000) ? 'Participação exclusiva de Microempresas (ME), Empresas de Pequeno Porte (EPP), Microempreendedores Individuais (MEI) e sociedades cooperativas equiparadas, por se tratar de contratação com valor total estimado inferior a R$ 80.000,00 (art. 48, inciso I, da Lei Complementar nº 123/2006).'
        : 'Participação ampla: valor total estimado superior a R$ 80.000,00, não se aplicando a exclusividade do art. 48, inciso I, da Lei Complementar nº 123/2006.';
    }]]],
    ['4. Ingresso na disputa e apresentação das propostas', [['4.7. Validade da proposta', () => '60 (sessenta) dias.'],
      ['4.10. Vistoria', (P, v) => 'Facultada, conforme o item 5.4 do Termo de Referência, mediante agendamento com a ' + ((DB.dados.dispCfg || {}).setor || 'Divisão de Máquinas') + ', podendo ser substituída por declaração do fornecedor.']]],
    ['5. Fase de lances', [['5.3.2. Intervalo mínimo entre lances', () => '2% (dois por cento) do valor inicial do item (art. 14, § 1º, da IN SEGES/ME nº 67/2021).']]],
    ['6. Julgamento das propostas', null],
    ['7. Habilitação', [['7.3. Prazo para documentos complementares', () => '2 (duas) horas.']]],
    ['8. Ata de registro de preços', [['', () => 'Não se aplica.']]],
    ['9. Formação do cadastro de reserva', [['', () => 'Não se aplica.']]],
    ['10. Condições para a contratação', [['10.2. Aceite da nota de empenho', () => '3 (três) dias corridos, prorrogável por igual período.'],
      ['10.4. Vigência e execução', (P, v, tf) => tf('trVigencia') + '\n' + 'Prazo de ' + (ehMaterial(P) ? 'entrega' : 'execução') + ': ' + v.prazo + ' corridos, contados do recebimento da nota de empenho.']]],
    ['11. Sanções administrativas', [['11.2. b) Multas', () => 'Moratória de 0,5% (cinco décimos por cento) por dia de atraso, até o limite de 30 (trinta) dias; compensatória de 10% (dez por cento) a 20% (vinte por cento) do valor do contrato, iguais às do Termo de Referência.']]],
    ['12. Disposições gerais', [['12.12. Anexos', (P, v) => 'ANEXO I – Termo de Referência nº ' + v.numTR + ' e seus anexos.\nANEXO II – Termo de Ciência e Concordância.']]]
  ]
};
const NOTA_MODELO = 'Seção com o texto-padrão do modelo da AGU já carregado no Compras.gov.br. Só conferir; não há o que colar.';

function textosComprasXml(doc, P) {
  const D = COMPRAS_DOC[doc], C = DB.dados.dispCfg || {}, pad = textosPadrao(P), tf = k => textoFinal(P, k, pad);
  const v = Processo.vars(P), rot = Object.fromEntries(CAMPOS[doc].map(([k, r]) => [k, r]));
  const nDoc = P[D.num] || P.numeroDispensa || '';
  const quadro = txt => {
    const ps = String(txt || '').split(/\n+/).map(l => l.trim()).filter(Boolean);
    return wtab([[ps.length ? ps : ['']]], [9638], false);
  };
  const sub = t => t ? wp(t, { b: true, keep: true, antes: 120, depois: 60, jc: 'left' }) : '';
  let x = wp((C.om || '[OM]').toUpperCase(), { jc: 'center', b: true, sz: 20, antes: 120, depois: 200 }) +
    wp(D.titulo + (nDoc ? ' ' + nDoc : ''), { jc: 'center', b: true, sz: 40, tnr: true, depois: 80 }) +
    wp('Textos para os campos do Compras.gov.br', { jc: 'center', i: true, sz: 20, cor: '595959', depois: 240 }) +
    wtab([['Processo (NUP)', 'Dispensa', 'UASG'], [P.processoNum || '[NUP]', P.numeroDispensa || '[nº]', C.uasg || '[UASG]']], [3213, 3213, 3212], true) +
    wp('As seções seguem a ordem e os nomes do Compras.gov.br. Copie o texto de dentro de cada quadro e cole no campo correspondente do sistema.',
      { i: true, sz: 18, cor: '595959', antes: 160, depois: 0 });
  ESTRUTURA_COMPRAS[doc].forEach(([tit, campos]) => {
    x += wp(tit, { b: true, sz: 26, tnr: true, keep: true, antes: 240, depois: 120, jc: 'left' });
    if (!campos) { x += wp(NOTA_MODELO, { i: true, sz: 18, cor: '595959' }); return; }
    campos.forEach(c => {
      if (Array.isArray(c)) { x += sub(c[0]) + quadro(c[1](P, v, tf)); return; }
      const txt = tf(c);
      if (c === 'trTabela') {
        const ls = String(txt || '').split('\n').filter(l => l.trim()).map(l => l.split('|').map(t => t.trim()));
        const nc = Math.max(1, ...ls.map(l => l.length));
        const larg = nc === 7 ? [600, 3400, 1000, 900, 700, 1500, 1538] : Array(nc).fill(Math.floor(9638 / nc));
        x += sub('Tabela dos itens') + wtab(ls.length ? ls : [['']], larg, true);
      } else {
        const r = String(rot[c] || '');
        x += sub(r === tit || /^\d+\.\s+\D/.test(r) ? '' : r) + quadro(txt);
      }
    });
  });
  return x + wp('');
}

const Processo = {
  /* Campos comuns a todas as peças. */
  vars(P) {
    const C = DB.dados.dispCfg || {}, pad = textosPadrao(P), mv = metaVars(P, pad);
    const navio = (DB.dados.navio || {}).nome || C.om || '';
    const material = ehMaterial(P);
    const valor = num(P.valor) != null ? num(P.valor) : numBR(P.valor);
    const prazo = parseInt(P.prazo, 10) || (material ? 10 : 60), garantia = parseInt(P.garantia, 10) || 180;
    const crit = criterioDe(P);
    return {
      OM: (C.om || '[OM]').toUpperCase(), om: C.om || '[OM]', cidade: C.cidade || '[cidade]', uasg: C.uasg || '[UASG]',
      nup: mv.nup, dispensa: mv.dispensa, assunto: mv.assunto, dataCapa: dataBr(mv.dataCapa), data: dataBr(hojeIso()),
      ordNome: (C.ordNome || '[ordenador de despesas]').toUpperCase(), ordPosto: C.ordPosto || '', ordFuncao: C.ordFuncao || 'Ordenador de Despesas',
      respNome: (C.respNome || '[responsável]').toUpperCase(), respPosto: C.respPosto || '', respTel: C.respTel || '', respMat: C.respMat || '',
      respEmail: C.respEmail || '', areaReq: (C.setor || 'Divisão de Máquinas') + (navio ? ' - ' + navio : ''),
      obtencao: C.obtencao || 'Divisão de Obtenção da UGE',
      cat: material ? 'CATMAT' : (P.catTipo || 'CATSER'), catNome: material ? 'material' : 'serviço', catPlural: material ? 'materiais' : 'serviços',
      categoria: material ? 'II - compra, inclusive por encomenda' : 'V - prestação de serviços, inclusive os técnico-profissionais especializados',
      CRITERIO: crit.v, numTR: P.numTR || mv.dispensa, dataSessao: P.dataSessao ? dataBr(P.dataSessao) : '', horario: P.horarioLances || '08:00 às 14:00',
      objetoTr: mv.assunto.replace(/\.$/, ''), finalidade: mv.finalidade, garantia: diasTxt(garantia), prazo: diasTxt(prazo),
      localExec: maiusc1(C.local || 'a bordo do navio'), regimeTr: 'A execução do objeto dar-se-á sob o regime de ' + regimeTxt(P) + '.',
      valorTotal: valor != null ? 'R$ ' + moeda(valor) : '', valorExtenso: valor != null ? 'R$ ' + moeda(valor) + ' (' + extensoReais(valor) + ')' : '[valor]',
      fonte: P.fonte || '', ptres: P.ptres || '', natureza: P.natureza || '', planoInterno: P.planoInterno || ''
    };
  },

  /* Dados de cada peça: campos curtos, blocos de parágrafos e itens da tabela. */
  dados(peca, P) {
    const pad = textosPadrao(P), tf = k => textoFinal(P, k, pad), v = this.vars(P);
    const b = {};
    let itens = null;
    switch (peca.gera) {
      case 'autuacao': case 'atoEtp': case 'autorizacao': case 'atoTr':
        b.corpo = paragrafos(tf(peca.gera)); break;
      case 'declaracao':
        b.corpo = paragrafos(tf('declaracao')).concat(dotacaoTxt(P) ? [dotacaoTxt(P)] : []); break;
      case 'dfd':
        TIPOS_DFD.forEach((t, i) => { v['x' + (i + 1)] = P.tipoObjeto === t ? 'X' : ' '; });
        CAMPOS.dfd.forEach(([k]) => { b[k] = paragrafos(tf(k), true); }); break;
      case 'etp': {
        v.numDoc = P.numETP || v.dispensa;
        CAMPOS.etp.forEach(([k]) => { b[k] = paragrafos(tf(k), true); });
        const area = tf('etpArea'), ar = area.match(/Área requisitante:\s*(.*)/i), rs = area.match(/Responsável:\s*(.*)/i);
        if (ar && ar[1].trim()) v.areaReq = ar[1].trim();
        if (rs && rs[1].trim()) v.respNome = rs[1].trim().toUpperCase();
        const via = tf('viabilidade').split(/\n\s*15\.1\.[^\n]*\n/);
        b.viabilidade = paragrafos(via[0], true); b.viabilidadeJust = paragrafos(via.slice(1).join('\n'), true);
        break;
      }
      case 'aviso': {
        v.numDoc = P.numAviso || v.dispensa;
        b.torna = String(tf('avisoPreambulo')).split('\n').filter(l => /^Torna-se/.test(l.trim()));
        b.objeto = comPrefixo('1.1. ', paragrafos(tf('avisoObjeto'))).concat(comPrefixo('1.1.1. ', paragrafos(tf('avisoItem'))), paragrafos(tf('avisoGerais')));
        b.regime = ['1.3. O serviço objeto desta contratação é caracterizado como comum, sob o regime de ' + regimeTxt(P) + ', conforme o Termo de Referência.'];
        const valor = num(P.valor) != null ? num(P.valor) : numBR(P.valor);
        b.exclusiva = [!(valor >= 80000)
          ? '3.2. Participação Exclusiva (Lei Complementar nº 123/2006): Por se tratar de contratação com valor total estimado inferior a R$ 80.000,00 (oitenta mil reais), a participação nesta dispensa eletrônica é destinada exclusivamente a Microempresas (ME) e Empresas de Pequeno Porte (EPP), bem como a Microempreendedores Individuais (MEI) e sociedades cooperativas equiparadas, ressalvadas as hipóteses de restrição de competitividade previstas na legislação.'
          : '3.2. Participação ampla: por se tratar de contratação com valor total estimado superior a R$ 80.000,00 (oitenta mil reais), não se aplica a participação exclusiva de que trata o art. 48, inciso I, da Lei Complementar nº 123/2006.'];
        break;
      }
      case 'tr': {
        v.numDoc = P.numTR || v.dispensa;
        b.escopo = paragrafos(tf('trObjeto'));
        itens = itensTabela(tf('trTabela'));
        v.divergencia = paragrafos(tf('trDivergencia')).join(' ').replace(/^1\.\d\.\s*/, '');
        v.vigencia = paragrafos(tf('trVigencia')).join(' ');
        b.necessidade = paragrafos(tf('necessidade'));
        b.par = paragrafos(tf('trPar'));
        b.solucao = comPrefixo('3.1. ', paragrafos(tf('solucao')));
        b.requisitos = paragrafos(tf('trRequisitos')).map((l, i) => '4.1.' + (6 + i) + '. ' + l.replace(/^\d+(\.\d+)*\.\s*/, ''));
        b.atestado = [];
        break;
      }
    }
    return { v, b, itens };
  },

  nome(peca, P) {
    return peca.n + '-' + peca.arq + (P.numeroDispensa ? '-' + P.numeroDispensa.replace(/\W+/g, '-') : '') + '.docx';
  },

  /* Bytes do .docx de uma peça, preenchendo o modelo em Word da última dispensa. */
  async bytes(peca, P) {
    const { v, b, itens } = this.dados(peca, P);
    return Modelos.gerar(peca.n + '-' + peca.arq, v, b, itens);
  },

  nomeCompras(doc, P) {
    const D = COMPRAS_DOC[doc];
    return D.n + '-' + D.arq + '-textos-Compras' + (P.numeroDispensa ? '-' + P.numeroDispensa.replace(/\W+/g, '-') : '') + '.docx';
  },
  async bytesCompras(doc, P) {
    return Modelos.gerarCorpo(COMPRAS_DOC[doc].modelo, this.vars(P), textosComprasXml(doc, P));
  },
  async baixarCompras(doc) {
    const P = Dispensa.atual;
    try {
      baixarArquivo(this.nomeCompras(doc, P), await this.bytesCompras(doc, P), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    } catch (e) { toast('Não foi possível gerar o Word: ' + e.message, true); }
  },

  async baixar(n) {
    const P = Dispensa.atual, peca = PECAS.find(x => x.n === n);
    try {
      baixarArquivo(this.nome(peca, P), await this.bytes(peca, P), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    } catch (e) { toast('Não foi possível gerar a peça: ' + e.message, true); }
  },

  /* Todas as peças em Word, mais os textos de ETP, Aviso e TR para colar no Compras.gov.br (um .docx de cada), num .zip. */
  async baixarTudo() {
    const P = Dispensa.atual;
    const pendentes = this.pendencias(P);
    if (pendentes.length && !confirmar('Ainda faltam: ' + pendentes.join(', ') + '.\nOs documentos sairão com [marcadores] nesses pontos. Baixar assim mesmo?')) return;
    try {
      const arqs = {};
      for (const x of PECAS.filter(x => temWord(x, P))) arqs[this.nome(x, P)] = await this.bytes(x, P);
      for (const doc of ['etp', 'aviso', 'tr']) arqs[this.nomeCompras(doc, P)] = await this.bytesCompras(doc, P);
      const nome = 'Dispensa' + (P.numeroDispensa ? '_' + P.numeroDispensa.replace(/\W+/g, '_') : '') + '.zip';
      baixarArquivo(nome, Docx.zipBytes(arqs), 'application/zip');
    } catch (e) { toast('Não foi possível gerar as peças: ' + e.message, true); }
  },

  pendencias(P) {
    const C = DB.dados.dispCfg || {};
    const f = [];
    if (!P.numeroDispensa) f.push('nº da dispensa');
    if (!P.processoNum) f.push('NUP');
    if (!C.om) f.push('OM (Configurações)');
    if (!C.uasg) f.push('UASG (Configurações)');
    if (!C.ordNome) f.push('ordenador de despesas (Configurações)');
    if (!C.respNome) f.push('responsável pela demanda (Configurações)');
    return f;
  },

  /* Aba "Processo completo": a lista de peças, na ordem dos autos. */
  render(P) {
    const pend = this.pendencias(P);
    return (pend.length ? '<p class="alerta">Faltam: ' + esc(pend.join(', ')) + '.</p>' : '') +
      PECAS.map(x => (temWord(x, P)
        ? '<button type="button" class="peca" data-peca="' + x.n + '"><i>' + x.n + '</i><span>' + esc(x.nome) + '</span><em>.docx</em></button>' : '') +
        (x.compras ? '<button type="button" class="peca compras" data-compras="' + x.compras + '"><i>' + x.n + '</i><span>' + esc(x.nome) +
          ' · textos do Compras.gov.br</span><em>.docx</em></button>' : '')).join('') +
      '<p class="hint">As peças em Word seguem os modelos da última dispensa (formatação, brasão, cabeçalho e assinaturas). ' +
      'Os “textos do Compras.gov.br” saem em Word campo a campo, cada texto num quadro, para copiar e colar. ' +
      'Os nº 08, 10 e 11 não existem na dispensa eletrônica.' + (ehMaterial(P) ? ' O Aviso e o TR de material ainda não têm modelo completo em Word: use os textos do Compras.gov.br.' : '') + '</p>';
  },

  salvarModelo(k) {
    const P = Dispensa.atual, pad = textosPadrao(P);
    const txt = textoFinal(P, k, pad);
    const modelo = generalizar(txt, metaVars(P, pad));
    modelosAtos()[k] = { texto: modelo, origem: P.numeroDispensa || P.processoNum || '', em: new Date().toISOString() };
    if (P.textos) delete P.textos[k];
    Dispensa.gravar();
    toast('Modelo salvo. As próximas dispensas já usam este texto, com os dados de cada uma.');
  },

  /* Configurações: modelos personalizados. */
  renderModelos() {
    const box = $('#listaModelos'); if (!box) return;
    const m = modelosAtos();
    const ks = CAMPOS.atos.filter(([k]) => m[k] && m[k].texto);
    box.innerHTML = ks.length ? ks.map(([k, rot]) => '<div class="campoDoc"><div class="topo"><b>' + esc(rot) + '</b><span class="acoes">' +
      '<button class="mini" data-modeloorig="' + k + '">Voltar ao original</button></span></div><div class="texto">' + esc(m[k].texto) +
      '</div></div>').join('') : '<p class="hint">Nenhum modelo personalizado. Os atos usam a redação da Dispensa 26/2026.</p>';
  },

  ligar() {
    $('#listaModelos').addEventListener('click', e => {
      const b = e.target.closest('[data-modeloorig]'); if (!b) return;
      if (!confirmar('Voltar este ato à redação original?')) return;
      delete modelosAtos()[b.dataset.modeloorig];
      DB.salvar();
    });
  }
};
