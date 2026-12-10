import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, addDoc, deleteDoc, updateDoc, setDoc, doc, onSnapshot, increment } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

window.__appOk = true;
const auth = getAuth(initializeApp(firebaseConfig));
const db = getFirestore();
const $ = s => document.querySelector(s);
const brl = v => (v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const CATS_PADRAO = ["Alimentação", "Lazer", "Hobbie", "Moradia", "Transporte", "Saúde", "Educação", "Trabalho", "Outros"];
const NOMES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const CORES = ["#1f5f5b", "#6b4e8c", "#c28a2c", "#b4442f", "#3d7fb5", "#7a9a3b", "#a85b8f", "#5f7176", "#2f7d4f", "#d0734a"];

let uid, unsubs = [], edit = null;
const S = { gastos: [], cartoes: [], receitas: [], metas: [], orcamento: {}, config: {} };
const hoje = () => new Date().toISOString().slice(0, 10);
let mesSel = hoje().slice(0, 7);
const ano = () => +mesSel.slice(0, 4);
const idx = m => +m.slice(0, 4) * 12 + +m.slice(5, 7) - 1;
const soma = l => l.reduce((a, x) => a + x.valor, 0);

/* ---------- Login ---------- */
$("#loginForm").onsubmit = e => { e.preventDefault(); entrar(signInWithEmailAndPassword); };
$("#criarConta").onclick = () => entrar(createUserWithEmailAndPassword);
const MSG = {
  "auth/operation-not-allowed": "Ative o login por e-mail/senha no Firebase (Authentication → Sign-in method).",
  "auth/invalid-credential": "E-mail ou senha incorretos. Se ainda não tem conta, clique em Criar conta.",
  "auth/email-already-in-use": "Esse e-mail já tem conta. Clique em Entrar.",
  "auth/weak-password": "A senha precisa ter pelo menos 6 caracteres.",
  "auth/invalid-email": "E-mail inválido.",
  "auth/unauthorized-domain": "Autorize o domínio gabidelsecchi.github.io no Firebase (Authentication → Settings → Domínios autorizados).",
  "auth/network-request-failed": "Sem conexão com o Firebase. Verifique a internet."
};
async function entrar(fn) {
  const erro = $("#loginErro"); erro.textContent = "Entrando…";
  try { await fn(auth, $("#email").value, $("#senha").value); erro.textContent = ""; }
  catch (e) { erro.textContent = MSG[e.code] || "Erro: " + e.code; }
}
$("#sair").onclick = () => signOut(auth);

onAuthStateChanged(auth, user => {
  unsubs.forEach(u => u()); unsubs = [];
  $("#login").hidden = !!user; $("#app").hidden = !user;
  if (!user) return;
  uid = user.uid;
  ["gastos", "cartoes", "receitas", "metas"].forEach(c =>
    unsubs.push(onSnapshot(collection(db, "users", uid, c), snap => { S[c] = snap.docs.map(d => ({ id: d.id, ...d.data() })); render(); })));
  unsubs.push(onSnapshot(doc(db, "users", uid, "config", "orcamento"), d => { S.orcamento = d.data() || {}; render(); }));
  unsubs.push(onSnapshot(doc(db, "users", uid, "config", "geral"), d => { S.config = d.data() || {}; $("#proPct").value = S.config.proPct ?? 60; render(); }));
});

/* ---------- Dados do mês (parcelas aparecem nos meses seguintes) ---------- */
const cats = () => [...new Set([...CATS_PADRAO, ...(S.config.cats || [])])];
const ocorr = (g, m) => {
  const o = idx(m) - idx(g.data.slice(0, 7)), n = g.parcelas || 1;
  if (g.repete === "mensal") {
    if (o < 0 || (g.fim && idx(m) > idx(g.fim))) return null;
    const dia = Math.min(+g.data.slice(8, 10), new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate());
    return { ...g, data: `${m}-${String(dia).padStart(2, "0")}`, parc: "", rec: true, total: g.valor };
  }
  return o >= 0 && o < n ? { ...g, valor: g.valor / n, parc: n > 1 ? `${o + 1}/${n}` : "", total: g.valor } : null;
};
const gastosMes = m => S.gastos.map(g => ocorr(g, m)).filter(Boolean);
const recMes = m => S.receitas.filter(x => x.data.startsWith(m));
const parcelasFuturas = m => S.gastos.reduce((a, g) => {
  const n = g.parcelas || 1, o = idx(m) - idx(g.data.slice(0, 7));
  return a + (n > 1 && o >= 0 && o < n - 1 ? (n - 1 - o) * g.valor / n : 0);
}, 0);

/* ---------- Meses como abas ---------- */
function renderMeses() {
  $("#meses").innerHTML = `<button class="ghost" data-ano="-1" aria-label="Ano anterior">‹</button><b>${ano()}</b><button class="ghost" data-ano="1" aria-label="Próximo ano">›</button>` +
    NOMES.map((n, i) => { const m = `${ano()}-${String(i + 1).padStart(2, "0")}`; return `<button data-mes="${m}" class="${m === mesSel ? "on" : ""}">${n}</button>`; }).join("");
}
const dataPadrao = () => { if (!edit) document.querySelectorAll("form [type=date]").forEach(d => d.value = mesSel === hoje().slice(0, 7) ? hoje() : mesSel + "-01"); };

$("#tabs").onclick = e => {
  const t = e.target.dataset.tab; if (!t) return;
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b === e.target));
  document.querySelectorAll(".tab").forEach(s => s.hidden = s.id !== t);
};

/* ---------- Formulários (adicionar e editar) ---------- */
const FORMS = { gastos: "#fGasto", cartoes: "#fCartao", receitas: "#fReceita", metas: "#fMeta" };
const tratar = {
  gastos: d => {
    const rep = d.repete === "mensal";
    return { ...d, valor: +d.valor, tipo: rep ? "fixo" : d.tipo, fim: rep ? d.fim || "" : "",
      parcelas: rep || ["pix", "dinheiro"].includes(d.pagto) ? 1 : Math.max(1, +d.parcelas || 1) };
  },
  cartoes: d => ({ ...d, limite: +d.limite || 0 }),
  receitas: d => ({ ...d, valor: +d.valor }),
  metas: d => ({ nome: d.nome, alvo: +d.alvo, mensal: +d.mensal, guardado: +d.guardado || 0 })
};
function limpar(f) {
  edit = null; f.reset();
  f.querySelector("button").textContent = f.dataset.rotulo;
  f.querySelector(".ghost").hidden = true; dataPadrao();
}
Object.entries(FORMS).forEach(([col, sel]) => {
  const f = $(sel); f.dataset.rotulo = f.querySelector("button").textContent;
  const c = document.createElement("button");
  c.type = "button"; c.className = "ghost"; c.hidden = true; c.textContent = "Cancelar edição"; c.onclick = () => limpar(f); f.append(c);
  f.onsubmit = async e => {
    e.preventDefault();
    const d = tratar[col](Object.fromEntries(new FormData(f)));
    if (edit?.col === col) await updateDoc(doc(db, "users", uid, col, edit.id), d);
    else await addDoc(collection(db, "users", uid, col), d);
    limpar(f);
  };
});
function editar(col, id) {
  const f = $(FORMS[col]), it = S[col].find(x => x.id === id); if (!it) return;
  Object.values(FORMS).forEach(s => { if (s !== FORMS[col]) limpar($(s)); });
  edit = { col, id };
  Object.entries(it).forEach(([k, v]) => { if (f.elements[k]) f.elements[k].value = v; });
  f.querySelector("button").textContent = "Salvar alteração";
  f.querySelector(".ghost").hidden = false;
  f.scrollIntoView({ behavior: "smooth", block: "center" });
}

$("#fCat").onsubmit = async e => {
  e.preventDefault();
  const o = {}; new FormData(e.target).forEach((v, k) => { if (v !== "") o[k] = +v; });
  await setDoc(doc(db, "users", uid, "config", "orcamento"), o);
};
$("#fNovaCat").onsubmit = async e => {
  e.preventDefault();
  const nome = new FormData(e.target).get("nome").trim();
  await setDoc(doc(db, "users", uid, "config", "geral"), { cats: [...new Set([...(S.config.cats || []), nome])] }, { merge: true });
  e.target.reset();
};
$("#proPct").onchange = e => setDoc(doc(db, "users", uid, "config", "geral"), { proPct: +e.target.value }, { merge: true });

document.addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  const d = b.dataset;
  if (d.ano) { mesSel = (ano() + +d.ano) + mesSel.slice(4); dataPadrao(); render(); }
  if (d.mes) { mesSel = d.mes; dataPadrao(); render(); }
  if (d.edit) editar(d.col, d.edit);
  if (d.del && confirm("Excluir este item? Se for compra parcelada ou gasto que se repete, todos os meses serão removidos (para só encerrar um gasto fixo, use ✎ e preencha \"Repetir até\").")) await deleteDoc(doc(db, "users", uid, d.col, d.del));
  if (d.dep) {
    const v = +prompt("Quanto você guardou agora? (R$)");
    if (v > 0) await updateDoc(doc(db, "users", uid, "metas", d.dep), { guardado: increment(v) });
  }
});

/* ---------- Exportar para planilha (CSV, abre no Excel e no Google Planilhas) ---------- */
const pagtoNome = id => id === "pix" ? "Pix" : id === "dinheiro" ? "Dinheiro" : "Cartão " + (S.cartoes.find(c => c.id === id)?.nome || "removido");
const fmtCsv = c => typeof c === "number" ? c.toFixed(2).replace(".", ",") : `"${(/^[=+\-@]/.test(c) ? "'" + c : String(c)).replace(/"/g, '""')}"`;
function exportar(meses, nome) {
  const L = [["Mês", "Tipo", "Data", "Descrição", "Categoria", "Fixo/Variável", "Pagamento", "Parcela", "Valor (R$)"]];
  let ent = 0, sai = 0;
  meses.forEach(m => {
    recMes(m).sort((a, b) => a.data.localeCompare(b.data)).forEach(x => { ent += x.valor; L.push([m, "Entrada", dataBR(x.data), x.desc, "", "", x.forma, "", x.valor]); });
    gastosMes(m).sort((a, b) => a.data.localeCompare(b.data)).forEach(x => { sai += x.valor; L.push([m, "Gasto", dataBR(x.data), x.desc, x.categoria, x.tipo, pagtoNome(x.pagto), x.parc || (x.rec ? "mensal" : ""), x.valor]); });
  });
  L.push([], ["", "Total entradas", "", "", "", "", "", "", ent], ["", "Total gastos", "", "", "", "", "", "", sai], ["", "Saldo", "", "", "", "", "", "", ent - sai]);
  const csv = "\ufeff" + L.map(l => l.map(fmtCsv).join(";")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = nome + ".csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$("#exportarMes").onclick = () => exportar([mesSel], "financeiro-" + mesSel);
$("#exportarAno").onclick = () => exportar(NOMES.map((_, i) => `${ano()}-${String(i + 1).padStart(2, "0")}`), "financeiro-" + ano());

/* ---------- Renderização ---------- */
const barra = (nome, val, meta, extra = "") => {
  const pct = meta ? Math.min(100, val / meta * 100) : 100;
  return `<div class="barra"><div><span>${esc(nome)}</span><span>${brl(val)}${meta ? " / " + brl(meta) : ""} ${extra}</span></div>
  <div class="trilho"><i class="${meta && val > meta ? "estourou" : ""}" style="width:${pct}%"></i></div></div>`;
};
const item = (t, sub, col, id, extra = "") =>
  `<div><span>${t}<small>${sub}</small></span><span>${extra}<button class="ed" data-col="${col}" data-edit="${id}" aria-label="Editar">✎</button><button class="x" data-col="${col}" data-del="${id}" aria-label="Excluir">✕</button></span></div>`;
const vazio = t => `<p class="dica">${t}</p>`;
const dataBR = d => d.split("-").reverse().join("/");

function donut(porCat, total) {
  const e = Object.entries(porCat).sort((a, b) => b[1] - a[1]); let acc = 0;
  const stops = e.map(([, v], i) => { const a = acc / total * 100; acc += v; return `${CORES[i % 10]} ${a}% ${acc / total * 100}%`; }).join(",");
  return `<div class="donutbox"><div class="donut" role="img" aria-label="Gastos por categoria" style="background:conic-gradient(${stops})"></div><ul>` +
    e.map(([c, v], i) => `<li><i style="background:${CORES[i % 10]}"></i>${esc(c)} <b>${brl(v)}</b> (${Math.round(v / total * 100)}%)</li>`).join("") + `</ul></div>`;
}

function render() {
  if (!uid) return;
  renderMeses();
  const g = gastosMes(mesSel), r = recMes(mesSel);
  const totG = soma(g), totR = soma(r), saldo = totR - totG;

  const sel = $("#selPagto").value;
  $("#selPagto").innerHTML = `<option value="pix">Pix</option><option value="dinheiro">Dinheiro</option>` +
    S.cartoes.map(c => `<option value="${c.id}">Cartão ${esc(c.nome)}</option>`).join("");
  if (sel) $("#selPagto").value = sel;
  document.querySelectorAll(".selCat").forEach(s => { const v = s.value; s.innerHTML = cats().map(c => `<option>${esc(c)}</option>`).join(""); if (v) s.value = v; });
  const nomePagto = id => id === "pix" ? "Pix" : id === "dinheiro" ? "Dinheiro" : "Cartão " + (S.cartoes.find(c => c.id === id)?.nome || "removido");

  // Resumo
  $("#kpis").innerHTML = `
    <div class="kpi ok"><span>Entrou</span><b>${brl(totR)}</b></div>
    <div class="kpi bad"><span>Gastou</span><b>${brl(totG)}</b></div>
    <div class="kpi ${saldo >= 0 ? "ok" : "bad"}"><span>Sobrou</span><b>${brl(saldo)}</b></div>
    <div class="kpi"><span>Parcelas ainda por vir</span><b>${brl(parcelasFuturas(mesSel))}</b></div>`;
  const porCat = {}; g.forEach(x => porCat[x.categoria] = (porCat[x.categoria] || 0) + x.valor);
  $("#donut").innerHTML = totG ? donut(porCat, totG) : vazio("Nenhum gasto neste mês ainda.");
  $("#barrasCat").innerHTML = Object.entries(porCat).sort((a, b) => b[1] - a[1])
    .map(([c, v]) => barra(c, v, S.orcamento[c], S.orcamento[c] && v > S.orcamento[c] ? "⚠ acima da meta" : "")).join("");
  const fixo = soma(g.filter(x => x.tipo === "fixo"));
  $("#fixoVar").innerHTML = barra("Fixos", fixo, totG) + barra("Variáveis", totG - fixo, totG);
  const porP = {}; g.forEach(x => porP[x.pagto] = (porP[x.pagto] || 0) + x.valor);
  $("#porPagto").innerHTML = Object.entries(porP).map(([p, v]) => barra(nomePagto(p), v, S.cartoes.find(c => c.id === p)?.limite)).join("") || vazio("Sem gastos neste mês.");
  const anual = NOMES.map((n, i) => { const m = `${ano()}-${String(i + 1).padStart(2, "0")}`; return { n, r: soma(recMes(m)), g: soma(gastosMes(m)) }; });
  const max = Math.max(1, ...anual.flatMap(x => [x.r, x.g]));
  $("#anual").innerHTML = `<div class="anual">` + anual.map(x => `<div class="col" title="${x.n}: entrou ${brl(x.r)}, gastou ${brl(x.g)}"><div class="pares"><i class="e" style="height:${x.r / max * 100}%"></i><i class="s" style="height:${x.g / max * 100}%"></i></div><span>${x.n}</span></div>`).join("") +
    `</div><p class="leg"><i class="e"></i>Entrou <i class="s"></i>Gastou (parcelas já distribuídas nos meses)</p>`;

  // Gastos
  $("#listaGastos").innerHTML = [...g].sort((a, b) => b.data.localeCompare(a.data)).map(x =>
    item(esc(x.desc) + (x.parc ? ` <b>(${x.parc})</b>` : x.rec ? " <b>↻</b>" : ""),
      `${dataBR(x.data)} · ${esc(x.categoria)} · ${x.tipo} · ${nomePagto(x.pagto)}${x.parc ? " · compra de " + brl(x.total) : ""}${x.rec ? " · repete todo mês" + (x.fim ? " até " + x.fim.split("-").reverse().join("/") : "") : ""}`, "gastos", x.id, brl(x.valor))).join("") || vazio("Nenhum gasto neste mês. Adicione acima.");

  // Cartões
  $("#listaCartoes").innerHTML = S.cartoes.map(c => {
    const fatura = soma(g.filter(x => x.pagto === c.id));
    return item(esc(c.nome), `Fecha dia ${c.fecha || "—"} · vence dia ${c.vence || "—"} · limite ${brl(c.limite)}`, "cartoes", c.id, `Fatura do mês: ${brl(fatura)}`);
  }).join("") || vazio("Cadastre seus cartões para acompanhar a fatura de cada um.");

  // Metas por categoria
  const ativo = document.activeElement;
  if (!$("#fCat").contains(ativo)) $("#fCat").innerHTML = cats().map(c => `<label>${esc(c)}<input name="${esc(c)}" type="number" min="0" step="0.01" placeholder="Meta R$" value="${S.orcamento[c] ?? ""}"></label>`).join("") + `<button>Salvar metas</button>`;

  // Receitas e pró-labore
  const pct = +($("#proPct").value || 0), pro = totR * pct / 100;
  $("#proInfo").innerHTML = `
    <div class="kpi"><span>Seu pró-labore (${pct}%)</span><b>${brl(pro)}</b></div>
    <div class="kpi"><span>Fica na empresa (impostos, reserva)</span><b>${brl(totR - pro)}</b></div>
    <div class="kpi ${totG <= pro ? "ok" : "bad"}"><span>Pró-labore menos gastos</span><b>${brl(pro - totG)}</b></div>`;
  $("#listaReceitas").innerHTML = [...r].sort((a, b) => b.data.localeCompare(a.data)).map(x =>
    item(esc(x.desc), `${dataBR(x.data)} · ${esc(x.forma)}`, "receitas", x.id, brl(x.valor))).join("") || vazio("Registre o que recebeu neste mês.");

  // Economia
  $("#listaMetas").innerHTML = S.metas.map(m => {
    const falta = Math.max(0, m.alvo - m.guardado), meses = Math.ceil(falta / m.mensal);
    return `<div style="display:block"><div style="display:flex;justify-content:space-between"><b>${esc(m.nome)}</b>
      <span><button data-dep="${m.id}">Guardei</button> <button class="ed" data-col="metas" data-edit="${m.id}" aria-label="Editar">✎</button><button class="x" data-col="metas" data-del="${m.id}" aria-label="Excluir">✕</button></span></div>
      <div class="barra"><div><span>${brl(m.guardado)} de ${brl(m.alvo)}</span><span>${Math.round(m.guardado / m.alvo * 100)}%</span></div>
      <div class="trilho"><i class="acc" style="width:${Math.min(100, m.guardado / m.alvo * 100)}%"></i></div></div>
      <small>Guardando ${brl(m.mensal)}/mês: ${falta ? `faltam ${meses} ${meses === 1 ? "mês" : "meses"}` : "meta alcançada 🎉"}</small></div>`;
  }).join("") || vazio("Crie uma meta e defina quanto guardar por mês.");
}
dataPadrao();
