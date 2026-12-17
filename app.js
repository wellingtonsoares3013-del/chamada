/* CHAMADA DOS TERCEIROS – Obra 1312 (app SEPARADO dos apps de Parte Diária)
   O apontador escolhe a empresa, marca PRESENTE ou FALTA de cada pessoa da base de RH dos terceiros (aba TERCEIROS)
   e salva. A chamada sobe sozinha para a nuvem da chamada (pasta CHAMADA_NUVEM, privada) e vale direto
   (sem OK do ADMIN). No PC, o "8 - Gravar na planilha" grava na planilha de chamada pelo Excel.
   Impressão: a lista com presença/falta e o contador por função (quantos de cada cargo vieram), por empresa. */
'use strict';
const VERSAO = '1.0.0';
const FORMATO = 'CHAMADA-TERC', FORMATO_LISTAS = 'CHAMADA-TERC-LISTAS';
const DIAS_GUARDA = 7;          // LGPD: o celular guarda só 1 semana
const DIAS_ATRAS = 7;           // chamada de até 7 dias atrás (esqueceu de salvar ontem, etc.)

/* ------------------------------------------------------------------ utilidades */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim().replace(/\s+/g, ' ');
const isoLocal = d => { d = new Date(d); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const hojeISO = () => isoLocal(new Date());
const br = iso => iso ? iso.slice(0, 10).split('-').reverse().join('/') : '';
const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const dataLonga = iso => { const d = new Date(iso + 'T12:00:00'); return `${DIAS[d.getDay()]}, ${br(iso)}`; };
const agoraBR = (iso = new Date().toISOString()) => { const d = new Date(iso); return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); };
const horaBR = iso => iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
const clone = o => JSON.parse(JSON.stringify(o));
const erroNosso = m => Object.assign(new Error(m), { nossa: true });
const emPortugues = (e, padrao) => (e && e.nossa) ? e.message : padrao;
const ordena = arr => arr.sort((a, b) => norm(a).localeCompare(norm(b)));
const slug = s => (norm(s).replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'X').slice(0, 60);
const carimbo = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().replace(/[-:T]/g, '').slice(0, 14); };
function aviso(msg, ms = 2600) {
  const el = $('#aviso'); el.textContent = msg; el.hidden = false;
  clearTimeout(aviso.t); aviso.t = setTimeout(() => { el.hidden = true; }, ms);
}
async function registrar() { /* o registro de quem fez o quê fica na nuvem (planilha REGISTRO_NUVEM) */ }

/* código de conferência: 10 primeiros caracteres do SHA-256 do conteúdo (o PC recalcula igual) */
async function sha256(txt) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
}
function canonico(v) {
  if (Array.isArray(v)) return '[' + v.map(canonico).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonico(v[k])).join(',') + '}';
  return JSON.stringify(v ?? null);
}
const conteudoChamada = c => ({
  data: c.data, empresa: c.empresa, versao: c.versao, salvo_em: c.salvo_em, apontador: c.apontador?.nome || '',
  pessoas: c.pessoas.map(x => ({ nome: x.nome, funcao: x.funcao || '', presenca: x.presenca, obs: x.obs || '', fora_da_lista: !!x.fora_da_lista })),
});

/* ------------------------------------------------------------------ banco no aparelho (IndexedDB próprio deste app) */
const BD = {
  db: null,
  abrir() {
    return new Promise((ok, erro) => {
      const r = indexedDB.open('chamadaterc', 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('cfg')) db.createObjectStore('cfg');
        if (!db.objectStoreNames.contains('chamadas')) db.createObjectStore('chamadas', { keyPath: 'id' });
      };
      r.onsuccess = () => { BD.db = r.result; ok(); };
      r.onerror = () => erro(r.error);
    });
  },
  _tx(loja, modo, fn) {
    return new Promise((ok, erro) => {
      const t = BD.db.transaction(loja, modo); const r = fn(t.objectStore(loja));
      t.oncomplete = () => ok(r && r.result); t.onerror = () => erro(t.error);
    });
  },
  ler: (loja, k) => BD._tx(loja, 'readonly', s => s.get(k)),
  gravar: (loja, v, k) => BD._tx(loja, 'readwrite', s => (k === undefined ? s.put(v) : s.put(v, k))),
  apagar: (loja, k) => BD._tx(loja, 'readwrite', s => s.delete(k)),
  todos: loja => BD._tx(loja, 'readonly', s => s.getAll()),
};

/* ------------------------------------------------------------------ estado */
const E = {
  listas: null, usuario: null, aparelho: '', data: hojeISO(), chamadas: [], ch: null, tela: 'inicio',
  busca: '', buscaEmp: '', google: null, pedido: null,
  dia: new Map(),       // chamadas do dia na nuvem (de todos): norm(empresa) -> chamada
  diaDe: '', diaEm: '', imprimir: [],
};
const idCh = (data, emp) => data + '|' + norm(emp);
const chamadaDe = (data, emp) => E.chamadas.find(c => c.id === idCh(data, emp));

async function carregar() {
  E.listas = (await BD.ler('cfg', 'listas')) || null;
  E.usuario = (await BD.ler('cfg', 'usuario')) || null;
  E.pedido = (await BD.ler('cfg', 'pedido_acesso')) || null;
  E.aparelho = (await BD.ler('cfg', 'aparelho')) || '';
  E.chamadas = (await BD.todos('chamadas')) || [];
  await limpezaLGPD();
}

/* LGPD: chamada já enviada fica 7 dias no celular; rascunho velho também sai; lista com nomes some depois de 7 dias sem baixar */
async function limpezaLGPD() {
  const corte = Date.now() - DIAS_GUARDA * 86400000;
  const velha = c => (c.exportado_em && Date.parse(c.exportado_em) < corte) || (!c.exportado_em && c.status !== 'salva' && Date.parse(c.data + 'T23:59:59') < corte);
  for (const c of E.chamadas.filter(velha)) await BD.apagar('chamadas', c.id);
  E.chamadas = E.chamadas.filter(c => !velha(c));
  if (E.listas && Date.parse(E.listas._baixado_em || E.listas.gerado_em || 0) < corte) { await BD.apagar('cfg', 'listas'); E.listas = null; }
}

/* ------------------------------------------------------------------ usuários e empresas */
const loginGoogleLigado = () => !!(typeof CONFIG_LOGIN !== 'undefined' && CONFIG_LOGIN.google_client_id);
function usuariosDoApp() { return (E.listas?.usuarios || []).filter(u => u.ativo !== false); }
const usuarioPorEmail = email => { const e = String(email || '').toLowerCase().trim(); return e ? usuariosDoApp().find(x => (x.email || '').toLowerCase() === e) : null; };
const ehAdmin = () => norm(E.usuario?.perfil) === 'ADMIN';
function usuarioValido(u, data) {
  if (!u) return false;
  const google = loginGoogleLigado();
  if (google && (u.metodo !== 'google' || (u.entrou_em || '').slice(0, 10) !== hojeISO())) return false;
  if (google && Nuvem.ligada() && !(u.sessao && u.sessao_expira > Date.now())) return false;
  const atual = google ? usuarioPorEmail(u.email) : usuariosDoApp().find(x => norm(x.nome) === norm(u.nome));
  if (!atual) return false;
  if (atual.de && data < atual.de) return false;
  if (atual.ate && data > atual.ate) return false;
  return true;
}
/* empresas que este usuário chama: "*" (ou nada definido) = todas */
function minhasEmpresas() {
  const todas = E.listas?.empresas || [];
  if (ehAdmin()) return todas;
  const meu = (E.listas?.apontadores || []).filter(a => (a.email && a.email === E.usuario?.email) || norm(a.apontador) === norm(E.usuario?.nome));
  if (!meu.length || meu.some(a => a.empresa === '*')) return todas;
  const set = new Set(meu.map(a => norm(a.empresa)));
  return todas.filter(e => set.has(norm(e.nome)));
}
const empresaDaLista = nome => (E.listas?.empresas || []).find(e => norm(e.nome) === norm(nome));

/* ------------------------------------------------------------------ navegação */
function ir(tela) { E.tela = tela; desenhar(); window.scrollTo(0, 0); }
function desenhar() {
  if (!E.listas && E.tela !== 'config') E.tela = Nuvem.ligada() ? 'login' : 'semlistas';
  else if (E.listas && (!E.usuario || !usuarioValido(E.usuario, E.data)) && E.tela !== 'config') E.tela = 'login';
  const t = E.tela;
  $('#btVoltar').hidden = ['inicio', 'login', 'semlistas'].includes(t);
  $('#btMenu').hidden = t === 'impressao';
  $('#rodape').hidden = true; $('#rodape').innerHTML = '';
  ({ semlistas: telaSemListas, login: telaLogin, inicio: telaInicio, chamada: telaChamada, impressao: telaImpressao, config: telaConfig })[t]();
}
function rodape(html) { const r = $('#rodape'); r.innerHTML = html; r.hidden = false; }

function telaSemListas() {
  $('#titulo').textContent = 'Chamada dos Terceiros'; $('#subtitulo').textContent = '';
  $('#tela').innerHTML = `<div class="card vazio"><p><b>MODO TESTE:</b> carregar a lista da obra.</p>
    <p class="muted">No PC, rode “3 - Gerar lista”. Depois toque abaixo e escolha o arquivo <b>listas.json</b>.</p>
    <button class="bt prim grande" id="btListas">Carregar lista</button></div><div class="versao">versão ${VERSAO}</div>`;
  $('#btListas').onclick = () => $('#arqListas').click();
}

/* ------------------------------------------------------------------ login (conta Google + autorização do ADMIN no PC, "7") */
const GOOGLE_GSI = 'https://accounts.google.com/gsi/client';
const GOOGLE_CERTS = 'https://www.googleapis.com/oauth2/v3/certs';
const b64url = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(String(s).length / 4) * 4, '=')), c => c.charCodeAt(0));
const jsonB64 = s => JSON.parse(new TextDecoder().decode(b64url(s)));

async function validarTokenGoogle(jwt) {
  const partes = String(jwt || '').split('.');
  if (partes.length !== 3) throw erroNosso('resposta do Google inválida');
  const [h, p, assinatura] = partes;
  const cab = jsonB64(h), d = jsonB64(p);
  if (cab.alg !== 'RS256') throw erroNosso('assinatura de tipo inesperado');
  const r = await fetch(GOOGLE_CERTS, { cache: 'no-store', credentials: 'omit' });
  if (!r.ok) throw erroNosso('não consegui conferir a entrada (sem internet?)');
  const k = ((await r.json()).keys || []).find(x => x.kid === cab.kid);
  if (!k) throw erroNosso('chave do Google não encontrada – tente de novo');
  const chaveG = await crypto.subtle.importKey('jwk', { kty: k.kty, n: k.n, e: k.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', chaveG, b64url(assinatura), new TextEncoder().encode(h + '.' + p));
  if (!ok) throw erroNosso('assinatura do Google não confere');
  const agora = Date.now() / 1000;
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(d.iss)) throw erroNosso('a entrada não veio do Google');
  if (d.aud !== CONFIG_LOGIN.google_client_id) throw erroNosso('entrada feita para outro aplicativo');
  if (!(d.exp > agora - 300)) throw erroNosso('entrada vencida – entre de novo');
  if (d.email_verified !== true && d.email_verified !== 'true') throw erroNosso('e-mail da conta Google não verificado');
  if (CONFIG_LOGIN.dominio && String(d.hd || '').toLowerCase() !== CONFIG_LOGIN.dominio.toLowerCase())
    throw erroNosso(`use a conta da empresa (@${CONFIG_LOGIN.dominio})`);
  return { email: String(d.email || '').toLowerCase().trim(), nome: d.name || '', sub: d.sub || '' };
}

function situacaoEmail(email) {
  const e = String(email || '').toLowerCase().trim();
  const u = usuarioPorEmail(e);
  if (u) {
    if (u.de && E.data < u.de) return { st: 'periodo', u };
    if (u.ate && E.data > u.ate) return { st: 'periodo', u };
    return { st: 'ok', u };
  }
  const inativo = (E.listas?.usuarios || []).find(x => (x.email || '').toLowerCase() === e && x.ativo === false);
  if (inativo) return { st: 'recusado', quando: '', motivo: 'inativo no cadastro ADMIN' };
  const r = (E.listas?.acessos_recusados || []).find(x => x.email === e);
  if (r) return { st: 'recusado', quando: r.em || '', motivo: r.decisao === 'REVOGADO' ? 'acesso revogado' : 'pedido recusado' };
  return { st: 'novo' };
}

function carregarGSI() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!E._gsi) E._gsi = new Promise((ok, erro) => {
    const sc = document.createElement('script'); sc.src = GOOGLE_GSI; sc.async = true;
    sc.onload = () => ok(); sc.onerror = () => { E._gsi = null; erro(new Error('sem internet')); };
    document.head.appendChild(sc);
  });
  return E._gsi;
}

async function entrarComo(u, extra = {}) {
  E.usuario = { nome: u.nome, email: (u.email || '').toLowerCase(), perfil: u.perfil || 'APONTADOR', entrou_em: new Date().toISOString(), ...extra };
  await BD.gravar('cfg', E.usuario, 'usuario');
  if (!E.aparelho) { E.aparelho = 'CELULAR-' + norm(u.nome).replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, ''); await BD.gravar('cfg', E.aparelho, 'aparelho'); }
  await BD.apagar('cfg', 'pedido_acesso'); E.pedido = null;
  await registrar('login', { detalhe: extra.metodo === 'google' ? 'Google' : 'modo teste' });
  E.google = null; aviso('Bem-vindo, ' + u.nome); ir('inicio');
  Nuvem.sincronizar();
}

async function respostaGoogle(resp) {
  try {
    const g = await validarTokenGoogle(resp?.credential);
    E.google = g;
    if (Nuvem.ligada()) return await entrarPelaNuvem(g, resp.credential);
    const s = situacaoEmail(g.email);
    if (s.st === 'ok') return entrarComo(s.u, { metodo: 'google', google_sub: g.sub });
    await registrar('login_negado', { email: g.email, detalhe: s.st === 'novo' ? 'e-mail sem autorização' : (s.motivo || 'fora do período') });
    desenhar();
  } catch (e) { aviso('Entrada não concluída: ' + emPortugues(e, 'não consegui conferir a conta Google. Tente de novo.'), 5000); desenhar(); }
}

/* com nuvem: quem decide é a nuvem (lê o listas.json mais novo); as listas descem junto */
async function entrarPelaNuvem(g, token) {
  aviso('Conferindo o acesso na nuvem…', 8000);
  const j = await Nuvem.chamar('entrar', { id_token: token });
  g.token = token;
  if (j.situacao !== 'ok') {
    E.google = { ...g, nuvem: { st: j.situacao, motivo: j.motivo || '', quando: j.quando || '' } };
    await registrar('login_negado', { email: g.email, detalhe: j.situacao === 'novo' ? 'e-mail sem autorização' : (j.motivo || 'fora do período') });
    aviso(j.situacao === 'novo' ? 'Este e-mail ainda não tem acesso' : 'Acesso bloqueado', 2500); desenhar(); return;
  }
  // sessão provisória só para baixar as listas; a definitiva fica gravada no entrarComo
  E.usuario = { ...j.usuario, metodo: 'google', sessao: j.sessao, sessao_expira: j.expira, entrou_em: new Date().toISOString() };
  try { await Nuvem.baixarListas(); }
  catch (e) { if (!E.listas) { E.usuario = null; throw e; } aviso('Entrou, mas as listas não baixaram: ' + emPortugues(e, 'tente de novo'), 4000); }
  return entrarComo(j.usuario, { metodo: 'google', google_sub: g.sub, sessao: j.sessao, sessao_expira: j.expira });
}

async function enviarPedidoAcesso() {
  const g = E.google; if (!g) return;
  const nome = $('#inPedNome').value.trim(), obs = $('#inPedObs').value.trim();
  if (nome.split(/\s+/).length < 2) { aviso('Escreva o nome completo'); return; }
  const agora = new Date().toISOString();
  if (Nuvem.ligada()) {
    try {
      const j = await Nuvem.chamar('pedido', { id_token: g.token, nome, observacao: obs.slice(0, 300) });
      if (j.situacao === 'ok') { aviso('Você já está autorizado: entre de novo.'); E.google = null; desenhar(); return; }
      E.pedido = { email: g.email, nome, pedido_em: agora, arquivo: j.arquivo || '(já enviado há menos de 1 hora)', nuvem: true };
      await BD.gravar('cfg', E.pedido, 'pedido_acesso');
      aviso('Pedido enviado ao administrador pela nuvem.', 4000); desenhar();
    } catch (e) {
      aviso('Pedido não enviado: ' + emPortugues(e, 'tente de novo'), 5000);
      if (e.codigo === 'token') { E.google = null; desenhar(); }
    }
    return;
  }
  const pedido = { formato: 'CHAMADA-TERC-PEDIDO-ACESSO', versao_app: VERSAO, pedido_em: agora, email: g.email, nome_google: g.nome,
    nome_informado: nome, observacao: obs.slice(0, 300), aparelho: E.aparelho || '', google_sub: g.sub };
  const quando = agora.replace(/[-:T]/g, '').slice(0, 12);
  const arq = new File([JSON.stringify(pedido, null, 1)], `PEDIDO_ACESSO_${g.email.replace(/[^a-z0-9]+/g, '-')}_${quando}.json`, { type: 'application/json' });
  let ok = false;
  try { if (navigator.canShare && navigator.canShare({ files: [arq] })) { await navigator.share({ files: [arq], title: arq.name }); ok = true; } }
  catch (e) { if (e.name === 'AbortError') { aviso('Pedido não enviado'); return; } }
  if (!ok) { const a = document.createElement('a'); a.href = URL.createObjectURL(arq); a.download = arq.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
  E.pedido = { email: g.email, nome, pedido_em: agora, arquivo: arq.name };
  await BD.gravar('cfg', E.pedido, 'pedido_acesso');
  const antes = E.usuario; E.usuario = { nome, email: g.email, perfil: '' };
  await registrar('pedido_acesso', { detalhe: arq.name }); E.usuario = antes;
  aviso('Pedido gerado. Salve na pasta PEDIDOS e avise o administrador.', 5000); desenhar();
}

function telaLogin() {
  $('#titulo').textContent = 'Entrar'; $('#subtitulo').textContent = 'Chamada dos Terceiros';
  if (!loginGoogleLigado()) return telaLoginTeste();
  const g = E.google, s = g ? (g.nuvem || situacaoEmail(g.email)) : null;
  const ped = E.pedido, nuv = Nuvem.ligada();
  let corpo;
  if (g && s.st === 'novo') {
    const jaPediu = ped && ped.email === g.email;
    corpo = `<div class="alerta ATENCAO"><b>${esc(g.email)}</b> ainda não tem acesso ao app.</div>
      ${jaPediu ? `<div class="alerta OK">Pedido ${nuv ? 'enviado' : 'gerado'} em ${esc(agoraBR(ped.pedido_em))}${nuv ? '' : ` (${esc(ped.arquivo)})`}.
        Aguarde o administrador autorizar e depois ${nuv ? 'toque em <b>Já fui autorizado: entrar</b>' : 'toque em <b>Atualizar listas</b> e entre de novo'}.</div>` : ''}
      <label class="campo" for="inPedNome">Seu nome completo</label>
      <input type="text" id="inPedNome" value="${esc(jaPediu ? ped.nome : g.nome)}" autocomplete="name">
      <label class="campo" for="inPedObs">Função / observação (opcional)</label>
      <input type="text" id="inPedObs" maxlength="300" placeholder="ex.: apontador – chamada dos terceiros">
      <button class="bt prim grande" id="btPedir" style="margin-top:10px">${jaPediu ? 'Gerar o pedido de novo' : 'Pedir acesso ao administrador'}</button>
      <p class="mini">${nuv ? 'O pedido (nome, e-mail, aparelho) vai direto para o administrador pela nuvem.'
        : 'O pedido é um arquivo pequeno (nome, e-mail, aparelho). Salve na pasta PEDIDOS da nuvem da chamada.'}
        Quem autoriza: ${esc(CONFIG_LOGIN.contato_admin || 'o administrador')}.</p>
      ${nuv ? '<button class="bt" id="btOutra2" style="margin-top:8px">Já fui autorizado: entrar</button>'
        : '<button class="bt" id="btAtuListas" style="margin-top:8px">Já fui autorizado: Atualizar listas</button>'}
      <button class="bt" id="btOutra" style="margin-top:8px">Entrar com outra conta</button>`;
  } else if (g && (s.st === 'recusado' || s.st === 'periodo')) {
    corpo = `<div class="alerta BLOQUEIA"><b>${esc(g.email)}</b>: ${s.st === 'periodo' ? 'acesso fora do período liberado no cadastro ADMIN'
      : esc(s.motivo) + (s.quando ? ' em ' + esc(br(s.quando)) : '')}. Fale com ${esc(CONFIG_LOGIN.contato_admin || 'o administrador')}.</div>
      ${nuv ? '' : '<button class="bt" id="btAtuListas" style="margin-top:8px">Atualizar listas</button>'}
      <button class="bt" id="btOutra" style="margin-top:8px">Entrar com outra conta</button>`;
  } else {
    corpo = `<p>Entre com a <b>sua conta Google (Gmail)</b>.</p>
      ${E.usuario?.metodo === 'google' && !usuarioValido(E.usuario, E.data) ? `<p class="mini">A entrada vale só no dia: entre de novo hoje.</p>` : ''}
      <div id="gBotao" class="g-botao"><span class="muted">Carregando o botão do Google…</span></div>
      <p class="mini">Precisa de internet só nesta hora. Depois o app funciona o dia todo sem internet${nuv ? ' (as chamadas sobem para a nuvem quando houver sinal)' : ''}.
        Primeiro acesso: o app mostra “Pedir acesso” e o administrador autoriza.</p>
      ${ped ? `<div class="alerta OK">Pedido de acesso de ${esc(ped.email)} enviado em ${esc(agoraBR(ped.pedido_em))}: aguardando o administrador.</div>
      ${nuv ? '' : '<button class="bt" id="btAtuListas" style="margin-top:8px">Atualizar listas</button>'}` : ''}`;
  }
  $('#tela').innerHTML = `<div class="card">${corpo}</div><div class="versao">versão ${VERSAO}</div>`;
  const on = (id, fn) => { const el = $('#' + id); if (el) el.onclick = fn; };
  on('btPedir', enviarPedidoAcesso);
  on('btAtuListas', () => $('#arqListas').click());
  on('btOutra', () => { E.google = null; try { google.accounts.id.disableAutoSelect(); } catch (e) { /* sem GSI */ } desenhar(); });
  on('btOutra2', () => { E.google = null; desenhar(); });
  if (!$('#gBotao')) return;
  carregarGSI().then(() => {
    const el = $('#gBotao'); if (!el) return;
    google.accounts.id.initialize({ client_id: CONFIG_LOGIN.google_client_id, callback: respostaGoogle,
      auto_select: false, cancel_on_tap_outside: true, ux_mode: 'popup', use_fedcm_for_prompt: true,
      ...(CONFIG_LOGIN.dominio ? { hd: CONFIG_LOGIN.dominio } : {}) });
    el.innerHTML = '';
    google.accounts.id.renderButton(el, { theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill', locale: 'pt-BR', width: 280 });
  }).catch(() => { const el = $('#gBotao'); if (el) el.innerHTML = `<div class="alerta ATENCAO">Sem internet: para entrar com o Google é preciso internet só agora.
    Ligue os dados móveis ou o Wi-Fi e <a href="#" id="lnTentar">tente de novo</a>.</div>`;
    const l = $('#lnTentar'); if (l) l.onclick = ev => { ev.preventDefault(); desenhar(); }; });
}

function telaLoginTeste() {
  const us = usuariosDoApp();
  $('#tela').innerHTML = `
    <div class="card"><div class="alerta ATENCAO"><b>MODO TESTE – entrada simulada.</b> Para usar na obra, o config.js precisa do ID do cliente Google
      e do endereço da nuvem da chamada (GUIA).</div>
      ${E.usuario && !usuarioValido(E.usuario, E.data) ? `<div class="alerta BLOQUEIA">${esc(E.usuario.nome)} está inativo ou fora do período no cadastro ADMIN.</div>` : ''}
      <ul class="lista-enc">${us.map((u, i) => `<li data-i="${i}"><div class="nome">${esc(u.nome)}
        <div class="info">${esc(u.perfil === 'ADMIN' ? 'ADMIN – vê e imprime todas' : 'Apontador')}${u.email ? ' · ' + esc(u.email) : ''}</div></div>
        <span class="selo ${u.perfil === 'ADMIN' ? 'erro' : 'rasc'}">${esc(u.perfil)}</span></li>`).join('') || '<li class="muted">Nenhum usuário ativo no cadastro ADMIN.</li>'}</ul>
    </div><div class="versao">versão ${VERSAO}</div>`;
  $('#tela').querySelectorAll('li[data-i]').forEach(li => li.onclick = () => entrarComo(us[+li.dataset.i], { metodo: 'teste' }));
}


/* ------------------------------------------------------------------ NUVEM da chamada (Apps Script próprio, pasta CHAMADA_NUVEM) */
const Nuvem = {
  ligada: () => !!(typeof CONFIG_LOGIN !== 'undefined' && CONFIG_LOGIN.nuvem_url),
  sessao: () => (E.usuario && E.usuario.sessao && E.usuario.sessao_expira > Date.now()) ? E.usuario.sessao : '',
  erro: '', enviando: false,
  async chamar(acao, dados = {}, espera = 60000) {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), espera);
    let r;
    try {
      r = await fetch(CONFIG_LOGIN.nuvem_url, { method: 'POST', redirect: 'follow', credentials: 'omit', cache: 'no-store', signal: ctl.signal,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ acao, aparelho: E.aparelho || '', versao_app: VERSAO, ...dados }) });
    } catch (e) { throw erroNosso(navigator.onLine === false ? 'sem internet' : 'a nuvem não respondeu (internet fraca?)'); }
    finally { clearTimeout(t); }
    let j;
    try { j = await r.json(); } catch (e) { throw erroNosso('resposta estranha da nuvem – confira o endereço no config.js'); }
    if (!j.ok) {
      if (j.codigo === 'sessao' && E.usuario) { E.usuario.sessao = ''; await BD.gravar('cfg', E.usuario, 'usuario'); }
      throw Object.assign(erroNosso(j.erro || 'a nuvem recusou'), { codigo: j.codigo || '' });
    }
    return j;
  },
  async baixarListas() {
    const j = await Nuvem.chamar('listas', { sessao: Nuvem.sessao(), desde: E.listas?.gerado_em || '' });
    if (j.igual || !j.listas) { if (E.listas) { E.listas._baixado_em = new Date().toISOString(); await BD.gravar('cfg', E.listas, 'listas'); } return false; }
    if (j.listas.formato !== FORMATO_LISTAS) throw erroNosso('lista da nuvem em formato errado');
    j.listas._baixado_em = new Date().toISOString();
    await BD.gravar('cfg', j.listas, 'listas'); E.listas = j.listas;
    return true;
  },
  /* sobe as chamadas salvas e ainda não enviadas (1 arquivo por empresa/dia) */
  async enviarPendentes(mostrar = false) {
    if (!Nuvem.ligada() || !Nuvem.sessao() || Nuvem.enviando) return;
    if (navigator.onLine === false) { if (mostrar) aviso('Sem internet: a chamada fica guardada e sobe quando a internet voltar.', 4000); return; }
    Nuvem.enviando = true; estadoNuvem();
    let n = 0;
    try {
      for (const c of E.chamadas.filter(x => x.status === 'salva' && !x.exportado_em)) {
        const pk = pacote(c);
        await Nuvem.chamar('enviar', { sessao: Nuvem.sessao(), nome: pk.nome, conteudo: JSON.stringify(pk.conteudo) });
        const atual = E.chamadas.find(x => x.id === c.id);
        if (atual && atual.status === 'salva' && atual.salvo_em === c.salvo_em) {
          atual.exportado_em = new Date().toISOString(); await BD.gravar('chamadas', atual); n++;
          if (E.ch && E.ch.id === c.id && E.ch.salvo_em === c.salvo_em) E.ch.exportado_em = atual.exportado_em;
        }
      }
      Nuvem.erro = '';
      if (mostrar || n) aviso(n ? `☁ Enviado para a nuvem: ${n} chamada(s)` : '☁ Nada pendente: tudo já está na nuvem.', 3000);
    } catch (e) {
      Nuvem.erro = emPortugues(e, 'não consegui enviar');
      if (mostrar) aviso('Não enviou: ' + Nuvem.erro + '. Fica guardado e tenta de novo sozinho.', 5000);
    } finally { Nuvem.enviando = false; estadoNuvem(); }
  },
  /* chamadas do dia que já estão na nuvem (de todos os apontadores) */
  async buscarDia(data = E.data, mostrar = false) {
    if (!Nuvem.ligada() || !Nuvem.sessao()) return;
    try {
      const j = await Nuvem.chamar('dia', { sessao: Nuvem.sessao(), data });
      const m = new Map();
      for (const c of j.chamadas || []) if (c && c.formato === FORMATO && c.data === data) m.set(norm(c.empresa), c);
      E.dia = m; E.diaDe = data; E.diaEm = new Date().toISOString(); Nuvem.erro = '';
      if (mostrar) aviso(`☁ ${m.size} chamada(s) de ${br(data)} na nuvem`, 2500);
    } catch (e) { Nuvem.erro = emPortugues(e, 'não consegui consultar a nuvem'); if (mostrar) aviso(Nuvem.erro, 4000); }
    if (['inicio', 'chamada'].includes(E.tela)) desenhar();
  },
  async sincronizar() {
    if (!Nuvem.ligada() || !Nuvem.sessao()) return;
    try { if (await Nuvem.baixarListas()) aviso('Lista de terceiros atualizada', 2500); } catch (e) { Nuvem.erro = emPortugues(e, 'não consegui baixar a lista'); }
    await Nuvem.enviarPendentes();
    await Nuvem.buscarDia();
  },
};
function estadoNuvem() {
  const el = $('#estNuvem'); if (!el) return;
  const pend = E.chamadas.filter(c => c.status === 'salva' && !c.exportado_em).length;
  el.innerHTML = !Nuvem.ligada() ? '<span class="muted">Sem nuvem (MODO TESTE)</span>'
    : Nuvem.enviando ? '☁ Enviando…'
    : Nuvem.erro ? `<span style="color:var(--verm)">☁ ${esc(Nuvem.erro)}</span>${pend ? ` · ⏳ ${pend} na fila` : ''}`
    : pend ? `⏳ ${pend} chamada(s) esperando internet` : `☁ Tudo enviado${E.diaEm && E.diaDe === E.data ? ' · nuvem consultada às ' + horaBR(E.diaEm) : ''}`;
}
function pacote(c) {
  return { nome: `CHAMADA_${c.data}_${slug(c.empresa)}_${carimbo()}.json`,
    conteudo: { formato: FORMATO, versao_app: VERSAO, data: c.data, empresa: c.empresa, versao: c.versao, salvo_em: c.salvo_em,
      codigo: c.codigo, apontador: c.apontador, aparelho: E.aparelho || '', pessoas: conteudoChamada(c).pessoas } };
}

/* ------------------------------------------------------------------ início: empresas do dia */
const contar = c => { const r = { P: 0, F: 0, N: 0 }; (c?.pessoas || []).forEach(x => { r[x.presenca === 'P' ? 'P' : x.presenca === 'F' ? 'F' : 'N']++; }); return r; };
function seloEmpresa(e) {
  const c = chamadaDe(E.data, e.nome), nv = E.dia.get(norm(e.nome));
  const minha = c && c.status === 'salva';
  if (minha) { const k = contar(c); return `<span class="selo ok">✅ ${k.P} vieram · ${k.F} faltas ${c.exportado_em ? '☁' : '⏳'}</span>`; }
  if (nv && !(c && c.status !== 'salva')) { const k = contar(nv); return `<span class="selo ok">☁ ${k.P}/${nv.pessoas.length} · ${esc((nv.apontador?.nome || '').split(' ')[0])} ${horaBR(nv.salvo_em)}</span>`; }
  if (c) { const k = contar(c); return `<span class="selo rasc">✏ ${k.P + k.F} de ${c.pessoas.length}</span>`; }
  return '<span class="selo pend">a fazer</span>';
}
function telaInicio() {
  $('#titulo').textContent = 'Chamada dos Terceiros';
  $('#subtitulo').textContent = `${E.usuario.nome}${ehAdmin() ? ' · ADMIN' : ''}`;
  const emps = minhasEmpresas(), f = norm(E.buscaEmp);
  const vis = emps.filter(e => !f || norm(e.nome).includes(f));
  const feitas = emps.filter(e => (chamadaDe(E.data, e.nome)?.status === 'salva') || E.dia.has(norm(e.nome))).length;
  const min = isoLocal(Date.now() - DIAS_ATRAS * 86400000);
  $('#tela').innerHTML = `
    <div class="card">
      <label class="campo" for="inData">Dia da chamada</label>
      <input type="date" id="inData" value="${E.data}" min="${min}" max="${hojeISO()}">
      <div class="mini" style="margin-top:4px">${esc(dataLonga(E.data))} · <b>${feitas}</b> de ${emps.length} empresa(s) com chamada</div>
      <div class="mini" id="estNuvem" style="margin-top:4px"></div>
    </div>
    <div class="card">
      <input type="search" id="inBuscaEmp" placeholder="Procurar empresa" value="${esc(E.buscaEmp)}">
      <ul class="lista-enc" style="margin-top:6px">${vis.map(e => `<li data-e="${esc(e.nome)}"><div class="nome">${esc(e.nome)}
        <div class="info">${e.pessoas.length} pessoa(s) na lista</div></div>${seloEmpresa(e)}</li>`).join('') || '<li class="muted">Nenhuma empresa.</li>'}</ul>
    </div>
    <div class="versao">versão ${VERSAO}</div>`;
  estadoNuvem();
  $('#inData').onchange = ev => { const v = ev.target.value; if (!v || v > hojeISO() || v < min) { ev.target.value = E.data; return; }
    E.data = v; E.dia = new Map(); E.diaDe = ''; desenhar(); Nuvem.buscarDia(); };
  $('#inBuscaEmp').oninput = ev => { E.buscaEmp = ev.target.value; const p = ev.target.selectionStart; desenhar(); const i = $('#inBuscaEmp'); i.focus(); i.setSelectionRange(p, p); };
  $('#tela').querySelectorAll('li[data-e]').forEach(li => li.onclick = () => abrirChamada(li.dataset.e));
  const daNuvem = [...E.dia.values()].length, minhas = E.chamadas.filter(c => c.data === E.data && c.status === 'salva').length;
  rodape(`${Nuvem.ligada() ? '<button class="bt estreito" id="btSync" aria-label="Atualizar">⟳</button>' : ''}
    <button class="bt prim" id="btImpDia" ${daNuvem + minhas ? '' : 'disabled'}>🖨 Imprimir o dia</button>`);
  const s = $('#btSync'); if (s) s.onclick = async () => { await Nuvem.enviarPendentes(true); await Nuvem.buscarDia(E.data, true); };
  $('#btImpDia').onclick = () => imprimirDia();
}

/* ------------------------------------------------------------------ uma chamada (empresa + dia) */
function novaChamada(emp, data) {
  const e = empresaDaLista(emp);
  return { id: idCh(data, emp), data, empresa: e ? e.nome : emp, versao: 0, status: 'rascunho', salvo_em: '', exportado_em: '', codigo: '',
    apontador: { nome: E.usuario.nome, email: E.usuario.email || '' },
    pessoas: ordena([...(e?.pessoas || [])].map(p => p.nome)).map(n => { const p = e.pessoas.find(x => x.nome === n); return { nome: p.nome, funcao: p.funcao || '', presenca: '', obs: '' }; }) };
}
async function abrirChamada(emp) {
  E.ch = clone(chamadaDe(E.data, emp) || novaChamada(emp, E.data));
  E.busca = ''; ir('chamada');
}
let tGravar;
function mudou() {
  if (E.ch.status === 'salva') E.ch.status = 'rascunho';
  clearTimeout(tGravar); tGravar = setTimeout(guardarRascunho, 300);
}
async function guardarRascunho() {
  const c = E.ch; if (!c) return;
  await BD.gravar('chamadas', c);
  const i = E.chamadas.findIndex(x => x.id === c.id);
  if (i >= 0) E.chamadas[i] = clone(c); else E.chamadas.push(clone(c));
}
/* pessoas da lista do RH que ainda não estão na chamada (lista nova depois de começar) */
function completarComLista(c) {
  const e = empresaDaLista(c.empresa); if (!e) return 0;
  const tem = new Set(c.pessoas.map(x => norm(x.nome))); let n = 0;
  e.pessoas.forEach(p => { if (!tem.has(norm(p.nome))) { c.pessoas.push({ nome: p.nome, funcao: p.funcao || '', presenca: '', obs: '' }); n++; } });
  return n;
}
function porFuncao(c) {
  const m = new Map();
  c.pessoas.forEach(x => { const k = (x.funcao || '').trim() || '(sem função)'; const r = m.get(k) || { P: 0, F: 0, N: 0 }; r[x.presenca === 'P' ? 'P' : x.presenca === 'F' ? 'F' : 'N']++; m.set(k, r); });
  return [...m.entries()].sort((a, b) => norm(a[0]).localeCompare(norm(b[0])));
}
function telaChamada() {
  const c = E.ch;
  if (c.status !== 'salva' && completarComLista(c)) mudou();
  $('#titulo').textContent = c.empresa; $('#subtitulo').textContent = dataLonga(c.data) + (c.versao ? ` · v${c.versao}` : '');
  const k = contar(c), nv = E.dia.get(norm(c.empresa)), f = norm(E.busca);
  const outra = nv && !(c.salvo_em && nv.salvo_em <= c.salvo_em && nv.codigo === c.codigo) && norm(nv.apontador?.email || nv.apontador?.nome) !== norm(E.usuario.email || E.usuario.nome);
  const lista = c.pessoas.map((x, i) => ({ x, i })).filter(({ x }) => !f || norm(x.nome).includes(f) || norm(x.funcao).includes(f));
  $('#tela').innerHTML = `
    ${outra ? `<div class="alerta ATENCAO">☁ Esta empresa já tem chamada de ${esc(br(c.data))} feita por <b>${esc(nv.apontador?.nome || '')}</b>
      às ${esc(horaBR(nv.salvo_em))} (${contar(nv).P} vieram). Se você salvar, <b>vale a sua</b> (a mais nova).
      ${c.versao ? '' : '<br><button class="bt peq" id="btUsarNuvem" style="margin-top:6px">Começar da chamada dele</button>'}</div>` : ''}
    ${c.status === 'salva' ? `<div class="alerta OK">✅ Salva às ${esc(horaBR(c.salvo_em))} (v${c.versao}, código ${esc(c.codigo)}) ${c.exportado_em ? '· ☁ na nuvem' : '· ⏳ esperando internet'}.
      Mexeu? Salve de novo (vira v${c.versao + 1}).</div>` : ''}
    <div class="placar"><div class="vp"><b>${k.P}</b>vieram</div><div class="vf"><b>${k.F}</b>faltas</div><div class="vn"><b>${k.N}</b>sem marcar</div></div>
    <div class="card">
      <div class="linha"><input type="search" id="inBusca" placeholder="Procurar nome ou função" value="${esc(E.busca)}"></div>
      <div class="bts-lado" style="margin-top:8px">
        <button class="bt peq" id="btTodosP" ${k.N ? '' : 'disabled'}>✔ Sem marcar = presente</button>
        <button class="bt peq" id="btNova">+ Pessoa fora da lista</button>
      </div>
      <ul class="pessoas" style="margin-top:6px">${lista.map(({ x, i }) => `<li class="${x.presenca}" data-i="${i}">
        <div class="nome" data-obs="${i}">${esc(x.nome)}<small>${esc(x.funcao || '—')}${x.fora_da_lista ? ' · <b>fora da lista do RH</b>' : ''}</small>
          ${x.obs ? `<small class="obs">obs.: ${esc(x.obs)}</small>` : ''}</div>
        <div class="pf"><button class="p ${x.presenca === 'P' ? 'on' : ''}" data-p="${i}" aria-label="Presente">P</button>
          <button class="f ${x.presenca === 'F' ? 'on' : ''}" data-f="${i}" aria-label="Falta">F</button></div></li>`).join('') || '<li class="muted">Ninguém com esse nome.</li>'}</ul>
      <p class="mini">Toque no nome para escrever uma observação (ex.: atestado, chegou 9h, saiu cedo).</p>
    </div>
    <div class="card"><h3>Contador por função (quem veio)</h3>
      <table class="cont-funcao"><tr><th>Função</th><th class="n">Vieram</th><th class="n">Faltas</th></tr>
      ${porFuncao(c).map(([fn, r]) => `<tr><td>${esc(fn)}</td><td class="n"><b>${r.P}</b></td><td class="n">${r.F}</td></tr>`).join('')}
      <tr><td><b>TOTAL</b></td><td class="n"><b>${k.P}</b></td><td class="n"><b>${k.F}</b></td></tr></table>
    </div>`;
  const marcar = (i, v) => { const x = c.pessoas[i]; x.presenca = x.presenca === v ? '' : v; mudou(); redesenharMantendo(); };
  $('#tela').querySelectorAll('[data-p]').forEach(b => b.onclick = () => marcar(+b.dataset.p, 'P'));
  $('#tela').querySelectorAll('[data-f]').forEach(b => b.onclick = () => marcar(+b.dataset.f, 'F'));
  $('#tela').querySelectorAll('[data-obs]').forEach(d => d.onclick = () => {
    const x = c.pessoas[+d.dataset.obs];
    const o = prompt(`Observação de ${x.nome} (em branco = sem observação):`, x.obs || '');
    if (o === null) return; x.obs = o.replace(/\s+/g, ' ').trim().slice(0, 200); mudou(); redesenharMantendo();
  });
  $('#inBusca').oninput = ev => { E.busca = ev.target.value; const p = ev.target.selectionStart; desenhar(); const i = $('#inBusca'); i.focus(); i.setSelectionRange(p, p); };
  $('#btTodosP').onclick = () => {
    if (!confirm(`Marcar as ${k.N} pessoa(s) SEM MARCAR como PRESENTE?`)) return;
    c.pessoas.forEach(x => { if (!x.presenca) x.presenca = 'P'; }); mudou(); redesenharMantendo();
  };
  $('#btNova').onclick = () => {
    const nome = (prompt('Nome completo da pessoa que veio e NÃO está na lista do RH:') || '').replace(/\s+/g, ' ').trim().toUpperCase();
    if (!nome) return;
    if (nome.split(' ').length < 2) { aviso('Escreva o nome completo'); return; }
    if (c.pessoas.some(x => norm(x.nome) === norm(nome))) { aviso('Essa pessoa já está na lista'); return; }
    const funcao = (prompt('Função (cargo) de ' + nome + ':') || '').replace(/\s+/g, ' ').trim().toUpperCase();
    c.pessoas.push({ nome, funcao, presenca: 'P', obs: '', fora_da_lista: true }); mudou(); redesenharMantendo();
    aviso('Incluída como PRESENTE. Avise o RH para pôr na base.', 3500);
  };
  const u = $('#btUsarNuvem'); if (u) u.onclick = () => {
    const m = new Map(nv.pessoas.map(x => [norm(x.nome), x]));
    c.pessoas.forEach(x => { const y = m.get(norm(x.nome)); if (y) { x.presenca = y.presenca; x.obs = y.obs || ''; } });
    nv.pessoas.filter(y => y.fora_da_lista && !c.pessoas.some(x => norm(x.nome) === norm(y.nome))).forEach(y => c.pessoas.push(clone(y)));
    mudou(); redesenharMantendo(); aviso('Marcações copiadas. Confira e salve.', 3000);
  };
  rodape(`<button class="bt estreito" id="btImp" aria-label="Imprimir" ${c.status === 'salva' ? '' : 'disabled'}>🖨</button>
    <button class="bt prim" id="btSalvar">${k.N ? `Faltam ${k.N} sem marcar` : (c.status === 'salva' ? 'Salva ✅' : 'Salvar e enviar')}</button>`);
  $('#btSalvar').onclick = salvarChamada;
  $('#btImp').onclick = () => { E.imprimir = [clone(c)]; ir('impressao'); };
}
function redesenharMantendo() { const y = window.scrollY; desenhar(); window.scrollTo(0, y); }

async function salvarChamada() {
  const c = E.ch, k = contar(c);
  if (k.N) { aviso(`Marque todo mundo: faltam ${k.N} (P = presente, F = falta).`, 3500); return; }
  if (c.status === 'salva') { aviso('Já está salva. Mexa em alguém para salvar de novo.'); return; }
  if (!c.pessoas.length) { aviso('Lista vazia'); return; }
  c.versao = (c.versao || 0) + 1; c.salvo_em = new Date().toISOString(); c.status = 'salva'; c.exportado_em = '';
  c.apontador = { nome: E.usuario.nome, email: E.usuario.email || '' };
  c.codigo = (await sha256(canonico(conteudoChamada(c)))).slice(0, 10);
  clearTimeout(tGravar); await guardarRascunho();
  aviso(`✅ Chamada salva: ${k.P} vieram, ${k.F} faltas.`, 3000);
  redesenharMantendo();
  await Nuvem.enviarPendentes();
  if (E.tela === 'chamada') redesenharMantendo();
}

/* ------------------------------------------------------------------ impressão (lista com presença/falta + contador por função) */
function imprimirDia() {
  const m = new Map(E.dia);   // nuvem (todas) + as minhas salvas (mais novas valem)
  E.chamadas.filter(c => c.data === E.data && c.status === 'salva').forEach(c => {
    const nv = m.get(norm(c.empresa)); if (!nv || String(c.salvo_em) >= String(nv.salvo_em)) m.set(norm(c.empresa), c);
  });
  const vis = new Set(minhasEmpresas().map(e => norm(e.nome)));
  E.imprimir = [...m.values()].filter(c => ehAdmin() || vis.has(norm(c.empresa))).map(clone).sort((a, b) => norm(a.empresa).localeCompare(norm(b.empresa)));
  if (!E.imprimir.length) { aviso('Nenhuma chamada salva neste dia'); return; }
  ir('impressao');
}
function folhaChamada(c) {
  const k = contar(c);
  return `<section class="folha-ch">
    <h2>LISTA DE CHAMADA – TERCEIROS · OBRA 1312</h2>
    <div class="sub"><b>Empresa:</b> ${esc(c.empresa)} &nbsp; <b>Dia:</b> ${esc(dataLonga(c.data))} &nbsp; <b>Apontador:</b> ${esc(c.apontador?.nome || '')}<br>
      Salva em ${esc(agoraBR(c.salvo_em))} · versão ${esc(c.versao)} · código ${esc(c.codigo)} · <b>${k.P} vieram · ${k.F} faltas · ${c.pessoas.length} na lista</b></div>
    <table><thead><tr><th class="c" style="width:7%">Nº</th><th style="width:33%">NOME</th><th style="width:24%">FUNÇÃO</th><th class="c" style="width:16%">PRESENÇA</th><th style="width:20%">OBSERVAÇÃO</th></tr></thead>
    <tbody>${c.pessoas.map((x, i) => `<tr class="${x.presenca === 'F' ? 'falta' : ''}"><td class="c">${i + 1}</td><td>${esc(x.nome)}</td><td>${esc(x.funcao || '')}</td>
      <td class="c"><b>${x.presenca === 'P' ? 'PRESENTE' : x.presenca === 'F' ? 'FALTA' : ''}</b></td>
      <td>${esc([x.fora_da_lista ? 'FORA DA LISTA DO RH' : '', x.obs || ''].filter(Boolean).join(' – '))}</td></tr>`).join('')}</tbody></table>
    <table><thead><tr><th>CONTADOR POR FUNÇÃO</th><th class="n">VIERAM</th><th class="n">FALTAS</th><th class="n">TOTAL</th></tr></thead>
    <tbody>${porFuncao(c).map(([fn, r]) => `<tr><td>${esc(fn)}</td><td class="n"><b>${r.P}</b></td><td class="n">${r.F}</td><td class="n">${r.P + r.F}</td></tr>`).join('')}
      <tr><td><b>TOTAL</b></td><td class="n"><b>${k.P}</b></td><td class="n"><b>${k.F}</b></td><td class="n"><b>${k.P + k.F}</b></td></tr></tbody></table>
    <div class="ass"><div><b>APONTADOR</b><br>${esc(c.apontador?.nome || '')}</div><div><b>RESPONSÁVEL DA EMPRESA</b><br>${esc(c.empresa)}</div></div>
    <div class="rod">Chamada dos Terceiros – app versão ${VERSAO} · impresso em ${esc(agoraBR())} por ${esc(E.usuario?.nome || '')}</div>
  </section>`;
}
function folhaResumo(lista) {
  const t = { P: 0, F: 0 };
  const linhas = lista.map(c => { const k = contar(c); t.P += k.P; t.F += k.F;
    return `<tr><td>${esc(c.empresa)}</td><td class="n"><b>${k.P}</b></td><td class="n">${k.F}</td><td class="n">${k.P + k.F}</td><td>${esc(c.apontador?.nome || '')} ${esc(horaBR(c.salvo_em))}</td></tr>`; }).join('');
  return `<section class="folha-ch"><h2>RESUMO DA CHAMADA DOS TERCEIROS · OBRA 1312</h2>
    <div class="sub"><b>Dia:</b> ${esc(dataLonga(lista[0].data))} · ${lista.length} empresa(s) com chamada</div>
    <table><thead><tr><th>EMPRESA</th><th class="n">VIERAM</th><th class="n">FALTAS</th><th class="n">TOTAL</th><th>APONTADOR</th></tr></thead>
    <tbody>${linhas}<tr><td><b>TOTAL</b></td><td class="n"><b>${t.P}</b></td><td class="n"><b>${t.F}</b></td><td class="n"><b>${t.P + t.F}</b></td><td></td></tr></tbody></table>
    <div class="rod">Empresas sem chamada salva no dia não aparecem aqui. Impresso em ${esc(agoraBR())} por ${esc(E.usuario?.nome || '')}</div></section>`;
}
function telaImpressao() {
  const L = E.imprimir || [];
  $('#titulo').textContent = 'Imprimir'; $('#subtitulo').textContent = L.length > 1 ? `${L.length} empresas · ${br(L[0].data)}` : (L[0] ? L[0].empresa : '');
  $('#tela').innerHTML = `<div class="card sem-print"><p class="muted">Confira e toque em <b>Imprimir</b> (ou “Salvar como PDF”).</p>
      ${L.length > 1 ? '<label class="ck-linha"><input type="checkbox" id="ckResumo" checked> Incluir a folha de resumo do dia (1ª página)</label>' : ''}</div>
    <div id="folhas">${L.length > 1 ? folhaResumo(L) : ''}${L.map(folhaChamada).join('')}</div>`;
  const ck = $('#ckResumo'); if (ck) ck.onchange = () => { $('#folhas').innerHTML = (ck.checked ? folhaResumo(L) : '') + L.map(folhaChamada).join(''); };
  rodape('<button class="bt" id="btFechar">Voltar</button><button class="bt prim" id="btPrint">🖨 Imprimir</button>');
  $('#btFechar').onclick = () => voltar();
  $('#btPrint').onclick = () => window.print();
}

/* ------------------------------------------------------------------ configurações */
function telaConfig() {
  $('#titulo').textContent = 'Configurações'; $('#subtitulo').textContent = '';
  const L = E.listas;
  $('#tela').innerHTML = `<div class="card">
      <p><b>Usuário:</b> ${esc(E.usuario?.nome || '—')} ${E.usuario?.email ? '(' + esc(E.usuario.email) + ')' : ''} ${ehAdmin() ? '· ADMIN' : ''}</p>
      <p><b>Lista dos terceiros:</b> ${L ? `gerada em ${esc(agoraBR(L.gerado_em))} · ${L.empresas.length} empresas · ${L.empresas.reduce((s, e) => s + e.pessoas.length, 0)} pessoas` : '—'}</p>
      <p><b>Nuvem:</b> ${Nuvem.ligada() ? 'ligada' : 'desligada (MODO TESTE)'} · <b>Aparelho:</b> ${esc(E.aparelho || '—')}</p>
      <p class="mini">O celular guarda as chamadas só ${DIAS_GUARDA} dias. Tudo fica na nuvem da obra (pasta privada) e na planilha do Planejamento.</p>
      ${Nuvem.ligada() ? '' : '<button class="bt" id="btListas2">Carregar lista (listas.json)</button>'}
      ${E.usuario ? '<button class="bt" id="btSair" style="margin-top:8px">Sair (trocar de usuário)</button>' : ''}
    </div><div class="versao">versão ${VERSAO}</div>`;
  const b = $('#btListas2'); if (b) b.onclick = () => $('#arqListas').click();
  const s = $('#btSair'); if (s) s.onclick = async () => {
    if (!confirm('Sair? As chamadas salvas continuam guardadas e sobem quando você entrar de novo.')) return;
    E.usuario = null; await BD.apagar('cfg', 'usuario'); try { google.accounts.id.disableAutoSelect(); } catch (e) { /* sem GSI */ } ir('login');
  };
}

function voltar() {
  if (E.tela === 'impressao' && E.imprimir.length === 1 && E.ch && E.ch.id === E.imprimir[0].id) return ir('chamada');
  if (E.tela === 'chamada') { clearTimeout(tGravar); if (E.ch && (E.ch.versao || contar(E.ch).P + contar(E.ch).F)) guardarRascunho(); E.ch = null; }
  ir('inicio');
}

/* lista por arquivo (só MODO TESTE, sem nuvem) */
async function lerListas(file) {
  try {
    const L = JSON.parse(await file.text());
    if (L.formato !== FORMATO_LISTAS || !Array.isArray(L.empresas)) throw erroNosso('não é o listas.json da chamada dos terceiros');
    L._baixado_em = new Date().toISOString();
    await BD.gravar('cfg', L, 'listas'); E.listas = L; aviso(`Lista carregada: ${L.empresas.length} empresas`); ir('inicio');
  } catch (e) { aviso('Não carreguei: ' + emPortugues(e, 'arquivo inválido'), 4000); }
}

/* ------------------------------------------------------------------ partida */
(async function iniciar() {
  try { await BD.abrir(); await carregar(); }
  catch (e) { $('#tela').innerHTML = '<div class="card alerta BLOQUEIA">Este navegador não deixou guardar dados (modo anônimo?). Abra no Chrome normal.</div>'; return; }
  $('#btVoltar').onclick = voltar;
  $('#btMenu').onclick = () => ir(E.tela === 'config' ? 'inicio' : 'config');
  $('#arqListas').onchange = ev => { const f = ev.target.files[0]; ev.target.value = ''; if (f) lerListas(f); };
  window.addEventListener('online', () => Nuvem.enviarPendentes());
  desenhar();
  if (E.usuario && usuarioValido(E.usuario, E.data)) Nuvem.sincronizar();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
