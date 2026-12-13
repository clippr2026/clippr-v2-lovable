// Servidor local que imita la API de Supabase (PostgREST + auth mínima) sobre la COPIA AISLADA de la base.
// Nunca se conecta a producción: solo al Postgres local por socket. Registra toda escritura en escrituras.log.
const http = require("http");
const fs = require("fs");
const crypto = require("crypto");
const { Pool } = require("pg");

// Carpeta de trabajo (fuera del repositorio; se borra con detener.sh). Ver README.md.
const DIR = process.env.CLIPPR_AISLADO_DIR || "/private/tmp/clippr-aislado";
const PORT = Number(process.env.CLIPPR_AISLADO_API_PORT || 54399);
const PG_PORT = Number(process.env.CLIPPR_AISLADO_PG_PORT || 55470);
const LOG = DIR + "/registros/escrituras.log";
const LOG_ERR = DIR + "/registros/errores.log";
// Clave solo para firmar sesiones locales falsas; no es una credencial de ningún servicio real.
const SECRET = "solo-copia-aislada-local";
fs.mkdirSync(DIR + "/registros", { recursive: true });
const pool = new Pool({ host: DIR + "/socket", port: PG_PORT, user: "postgres", database: "t", max: 8 });

const b64u = (b) => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
function firmar(claims) {
  const h = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const p = b64u(JSON.stringify(claims));
  const s = crypto.createHmac("sha256", SECRET).update(h + "." + p).digest("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  return `${h}.${p}.${s}`;
}
function claimsDe(req) {
  const a = req.headers["authorization"] || "";
  const t = a.startsWith("Bearer ") ? a.slice(7) : req.headers["apikey"] || "";
  try {
    return JSON.parse(Buffer.from(t.split(".")[1], "base64").toString());
  } catch {
    return { role: "anon" };
  }
}
const qi = (s) => '"' + String(s).replace(/"/g, '""') + '"';

// ---------- catálogo: claves foráneas y PK ----------
let FK = [];
let PK = {};
async function cargarCatalogo() {
  const r = await pool.query(`
    select c.conname, cl.relname tabla, array(select a.attname from unnest(c.conkey) k join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k)::text[] cols,
           rf.relname ref, array(select a.attname from unnest(c.confkey) k join pg_attribute a on a.attrelid=c.confrelid and a.attnum=k)::text[] refcols
    from pg_constraint c join pg_class cl on cl.oid=c.conrelid join pg_class rf on rf.oid=c.confrelid
    where c.contype='f' and cl.relnamespace='public'::regnamespace and rf.relnamespace='public'::regnamespace`);
  FK = r.rows;
  const p = await pool.query(`select cl.relname tabla, array(select a.attname from unnest(c.conkey) k join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k)::text[] cols
    from pg_constraint c join pg_class cl on cl.oid=c.conrelid where c.contype='p' and cl.relnamespace='public'::regnamespace`);
  for (const x of p.rows) PK[x.tabla] = x.cols;
}

// ---------- select ----------
function partir(s, sep = ",") {
  const out = [];
  let d = 0, q = false, cur = "";
  for (const ch of s) {
    if (ch === '"') q = !q;
    if (!q && ch === "(") d++;
    if (!q && ch === ")") d--;
    if (!q && d === 0 && ch === sep) { out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur !== "") out.push(cur);
  return out.map((x) => x.trim()).filter((x) => x !== "");
}
function parseSelect(s) {
  if (!s) s = "*";
  return partir(s).map((it) => {
    const m = it.match(/^(?:([\w]+):)?([\w]+)(?:!([\w]+))?(?:!([\w]+))?\((.*)\)$/s);
    if (m) {
      const hints = [m[3], m[4]].filter(Boolean);
      return { emb: true, alias: m[1] || m[2], name: m[2], inner: hints.includes("inner"), hint: hints.find((h) => h !== "inner" && h !== "left"), sel: parseSelect(m[5]) };
    }
    const c = it.match(/^(?:([\w]+):)?(.+?)(?:::(\w+))?$/);
    return { emb: false, alias: c[1], expr: c[2], cast: c[3] };
  });
}
function colExpr(alias, expr) {
  if (expr === "*") return `${alias}.*`;
  const parts = expr.split(/(->>?)/);
  let out = `${alias}.${qi(parts[0])}`;
  for (let i = 1; i < parts.length; i += 2) {
    const k = parts[i + 1];
    out += `${parts[i]}${/^\d+$/.test(k) ? k : "'" + k.replace(/'/g, "''") + "'"}`;
  }
  return out;
}
function nombreCol(expr) {
  const p = expr.split(/->>?/);
  return p[p.length - 1];
}
// Relación entre tabla padre y el embebido
function relacion(padre, it) {
  // hint por columna del padre (alias:fkcol) o por nombre de constraint
  let r = FK.find((f) => f.tabla === padre && f.cols.length === 1 && f.cols[0] === it.name);
  if (r) return { hijo: r.ref, tipo: "uno", on: (p, h) => `${h}.${qi(r.refcols[0])} = ${p}.${qi(r.cols[0])}` };
  if (it.hint) {
    r = FK.find((f) => f.conname === it.hint || (f.cols.length === 1 && f.cols[0] === it.hint && (f.tabla === padre || f.ref === padre)));
    if (r && r.tabla === padre) return { hijo: r.ref, tipo: "uno", on: (p, h) => r.cols.map((c, i) => `${h}.${qi(r.refcols[i])} = ${p}.${qi(c)}`).join(" and ") };
    if (r) return { hijo: r.tabla, tipo: "muchos", on: (p, h) => r.cols.map((c, i) => `${h}.${qi(c)} = ${p}.${qi(r.refcols[i])}`).join(" and ") };
  }
  r = FK.find((f) => f.tabla === padre && f.ref === it.name);
  if (r) return { hijo: it.name, tipo: "uno", on: (p, h) => r.cols.map((c, i) => `${h}.${qi(r.refcols[i])} = ${p}.${qi(c)}`).join(" and ") };
  r = FK.find((f) => f.tabla === it.name && f.ref === padre);
  if (r) return { hijo: it.name, tipo: "muchos", on: (p, h) => r.cols.map((c, i) => `${h}.${qi(c)} = ${p}.${qi(r.refcols[i])}`).join(" and ") };
  throw Object.assign(new Error(`sin relación ${padre} -> ${it.name}`), { code: "PGRST200" });
}

let aliasN = 0;
function construir(tabla, sel, alias, ctx, path) {
  // devuelve { cols: [sql as "name"], innerConds: [] }
  const cols = [];
  const innerConds = [];
  for (const it of sel) {
    if (!it.emb) {
      if (it.expr === "*") cols.push(`${alias}.*`);
      else cols.push(`${colExpr(alias, it.expr)}${it.cast ? "::" + it.cast : ""} as ${qi(it.alias || nombreCol(it.expr))}`);
      continue;
    }
    const rel = relacion(tabla, it);
    const h = "e" + ++aliasN;
    const sub = construir(rel.hijo, it.sel, h, ctx, path.concat(it.alias));
    const subPath = path.concat(it.alias).join(".");
    const conds = [rel.on(alias, h), ...sub.innerConds, ...(ctx.embFilters[subPath] || []).map((f) => f(h))];
    const ord = ctx.embOrder[subPath] ? ` order by ${ctx.embOrder[subPath](h)}` : "";
    const lim = ctx.embLimit[subPath] ? ` limit ${ctx.embLimit[subPath]}` : "";
    const inner = `select ${sub.cols.join(", ")} from public.${qi(rel.hijo)} ${h} where ${conds.join(" and ")}${ord}${lim}`;
    if (rel.tipo === "uno") cols.push(`(select to_jsonb(x) from (${inner}) x limit 1) as ${qi(it.alias)}`);
    else cols.push(`(select coalesce(jsonb_agg(x), '[]'::jsonb) from (${inner}) x) as ${qi(it.alias)}`);
    if (it.inner || (ctx.embFilters[subPath] || []).length && it.inner) innerConds.push(`exists (select 1 from public.${qi(rel.hijo)} ${h} where ${conds.join(" and ")})`);
  }
  return { cols, innerConds };
}

// ---------- filtros ----------
function valorLista(v) {
  // (a,b,"c d")
  const s = v.replace(/^\(/, "").replace(/\)$/, "");
  return partir(s).map((x) => x.replace(/^"(.*)"$/, "$1"));
}
function condicion(colSql, opval, params) {
  let neg = false;
  if (opval.startsWith("not.")) { neg = true; opval = opval.slice(4); }
  const i = opval.indexOf(".");
  const op = opval.slice(0, i);
  const v = opval.slice(i + 1);
  const P = (x) => { params.push(x); return "$" + params.length; };
  let c;
  switch (op) {
    case "eq": c = `${colSql} = ${P(v)}`; break;
    case "neq": c = `${colSql} <> ${P(v)}`; break;
    case "gt": c = `${colSql} > ${P(v)}`; break;
    case "gte": c = `${colSql} >= ${P(v)}`; break;
    case "lt": c = `${colSql} < ${P(v)}`; break;
    case "lte": c = `${colSql} <= ${P(v)}`; break;
    case "like": c = `${colSql}::text like ${P(v.replace(/\*/g, "%"))}`; break;
    case "ilike": c = `${colSql}::text ilike ${P(v.replace(/\*/g, "%"))}`; break;
    case "is": c = `${colSql} is ${({ null: "null", true: "true", false: "false", unknown: "unknown" })[v.toLowerCase()]}`; break;
    case "in": c = `${colSql} = any(${P(valorLista(v))})`; break;
    case "cs": c = v.startsWith("{") || v.startsWith("[") === false ? `${colSql} @> ${P(v)}` : `${colSql} @> ${P(v)}`; break;
    case "cd": c = `${colSql} <@ ${P(v)}`; break;
    case "ov": c = `${colSql} && ${P(v)}`; break;
    default: throw Object.assign(new Error("operador no soportado: " + op), { code: "PGRST100" });
  }
  return neg ? `not (${c})` : c;
}
function logico(expr, alias, params, unir) {
  // expr: contenido sin paréntesis externos, items separados por coma
  return "(" + partir(expr).map((it) => {
    const m = it.match(/^(not\.)?(and|or)\((.*)\)$/s);
    if (m) {
      const r = logico(m[3], alias, params, m[2]);
      return m[1] ? `not ${r}` : r;
    }
    const j = it.indexOf(".");
    return condicion(colExpr(alias, it.slice(0, j)), it.slice(j + 1), params);
  }).join(` ${unir} `) + ")";
}
function ordenSql(v, alias) {
  return v.split(",").map((o) => {
    const p = o.split(".");
    let s = colExpr(alias, p[0]);
    if (p.includes("desc")) s += " desc"; else s += " asc";
    if (p.includes("nullsfirst")) s += " nulls first"; else if (p.includes("nullslast")) s += " nulls last";
    return s;
  }).join(", ");
}
const RESERVADOS = new Set(["select", "order", "limit", "offset", "columns", "on_conflict"]);
function filtros(url, alias, params, ctx) {
  const where = [];
  for (const [k, v] of url.searchParams) {
    if (RESERVADOS.has(k)) continue;
    if (k === "or" || k === "and") { where.push(logico(v.replace(/^\(/, "").replace(/\)$/, ""), alias, params, k)); continue; }
    if (k.endsWith(".or") || k.endsWith(".and")) {
      const path = k.slice(0, k.lastIndexOf(".")); const op = k.slice(k.lastIndexOf(".") + 1);
      (ctx.embFilters[path] ||= []).push((h) => logico(v.replace(/^\(/, "").replace(/\)$/, ""), h, params, op));
      continue;
    }
    if (k.endsWith(".order")) { const path = k.slice(0, -6); ctx.embOrder[path] = (h) => ordenSql(v, h); continue; }
    if (k.endsWith(".limit")) { ctx.embLimit[k.slice(0, -6)] = parseInt(v, 10); continue; }
    if (k.endsWith(".offset")) continue;
    const dot = k.lastIndexOf(".");
    if (dot > 0 && !k.includes("->")) {
      const path = k.slice(0, dot); const col = k.slice(dot + 1);
      (ctx.embFilters[path] ||= []).push((h) => condicion(colExpr(h, col), v, params));
      continue;
    }
    where.push(condicion(colExpr(alias, k), v, params));
  }
  return where;
}

// ---------- ejecución ----------
async function enTx(claims, fn) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    const role = claims.role === "authenticated" || claims.role === "service_role" ? claims.role : "anon";
    await c.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true), set_config('request.jwt.claim.sub', $3, true), set_config('request.jwt.claim.role', $1, true), set_config('timezone','UTC',true), set_config('search_path','public, extensions',true)`, [role, JSON.stringify(claims), claims.sub || ""]);
    const r = await fn(c);
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
function registrar(obj) {
  fs.appendFileSync(LOG, JSON.stringify({ t: new Date().toISOString(), ...obj }) + "\n");
}

async function rest(req, res, url, body, claims) {
  const path = url.pathname.replace(/^\/rest\/v1\//, "");
  const prefer = req.headers["prefer"] || "";
  const accept = req.headers["accept"] || "";
  const unico = accept.includes("vnd.pgrst.object");
  aliasN = 0;
  if (path.startsWith("rpc/")) return rpc(req, res, path.slice(4), body, claims, url);
  const tabla = path;
  const params = [];
  const ctx = { embFilters: {}, embOrder: {}, embLimit: {} };
  const where = filtros(url, "t0", params, ctx);
  const sel = parseSelect(url.searchParams.get("select"));
  const m = req.method;
  let sql;
  if (m === "GET" || m === "HEAD") {
    const b = construir(tabla, sel, "t0", ctx, []);
    const w = [...where, ...b.innerConds];
    const ord = url.searchParams.get("order") ? ` order by ${ordenSql(url.searchParams.get("order"), "t0")}` : "";
    let lim = url.searchParams.get("limit") ? ` limit ${parseInt(url.searchParams.get("limit"), 10)}` : "";
    const off = url.searchParams.get("offset") ? ` offset ${parseInt(url.searchParams.get("offset"), 10)}` : "";
    const base = `from public.${qi(tabla)} t0${w.length ? " where " + w.join(" and ") : ""}`;
    sql = `select coalesce(json_agg(x), '[]'::json)::text j from (select ${b.cols.join(", ")} ${base}${ord}${lim}${off}) x`;
    const cnt = /count=(exact|planned|estimated)/.test(prefer) ? `select count(*)::int n ${base}` : null;
    const out = await enTx(claims, async (c) => {
      const r = await c.query(sql, params);
      const n = cnt ? (await c.query(cnt, params)).rows[0].n : null;
      return { rows: JSON.parse(r.rows[0].j), n };
    });
    return responder(res, out.rows, unico, m === "HEAD", out.n);
  }
  // escrituras
  registrar({ m, tabla, q: url.search, body, sub: claims.sub });
  const filas = Array.isArray(body) ? body : [body];
  const devolver = prefer.includes("return=representation");
  // Como PostgREST: sin «return=representation» la escritura no lee columnas de la fila (returning 1), así que
  // no se aplican las políticas de lectura sobre la fila escrita.
  const retSel = devolver ? (() => { const b = construir(tabla, sel, "t0", ctx, []); return b.cols.join(", "); })() : "1 as n";
  const ret = devolver ? "*" : "1";
  if (m === "POST") {
    const cols = url.searchParams.get("columns") ? url.searchParams.get("columns").replace(/"/g, "").split(",") : [...new Set(filas.flatMap((f) => Object.keys(f || {})))];
    const lista = cols.map(qi).join(", ");
    params.push(JSON.stringify(filas));
    let conf = "";
    if (prefer.includes("resolution=merge-duplicates") || prefer.includes("resolution=ignore-duplicates")) {
      const oc = url.searchParams.get("on_conflict") ? url.searchParams.get("on_conflict").split(",") : PK[tabla];
      const ignorar = prefer.includes("ignore-duplicates");
      const set = cols.filter((c) => !oc.includes(c)).map((c) => `${qi(c)} = excluded.${qi(c)}`).join(", ");
      conf = ` on conflict (${oc.map(qi).join(", ")}) do ${ignorar || !set ? "nothing" : "update set " + set}`;
    }
    sql = `with t0 as (insert into public.${qi(tabla)} (${lista}) select ${lista} from jsonb_populate_recordset(null::public.${qi(tabla)}, $${params.length}::jsonb)${conf} returning ${ret}) select coalesce(json_agg(x), '[]'::json)::text j from (select ${retSel} from t0) x`;
  } else if (m === "PATCH") {
    const cols = Object.keys(body || {});
    params.push(JSON.stringify(body));
    const p = `$${params.length}::jsonb`;
    sql = `with t0 as (update public.${qi(tabla)} t0 set ${cols.map((c) => `${qi(c)} = (jsonb_populate_record(null::public.${qi(tabla)}, ${p})).${qi(c)}`).join(", ")}${where.length ? " where " + where.join(" and ") : ""} returning ${devolver ? "t0.*" : "1"}) select coalesce(json_agg(x), '[]'::json)::text j from (select ${retSel} from t0) x`;
  } else if (m === "DELETE") {
    sql = `with t0 as (delete from public.${qi(tabla)} t0${where.length ? " where " + where.join(" and ") : ""} returning ${devolver ? "t0.*" : "1"}) select coalesce(json_agg(x), '[]'::json)::text j from (select ${retSel} from t0) x`;
  } else {
    res.writeHead(405); return res.end();
  }
  const rows = await enTx(claims, async (c) => JSON.parse((await c.query(sql, params)).rows[0].j));
  if (!devolver && !unico) { res.writeHead(m === "POST" ? 201 : 204, cors()); return res.end(); }
  return responder(res, rows, unico, false, null, m === "POST" ? 201 : 200);
}

let FUNCS = null;
const FALLAS = {};
async function rpc(req, res, fn, body, claims, url) {
  if (!FUNCS) {
    const r = await pool.query(`select p.oid, p.proname, p.proretset, p.prorettype::regtype::text ret, coalesce(p.proargnames::text[], '{}') names, coalesce(p.proargmodes::text[], '{}') modes,
       array(select format_type(t, null) from unnest(p.proargtypes) t) types, p.pronargdefaults
       from pg_proc p where p.pronamespace='public'::regnamespace`);
    FUNCS = r.rows;
  }
  const args = body && typeof body === "object" ? body : {};
  if (req.method === "GET") for (const [k, v] of url.searchParams) args[k] = v;
  const fparams = [];
  const fctx = { embFilters: {}, embOrder: {}, embLimit: {} };
  const fw = req.method === "GET" ? [] : filtros(url, "r0", fparams, fctx);
  const ford = req.method !== "GET" && url.searchParams.get("order") ? ` order by ${ordenSql(url.searchParams.get("order"), "r0")}` : "";
  const flim = req.method !== "GET" && url.searchParams.get("limit") ? ` limit ${parseInt(url.searchParams.get("limit"), 10)}` : "";
  if (req.method !== "GET") registrar({ m: "RPC", fn, body: args, sub: claims.sub });
  const cands = FUNCS.filter((f) => f.proname === fn).filter((f) => {
    const ins = f.names.filter((n, i) => !f.modes[i] || f.modes[i] === "i" || f.modes[i] === "b");
    return Object.keys(args).every((k) => ins.includes(k));
  });
  if (!cands.length) throw Object.assign(new Error("función no encontrada: " + fn), { code: "PGRST202", status: 404 });
  const f = cands.sort((a, b) => a.types.length - b.types.length)[0];
  const params = fparams;
  const inNames = f.names.filter((n, i) => !f.modes[i] || f.modes[i] === "i" || f.modes[i] === "b");
  const lista = Object.entries(args).map(([k, v]) => {
    const t = f.types[inNames.indexOf(k)];
    // Como PostgREST: una lista JSON para un parámetro de tipo arreglo (uuid[], text[]...) se pasa como arreglo.
    params.push(v === null ? null : Array.isArray(v) && /\[\]$/.test(t || "") ? v.map((x) => (x === null ? null : String(x))) : typeof v === "object" ? JSON.stringify(v) : String(v));
    return `${qi(k)} => $${params.length}::${t}`;
  }).join(", ");
  const llamada = `public.${qi(fn)}(${lista})`;
  const compuesto = f.ret === "record" || FK.some(() => false);
  const compuestoT = f.ret === "record" || (await pool.query(`select typtype from pg_type where oid=$1::regtype`, [f.ret])).rows[0]?.typtype === "c";
  const esTabla = compuestoT;
  let sql;
  if (f.ret === "void") sql = `select ${llamada}, 'null'::text j`;
  // RETURNS TABLE de una sola columna: PostgREST devuelve objetos {columna: valor}, no valores sueltos.
  else if (f.proretset && !compuestoT && f.modes.includes("t")) {
    const col = f.names[f.modes.indexOf("t")];
    sql = `select coalesce(json_agg(json_build_object('${col.replace(/'/g, "''")}', v)), '[]'::json)::text j from ${llamada} v`;
  }
  else if (f.proretset && !compuestoT) sql = `select coalesce(json_agg(v), '[]'::json)::text j from ${llamada} v`;
  else if (esTabla) sql = `select coalesce(json_agg(x), '[]'::json)::text j from (select * from ${llamada} r0${fw.length ? " where " + fw.join(" and ") : ""}${ford}${flim}) x`;
  else sql = `select to_json(${llamada})::text j`;
  const out = await enTx(claims, async (c) => JSON.parse((await c.query(sql, params)).rows[0].j));
  let data = out;
  if (esTabla && !f.proretset && Array.isArray(out)) data = out[0] ?? null;
  res.writeHead(200, { ...cors(), "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

function responder(res, rows, unico, head, n, status = 200) {
  const h = { ...cors(), "Content-Type": "application/json" };
  if (n !== null && n !== undefined) h["Content-Range"] = `0-${Math.max(rows.length - 1, 0)}/${n}`;
  if (unico) {
    if (rows.length !== 1) {
      res.writeHead(406, h);
      return res.end(JSON.stringify({ code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows`, hint: null }));
    }
    res.writeHead(status, h);
    return res.end(head ? undefined : JSON.stringify(rows[0]));
  }
  res.writeHead(status, h);
  res.end(head ? undefined : JSON.stringify(rows));
}
function cors() {
  return { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS,HEAD", "Access-Control-Expose-Headers": "Content-Range, Content-Profile" };
}

async function auth(req, res, url, body, claims) {
  const p = url.pathname.replace(/^\/auth\/v1\//, "");
  const usuario = async (sub) => {
    const r = await pool.query(`select id, email, raw_user_meta_data, raw_app_meta_data, created_at from auth.users where id=$1`, [sub]);
    const u = r.rows[0];
    return u && { id: u.id, aud: "authenticated", role: "authenticated", email: u.email, user_metadata: u.raw_user_meta_data || {}, app_metadata: u.raw_app_meta_data || {}, created_at: u.created_at };
  };
  if (p === "user") {
    const u = claims.sub && (await usuario(claims.sub));
    res.writeHead(u ? 200 : 401, { ...cors(), "Content-Type": "application/json" });
    return res.end(JSON.stringify(u || { message: "sin sesión" }));
  }
  if (p === "token" && url.searchParams.get("grant_type") !== "password") {
    const sub = String(body?.refresh_token || "").replace(/^local-/, "");
    const u = await usuario(sub);
    if (!u) { res.writeHead(400, cors()); return res.end(JSON.stringify({ error: "invalid_grant" })); }
    res.writeHead(200, { ...cors(), "Content-Type": "application/json" });
    return res.end(JSON.stringify(sesion(u)));
  }
  if (p === "logout") { res.writeHead(204, cors()); return res.end(); }
  // Registro como en Supabase con confirmación por correo: crea la cuenta sin confirmar (dispara los mismos
  // triggers que en producción) y no devuelve sesión. El «clic en el mail» es /local/confirmar?email=...
  if (p === "signup") {
    const email = String(body?.email || "").trim().toLowerCase();
    const ya = await pool.query(`select id from auth.users where lower(email)=$1`, [email]);
    if (ya.rows[0]) {
      res.writeHead(200, { ...cors(), "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ...(await usuario(ya.rows[0].id)), identities: [] }));
    }
    const r = await pool.query(
      `insert into auth.users (instance_id,id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
       values ('00000000-0000-0000-0000-000000000000',gen_random_uuid(),'authenticated','authenticated',$1,extensions.crypt($2, extensions.gen_salt('bf')),'{"provider":"email"}',$3,now(),now()) returning id`,
      [email, String(body?.password || ""), body?.data || {}],
    );
    res.writeHead(200, { ...cors(), "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ...(await usuario(r.rows[0].id)), identities: [{ provider: "email" }] }));
  }
  if (p === "token" && url.searchParams.get("grant_type") === "password") {
    const r = await pool.query(
      `select id, email_confirmed_at from auth.users where lower(email)=lower($1) and encrypted_password = extensions.crypt($2, encrypted_password)`,
      [String(body?.email || ""), String(body?.password || "")],
    );
    const fila = r.rows[0];
    if (!fila || !fila.email_confirmed_at) {
      res.writeHead(400, { ...cors(), "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "invalid_grant", error_description: fila ? "Email not confirmed" : "Invalid login credentials", msg: fila ? "Email not confirmed" : "Invalid login credentials" }));
    }
    res.writeHead(200, { ...cors(), "Content-Type": "application/json" });
    return res.end(JSON.stringify(sesion(await usuario(fila.id))));
  }
  res.writeHead(404, { ...cors(), "Content-Type": "application/json" });
  res.end(JSON.stringify({ message: "no disponible en la copia aislada" }));
}
function sesion(u) {
  const exp = Math.floor(Date.now() / 1000) + 3600 * 8;
  return { access_token: firmar({ sub: u.id, role: "authenticated", aud: "authenticated", email: u.email, exp }), token_type: "bearer", expires_in: 3600 * 8, expires_at: exp, refresh_token: "local-" + u.id, user: u };
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (req.method === "OPTIONS") { res.writeHead(204, cors()); return res.end(); }
  let raw = "";
  for await (const ch of req) raw += ch;
  let body = null;
  try { body = raw ? JSON.parse(raw) : null; } catch { body = raw; }
  const claims = claimsDe(req);
  try {
    // «Clic en el mail de activación»: confirma la cuenta registrada con /auth/v1/signup.
    if (url.pathname === "/local/confirmar") {
      const r = await pool.query(`update auth.users set email_confirmed_at=now() where lower(email)=lower($1) returning id`, [url.searchParams.get("email")]);
      res.writeHead(200, { ...cors(), "Content-Type": "application/json" });
      return res.end(JSON.stringify({ confirmadas: r.rowCount }));
    }
    if (url.pathname === "/local/sesion") {
      const r = await pool.query(`select id, email, raw_user_meta_data, raw_app_meta_data, created_at from auth.users where id=$1`, [url.searchParams.get("uid")]);
      const u = r.rows[0];
      res.writeHead(200, { ...cors(), "Content-Type": "application/json" });
      return res.end(JSON.stringify(sesion({ id: u.id, aud: "authenticated", role: "authenticated", email: u.email, user_metadata: u.raw_user_meta_data || {}, app_metadata: u.raw_app_meta_data || {}, created_at: u.created_at })));
    }
    // Simulación de fallas: /local/falla?tabla=business_settings&n=2&modo=500|red  -> las próximas n lecturas de esa tabla fallan.
    if (url.pathname === "/local/falla") {
      FALLAS[url.searchParams.get("tabla")] = { n: parseInt(url.searchParams.get("n") || "1", 10), modo: url.searchParams.get("modo") || "500" };
      res.writeHead(200, cors()); return res.end(JSON.stringify(FALLAS));
    }
    if (url.pathname.startsWith("/rest/v1/") && req.method === "GET") {
      const tabla = url.pathname.slice(9);
      const f = FALLAS[tabla];
      if (f && f.n > 0) {
        f.n--;
        registrar({ m: "FALLA_SIMULADA", tabla, modo: f.modo });
        if (f.modo === "red") return req.socket.destroy();
        if (f.modo === "401") {
          res.writeHead(401, { ...cors(), "Content-Type": "application/json" });
          return res.end(JSON.stringify({ code: "PGRST303", message: "JWT expired", details: null, hint: null }));
        }
        res.writeHead(500, { ...cors(), "Content-Type": "application/json" });
        return res.end(JSON.stringify({ code: "XX000", message: "falla simulada", details: null, hint: null }));
      }
    }
    // Simulación de fallas: /local/falla?tabla=business_settings&n=2&modo=500|red  -> las próximas n lecturas de esa tabla fallan.
    if (url.pathname === "/local/falla") {
      FALLAS[url.searchParams.get("tabla")] = { n: parseInt(url.searchParams.get("n") || "1", 10), modo: url.searchParams.get("modo") || "500" };
      res.writeHead(200, cors()); return res.end(JSON.stringify(FALLAS));
    }
    if (url.pathname.startsWith("/rest/v1/") && req.method === "GET") {
      const tabla = url.pathname.slice(9);
      const f = FALLAS[tabla];
      if (f && f.n > 0) {
        f.n--;
        registrar({ m: "FALLA_SIMULADA", tabla, modo: f.modo });
        if (f.modo === "red") return req.socket.destroy();
        if (f.modo === "401") {
          res.writeHead(401, { ...cors(), "Content-Type": "application/json" });
          return res.end(JSON.stringify({ code: "PGRST303", message: "JWT expired", details: null, hint: null }));
        }
        res.writeHead(500, { ...cors(), "Content-Type": "application/json" });
        return res.end(JSON.stringify({ code: "XX000", message: "falla simulada", details: null, hint: null }));
      }
    }
    // Simulación de fallas: /local/falla?tabla=business_settings&n=2&modo=500|red  -> las próximas n lecturas de esa tabla fallan.
    if (url.pathname === "/local/falla") {
      FALLAS[url.searchParams.get("tabla")] = { n: parseInt(url.searchParams.get("n") || "1", 10), modo: url.searchParams.get("modo") || "500" };
      res.writeHead(200, cors()); return res.end(JSON.stringify(FALLAS));
    }
    if (url.pathname.startsWith("/rest/v1/") && req.method === "GET") {
      const tabla = url.pathname.slice(9);
      const f = FALLAS[tabla];
      if (f && f.n > 0) {
        f.n--;
        registrar({ m: "FALLA_SIMULADA", tabla, modo: f.modo });
        if (f.modo === "red") return req.socket.destroy();
        if (f.modo === "401") {
          res.writeHead(401, { ...cors(), "Content-Type": "application/json" });
          return res.end(JSON.stringify({ code: "PGRST303", message: "JWT expired", details: null, hint: null }));
        }
        res.writeHead(500, { ...cors(), "Content-Type": "application/json" });
        return res.end(JSON.stringify({ code: "XX000", message: "falla simulada", details: null, hint: null }));
      }
    }
    if (url.pathname.startsWith("/rest/v1/")) return await rest(req, res, url, body, claims);
    if (url.pathname.startsWith("/auth/v1/")) return await auth(req, res, url, body, claims);
    if (url.pathname.startsWith("/functions/v1/")) { registrar({ m: "FUNCION", fn: url.pathname, body }); res.writeHead(200, { ...cors(), "Content-Type": "application/json" }); return res.end("{}"); }
    if (url.pathname.startsWith("/storage/v1/")) { if (req.method !== "GET") registrar({ m: "STORAGE", p: url.pathname }); res.writeHead(200, { ...cors(), "Content-Type": "application/json" }); return res.end("{}"); }
    res.writeHead(404, cors()); res.end();
  } catch (e) {
    const code = e.code || "PGRST000";
    const status = e.status || (code === "42501" ? 403 : code === "PGRST116" ? 406 : 400);
    fs.appendFileSync(LOG_ERR, `${new Date().toISOString()} ${req.method} ${req.url.slice(0, 300)} :: ${code} ${e.message}\n`);
    res.writeHead(status, { ...cors(), "Content-Type": "application/json" });
    res.end(JSON.stringify({ code, message: e.message, details: e.detail || null, hint: e.hint || null }));
  }
}).listen(PORT, "127.0.0.1", async () => {
  // Control de aislamiento: la copia no debe aceptar conexiones de red ni conservar direcciones de producción.
  const la = (await pool.query("show listen_addresses")).rows[0].listen_addresses;
  const prod = (await pool.query("select (select count(*) from business_settings where schedule::text ~ 'supabase\\.co') + (select count(*) from branch_settings where schedule::text ~ 'supabase\\.co') + (select count(*) from businesses where coalesce(avatar_url,'')||coalesce(cover_url,'')||coalesce(logo_url,'') ~ 'supabase\\.co') n")).rows[0].n;
  if (la !== "" || Number(prod) > 0) {
    console.error(`NO AISLADO: listen_addresses='${la}', direcciones de producción=${prod}. Correr levantar.sh de nuevo.`);
    process.exit(1);
  }
  await cargarCatalogo();
  console.log("copia aislada lista en http://127.0.0.1:" + PORT);
});
