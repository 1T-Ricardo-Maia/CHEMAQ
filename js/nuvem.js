/* Nuvem do CHEMAQ: os dados sincronizados entre aparelhos pelo Supabase.
 *
 * O navegador continua sendo o lugar onde o CHEMAQ trabalha (abre e grava sem
 * internet). Com a nuvem ligada, cada mudança marca "a enviar" e sobe poucos
 * segundos depois; sem conexão ela espera e sobe quando a rede volta. Ao abrir
 * o site, ao voltar para a aba e a cada minuto ele confere se outro aparelho
 * mandou algo novo e traz.
 *
 * Na nuvem fica uma linha por usuário (tabela chemaq_dados) com o banco
 * inteiro em JSON e um número de revisão. Quem grava diz qual revisão tinha;
 * se outro aparelho gravou antes, este traz a versão da nuvem e junta as duas
 * (mesclar, abaixo) antes de enviar. Uma vez por dia vai também uma cópia para
 * chemaq_historico, para voltar atrás se algo sair errado.
 *
 * Fala direto com a API REST do Supabase (sem biblioteca), para o site seguir
 * sendo arquivos simples e abrir offline. */
'use strict';

const NUVEM_SESSAO = 'chemaq.nuvem.sessao';
const NUVEM_SYNC = 'chemaq.nuvem.sync';
const NUVEM_CFG = 'chemaq.nuvem.cfg';
const NUVEM_COPIA = 'chemaq.nuvem.ultimaCopia';
const NUVEM_DIAS_HISTORICO = 45;

function lerLS(chave, padrao) {
  try { const v = JSON.parse(localStorage.getItem(chave)); return v == null ? padrao : v; } catch (e) { return padrao; }
}
function gravarLS(chave, v) {
  try { if (v == null) localStorage.removeItem(chave); else localStorage.setItem(chave, JSON.stringify(v)); } catch (e) { /* sem espaço */ }
}

/* ---- junção de duas versões (deste aparelho e da nuvem) a partir da última versão comum ----
 * Listas de itens com id (equipamentos, OS, combustível, dispensas...) se juntam item a item:
 * o que só um lado criou entra, o que um lado apagou sai (se o outro não mexeu), e quando os
 * dois mexeram no mesmo item vale o deste aparelho. Objetos se juntam campo a campo. */
function nuvemIgual(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function nuvemObjeto(o) { return o != null && typeof o === 'object' && !Array.isArray(o); }
function nuvemComId(l) { return Array.isArray(l) && l.every(x => nuvemObjeto(x) && x.id != null); }

function mesclar(base, loc, rem) {
  if (nuvemIgual(loc, rem)) return loc;
  if (base !== undefined && nuvemIgual(loc, base)) return rem;
  if (base !== undefined && nuvemIgual(rem, base)) return loc;
  if (nuvemComId(loc) && nuvemComId(rem)) return mesclarLista(nuvemComId(base) ? base : [], loc, rem);
  if (nuvemObjeto(loc) && nuvemObjeto(rem)) {
    const b = nuvemObjeto(base) ? base : {}, out = {};
    new Set(Object.keys(loc).concat(Object.keys(rem))).forEach(k => {
      const temB = k in b;
      if (!(k in rem)) { if (!temB || !nuvemIgual(loc[k], b[k])) out[k] = loc[k]; }
      else if (!(k in loc)) { if (!temB || !nuvemIgual(rem[k], b[k])) out[k] = rem[k]; }
      else out[k] = mesclar(temB ? b[k] : undefined, loc[k], rem[k]);
    });
    return out;
  }
  return loc; // os dois mudaram o mesmo valor: vale o deste aparelho
}
function mesclarLista(base, loc, rem) {
  const mapa = l => new Map(l.map(x => [String(x.id), x]));
  const mb = mapa(base), mr = mapa(rem), ml = mapa(loc), out = [];
  loc.forEach(l => {
    const id = String(l.id), b = mb.get(id), r = mr.get(id);
    if (r) out.push(mesclar(b, l, r));
    else if (!b || !nuvemIgual(l, b)) out.push(l); // novo aqui, ou mexido aqui e apagado lá: fica
  });
  rem.forEach(r => {
    const id = String(r.id), b = mb.get(id);
    if (ml.has(id)) return;
    if (!b || !nuvemIgual(r, b)) out.push(r);     // novo lá, ou mexido lá e apagado aqui: fica
  });
  return out;
}

const Nuvem = {
  sessao: null,   // { access_token, refresh_token, expires_at, user: { id, email } }
  sync: null,     // { userId, rev, pendente }
  estado: 'desligada', // desligada | sem-login | ok | enviando | offline | erro
  erro: '',
  _espera: null,
  _rodando: false,
  _denovo: false,

  cfg() {
    const f = typeof NUVEM_CONFIG !== 'undefined' ? NUVEM_CONFIG : {};
    if (f.url && f.anonKey) return { url: f.url.replace(/\/+$/, ''), anonKey: f.anonKey, fixo: true };
    const l = lerLS(NUVEM_CFG, null);
    return l && l.url && l.anonKey ? { url: l.url.replace(/\/+$/, ''), anonKey: l.anonKey, fixo: false } : null;
  },
  logado() { return !!(this.cfg() && this.sessao); },
  uid() { return this.sessao && this.sessao.user && this.sessao.user.id; },

  /* ---------- chamadas ao Supabase ---------- */
  async chamar(caminho, { metodo = 'GET', corpo, prefer, semToken } = {}) {
    const c = this.cfg();
    const h = { apikey: c.anonKey, 'Content-Type': 'application/json' };
    h.Authorization = 'Bearer ' + (!semToken && this.sessao ? this.sessao.access_token : c.anonKey);
    if (prefer) h.Prefer = prefer;
    let r;
    try { r = await fetch(c.url + caminho, { method: metodo, headers: h, body: corpo == null ? undefined : JSON.stringify(corpo) }); }
    catch (e) { const er = new Error('sem conexão com a nuvem'); er.rede = true; throw er; }
    const txt = await r.text();
    let js = null;
    try { js = txt ? JSON.parse(txt) : null; } catch (e) { js = null; }
    if (!r.ok) {
      const er = new Error((js && (js.msg || js.error_description || js.message || js.error)) || ('erro ' + r.status));
      er.status = r.status; er.codigo = js && (js.code || js.error_code);
      throw er;
    }
    return js;
  },
  rest(caminho, op) { return this.chamar('/rest/v1/' + caminho, op); },
  auth(caminho, corpo) { return this.chamar('/auth/v1/' + caminho, { metodo: 'POST', corpo, semToken: true }); },

  guardarSessao(s) {
    if (s && s.access_token) {
      const exp = s.expires_at || Math.floor(Date.now() / 1000) + (Number(s.expires_in) || 3600);
      this.sessao = { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: Number(exp),
        user: { id: s.user && s.user.id, email: s.user && s.user.email } };
    } else this.sessao = null;
    gravarLS(NUVEM_SESSAO, this.sessao);
  },
  async garantirToken() {
    if (!this.sessao) throw new Error('sem login');
    if (this.sessao.expires_at * 1000 - Date.now() > 90000) return;
    try {
      const s = await this.auth('token?grant_type=refresh_token', { refresh_token: this.sessao.refresh_token });
      this.guardarSessao(s);
    } catch (e) {
      if (e.rede) throw e;
      this.guardarSessao(null);
      this.estado = 'sem-login';
      toast('A sessão da nuvem expirou. Entre de novo em Configurações.', true);
      throw e;
    }
  },
  voltarPara() { return location.origin + location.pathname; },

  /* ---------- login ---------- */
  async entrar(email, senha) {
    const s = await this.auth('token?grant_type=password', { email, password: senha });
    this.guardarSessao(s);
    toast('Conectado à nuvem como ' + email + '.');
    this.estado = 'enviando'; this.render();
    await this.sincronizar();
  },
  async criarConta(email, senha) {
    const r = await this.auth('signup?redirect_to=' + encodeURIComponent(this.voltarPara()), { email, password: senha });
    if (r && r.access_token) { this.guardarSessao(r); toast('Conta criada.'); await this.sincronizar(); }
    else toast('Conta criada. Abra o e-mail de confirmação que o Supabase mandou e depois clique em Entrar.');
  },
  async link(email) {
    await this.auth('otp?redirect_to=' + encodeURIComponent(this.voltarPara()), { email, create_user: false });
    toast('Link enviado para ' + email + '. Abra o e-mail neste mesmo navegador.');
  },
  /* Volta do link do e-mail (ou da confirmação da conta): o Supabase traz a sessão no endereço (#access_token=...). */
  async lerRetornoDoEmail() {
    if (!/access_token=|error_description=/.test(location.hash)) return;
    const q = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, '', location.pathname + location.search);
    if (q.get('error_description')) { toast('Link da nuvem: ' + q.get('error_description').replace(/\+/g, ' '), true); return; }
    if (!this.cfg()) return;
    const s = { access_token: q.get('access_token'), refresh_token: q.get('refresh_token'), expires_at: q.get('expires_at'), expires_in: q.get('expires_in') };
    this.guardarSessao(s);
    try {
      const u = await this.chamar('/auth/v1/user');
      this.sessao.user = { id: u.id, email: u.email };
      gravarLS(NUVEM_SESSAO, this.sessao);
      toast('Conectado à nuvem como ' + u.email + '.');
    } catch (e) { this.guardarSessao(null); toast('Não foi possível entrar pelo link: ' + e.message, true); }
  },
  async sair() {
    if (!confirmar('Sair da nuvem neste navegador? Os dados continuam aqui, mas param de sincronizar até você entrar de novo.')) return;
    try { await this.chamar('/auth/v1/logout', { metodo: 'POST' }); } catch (e) { /* sai mesmo sem rede */ }
    this.guardarSessao(null);
    this.estado = 'sem-login';
    this.render();
  },

  /* ---------- sincronização ---------- */
  lerBase() { return Backup.idb('readonly', st => st.get('nuvemBase')).catch(() => null); },
  guardarBase(d) { return Backup.idb('readwrite', st => st.put(d, 'nuvemBase')).catch(() => null); },
  gravarSync() { gravarLS(NUVEM_SYNC, this.sync); },

  /* Chamado pelo DB.salvar a cada mudança feita neste aparelho. */
  mudou() {
    if (!this.sync) return;
    if (!this.sync.pendente) { this.sync.pendente = true; this.gravarSync(); }
    if (this.logado()) { this.agendar(3000); this.render(); }
  },
  agendar(ms) { clearTimeout(this._espera); this._espera = setTimeout(() => this.sincronizar(), ms); },

  /* Troca os dados deste aparelho pelos que vieram da nuvem (já juntados) e redesenha. */
  aplicar(novo) {
    DB.dados = Object.assign(bancoVazio(), novo);
    DB.gravarLocal();
    if (typeof Backup !== 'undefined') Backup.mudou();
    document.dispatchEvent(new CustomEvent('chemaq:mudou'));
  },

  async sincronizar() {
    if (!this.logado()) { this.estado = this.cfg() ? 'sem-login' : 'desligada'; this.render(); return; }
    if (this._rodando) { this._denovo = true; return; }
    if (navigator.onLine === false) { this.estado = 'offline'; this.render(); return; }
    this._rodando = true;
    this.estado = 'enviando'; this.render();
    try {
      await this.garantirToken();
      await this.ciclo();
      this.estado = 'ok'; this.erro = '';
      await this.copiaDiaria();
    } catch (e) {
      if (e.rede) this.estado = 'offline';
      else if (this.sessao) { this.estado = 'erro'; this.erro = e.message; }
      else this.estado = 'sem-login';
    }
    this._rodando = false;
    this.render();
    if (typeof Backup !== 'undefined') Backup.renderAviso();
    if (this._denovo) { this._denovo = false; this.agendar(500); }
  },

  async ciclo() {
    const uid = this.uid(), filtro = 'user_id=eq.' + encodeURIComponent(uid);
    for (let tentativa = 0; tentativa < 5; tentativa++) {
      const s = this.sync;
      const meu = s.userId === uid;
      const linhas = await this.rest('chemaq_dados?select=rev&' + filtro);
      const revNuvem = linhas && linhas.length ? Number(linhas[0].rev) : 0;

      /* 1) Nada na nuvem ainda: este aparelho sobe o que tem (migração dos dados locais). */
      if (!revNuvem) {
        if (!Backup.temDados() && !(meu && s.pendente)) { Object.assign(s, { userId: uid, rev: 0 }); this.gravarSync(); return; }
        const txt = JSON.stringify(DB.dados);
        try {
          await this.rest('chemaq_dados', { metodo: 'POST', prefer: 'return=minimal', corpo: { user_id: uid, dados: JSON.parse(txt), rev: 1, aparelho: this.aparelho() } });
        } catch (e) { if (e.status === 409) continue; throw e; }
        Object.assign(s, { userId: uid, rev: 1, pendente: JSON.stringify(DB.dados) !== txt });
        this.gravarSync(); await this.guardarBase(JSON.parse(txt));
        if (!meu) toast('Dados deste navegador enviados para a nuvem.');
        if (!s.pendente) return; else continue;
      }

      /* 2) A nuvem está na mesma revisão que este aparelho viu por último: só envia, se houver o que enviar. */
      if (meu && revNuvem === s.rev) {
        if (!s.pendente) return;
        const txt = JSON.stringify(DB.dados);
        const r = await this.rest('chemaq_dados?' + filtro + '&rev=eq.' + s.rev + '&select=rev', {
          metodo: 'PATCH', prefer: 'return=representation',
          corpo: { dados: JSON.parse(txt), rev: s.rev + 1, atualizado_em: new Date().toISOString(), aparelho: this.aparelho() } });
        if (!r || !r.length) continue; // outro aparelho gravou no meio: traz e junta
        s.rev += 1; s.pendente = JSON.stringify(DB.dados) !== txt;
        this.gravarSync(); await this.guardarBase(JSON.parse(txt));
        if (!s.pendente) return; else continue;
      }

      /* 3) Outro aparelho gravou (ou é o primeiro login aqui): traz e, se houver mudanças daqui, junta. */
      const lr = await this.rest('chemaq_dados?select=dados,rev&' + filtro);
      if (!lr || !lr.length) continue;
      const nuvem = lr[0].dados || {}, rev = Number(lr[0].rev);
      let novo;
      if (!meu) {
        if (Backup.temDados() && !nuvemIgual(DB.dados, Object.assign(bancoVazio(), nuvem))) {
          const juntar = confirmar('A nuvem já tem dados do CHEMAQ e este navegador também tem dados.\n\n' +
            'OK = JUNTAR os dois (nada se perde).\nCancelar = ficar só com os da nuvem (antes é baixado um backup dos dados deste navegador).');
          if (juntar) novo = mesclar(undefined, DB.dados, nuvem);
          else { Backup.baixar(); novo = nuvem; }
        } else novo = nuvem;
      } else if (s.pendente) {
        novo = mesclar(await this.lerBase() || undefined, DB.dados, nuvem);
      } else novo = nuvem;
      this.aplicar(novo);
      const difere = !nuvemIgual(Object.assign(bancoVazio(), nuvem), DB.dados);
      Object.assign(s, { userId: uid, rev, pendente: difere });
      this.gravarSync(); await this.guardarBase(nuvem);
      if (!difere) return;
    }
    throw new Error('a nuvem mudou várias vezes seguidas; tente de novo');
  },

  aparelho() {
    const ua = navigator.userAgent;
    const so = /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'outro';
    const nav = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'navegador';
    return nav + ' · ' + so;
  },

  /* ---------- cópias diárias na nuvem (para voltar atrás) ---------- */
  async copiaDiaria() {
    const hoje = hojeIso();
    if (localStorage.getItem(NUVEM_COPIA) === hoje || !Backup.temDados()) return;
    const uid = this.uid();
    try {
      const ja = await this.rest('chemaq_historico?select=id&user_id=eq.' + uid + '&criado_em=gte.' + hoje + 'T00:00:00&limit=1');
      if (!ja || !ja.length) await this.rest('chemaq_historico', { metodo: 'POST', prefer: 'return=minimal', corpo: { user_id: uid, dados: DB.dados, aparelho: this.aparelho() } });
      const corte = new Date(Date.now() - NUVEM_DIAS_HISTORICO * 86400000).toISOString();
      await this.rest('chemaq_historico?user_id=eq.' + uid + '&criado_em=lt.' + corte, { metodo: 'DELETE' });
      localStorage.setItem(NUVEM_COPIA, hoje);
    } catch (e) { /* a cópia diária não impede a sincronização */ }
  },
  async listarCopias() {
    const box = $('#copiasNuvem');
    box.innerHTML = '<p class="hint">Buscando…</p>';
    try {
      await this.garantirToken();
      const l = await this.rest('chemaq_historico?select=id,criado_em,aparelho&user_id=eq.' + this.uid() + '&order=criado_em.desc&limit=60');
      box.innerHTML = !l.length ? '<p class="vazio">Nenhuma cópia ainda. A primeira é feita hoje, na próxima sincronização.</p>' :
        '<div class="tabela-wrap"><table class="tabela"><thead><tr><th>Cópia de</th><th>Aparelho</th><th></th></tr></thead><tbody>' +
        l.map(c => '<tr><td>' + new Date(c.criado_em).toLocaleString('pt-BR') + '</td><td>' + esc(c.aparelho || '') + '</td>' +
          '<td><button class="mini" data-nuvem-copia="' + esc(c.id) + '">Voltar para esta</button></td></tr>').join('') + '</tbody></table></div>';
    } catch (e) { box.innerHTML = '<p class="hint">Não foi possível listar: ' + esc(e.message) + '</p>'; }
  },
  async restaurarCopia(id) {
    if (!confirmar('Voltar os dados para esta cópia? O que foi feito depois dela será substituído em todos os aparelhos. Um backup do estado atual é baixado antes.')) return;
    try {
      const l = await this.rest('chemaq_historico?select=dados&id=eq.' + encodeURIComponent(id));
      if (!l || !l.length) throw new Error('cópia não encontrada');
      Backup.baixar();
      DB.substituir(l[0].dados);
      toast('Dados voltaram para a cópia escolhida.');
      $('#copiasNuvem').innerHTML = '';
    } catch (e) { toast('Não foi possível voltar: ' + e.message, true); }
  },

  /* ---------- tela ---------- */
  render() {
    const c = this.cfg(), chip = $('#chipNuvem');
    if (!this.sessao) this.estado = c ? 'sem-login' : 'desligada';
    const pend = this.sync && this.sync.pendente;
    const rot = {
      desligada: ['', ''],
      'sem-login': ['st-semreg', 'Nuvem: entrar'],
      ok: pend ? ['st-avencer', 'A enviar'] : ['st-emdia', 'Sincronizado'],
      enviando: ['st-avencer', 'Sincronizando…'],
      offline: ['st-avencer', pend ? 'Sem internet · a enviar' : 'Sem internet'],
      erro: ['st-vencida', 'Nuvem com erro']
    }[this.estado] || ['', ''];
    if (chip) {
      chip.classList.toggle('hidden', this.estado === 'desligada');
      chip.className = 'selo-st chipNuvem ' + rot[0] + (this.estado === 'desligada' ? ' hidden' : '');
      chip.textContent = rot[1];
      chip.title = this.estado === 'erro' ? 'Erro: ' + this.erro : 'Nuvem (Supabase): abrir em Configurações';
    }
    const est = $('#estadoNuvem');
    if (!est) return;
    $('#formNuvemCfg').classList.toggle('hidden', !!c);
    $('#formNuvemLogin').classList.toggle('hidden', !c || !!this.sessao);
    $('#nuvemLogado').classList.toggle('hidden', !this.sessao);
    $('#nuvemTrocarProjeto').classList.toggle('hidden', !c || c.fixo);
    let t;
    if (!c) t = '<span class="selo-st st-semreg">Desligada</span> Cole o endereço e a chave pública do seu projeto Supabase para ligar.';
    else if (!this.sessao) t = '<span class="selo-st st-semreg">Sem login</span> Entre com o seu e-mail para sincronizar este navegador.';
    else {
      t = '<span class="selo-st ' + rot[0] + '">' + rot[1] + '</span> Conectado como <b>' + esc(this.sessao.user.email || '') + '</b>.';
      if (this.estado === 'erro') t += ' Erro: ' + esc(this.erro) + '.';
      if (this.estado === 'offline') t += ' As mudanças ficam guardadas neste aparelho e sobem quando a internet voltar.';
    }
    est.innerHTML = t;
  },

  ligar() {
    this.sessao = lerLS(NUVEM_SESSAO, null);
    this.sync = Object.assign({ userId: null, rev: 0, pendente: false }, lerLS(NUVEM_SYNC, {}));

    $('#formNuvemCfg').addEventListener('submit', e => {
      e.preventDefault();
      const o = lerForm(e.target);
      const url = o.url.replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
      if (!/^https:\/\/[^/]+$/.test(url)) { toast('O endereço deve ser como https://xxxx.supabase.co', true); return; }
      if (/service_role|sb_secret_/.test(o.anonKey) || this.ehServiceRole(o.anonKey)) { toast('Essa é a chave secreta (service_role). Use a chave pública: anon / publishable.', true); return; }
      gravarLS(NUVEM_CFG, { url, anonKey: o.anonKey });
      toast('Projeto da nuvem guardado. Agora entre com o seu e-mail.');
      this.render();
    });
    $('#nuvemTrocarProjeto').onclick = () => {
      if (!confirmar('Desconectar deste projeto Supabase neste navegador?')) return;
      gravarLS(NUVEM_CFG, null); this.guardarSessao(null); this.render();
    };
    const credenciais = () => {
      const f = $('#formNuvemLogin'), email = f.email.value.trim(), senha = f.senha.value;
      if (!email) { toast('Digite o e-mail.', true); return null; }
      return { email, senha };
    };
    const tratar = p => p.catch(e => toast('Nuvem: ' + (e.rede ? 'sem conexão com a internet' : this.traduzir(e.message)), true));
    $('#formNuvemLogin').addEventListener('submit', e => {
      e.preventDefault();
      const c = credenciais(); if (!c) return;
      if (!c.senha) { toast('Digite a senha (ou use o link por e-mail).', true); return; }
      tratar(this.entrar(c.email, c.senha));
    });
    $('#btnNuvemCriar').onclick = () => {
      const c = credenciais(); if (!c) return;
      if (c.senha.length < 8) { toast('Escolha uma senha com pelo menos 8 caracteres.', true); return; }
      tratar(this.criarConta(c.email, c.senha));
    };
    $('#btnNuvemLink').onclick = () => { const c = credenciais(); if (c) tratar(this.link(c.email)); };
    $('#btnNuvemSync').onclick = () => this.sincronizar().then(() => { if (this.estado === 'ok') toast('Sincronizado.'); });
    $('#btnNuvemSair').onclick = () => this.sair();
    $('#btnNuvemCopias').onclick = () => this.listarCopias();
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-nuvem-copia]'); if (b) this.restaurarCopia(b.dataset.nuvemCopia);
    });

    window.addEventListener('online', () => this.sincronizar());
    window.addEventListener('offline', () => { if (this.logado()) { this.estado = 'offline'; this.render(); } });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.sincronizar(); });
    setInterval(() => { if (document.visibilityState === 'visible' && this.logado()) this.sincronizar(); }, 60000);

    this.render();
    this.lerRetornoDoEmail().then(() => this.sincronizar());
  },

  ehServiceRole(k) {
    try { return JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; } catch (e) { return false; }
  },
  traduzir(m) {
    const t = {
      'Invalid login credentials': 'e-mail ou senha incorretos',
      'Email not confirmed': 'e-mail ainda não confirmado: abra o e-mail que o Supabase mandou',
      'User already registered': 'já existe conta com este e-mail: clique em Entrar',
      'Signups not allowed for this instance': 'o cadastro de novas contas está desligado no Supabase',
      'Signups not allowed for otp': 'não há conta com este e-mail: crie a conta primeiro'
    };
    return t[m] || m;
  }
};
