// Pasarela para el conversor PPT → PDF de Suc.
// El navegador no puede llamar directamente a best.free (bloqueo CORS), así que Suc envía el archivo aquí
// (mismo dominio) y esta función lo reenvía a best.free y devuelve el PDF. No guarda nada.
// Solo reenvía a una dirección fija (https), no es un proxy abierto.
//
// Seguridad:
//  - Exige sesión de Supabase (cabecera Authorization: Bearer <access_token>).
//  - Solo deja pasar a usuarios activos con acceso a Suc (o Superadmin), comprobado en el servidor.
//  - Límite de conversiones por usuario y hora (en memoria: es un freno razonable, no un contador exacto).
//  - No devuelve mensajes de error internos al cliente.
const DEFECTO = 'https://best.free/api/tools/ppt-to-pdf/';
const UPSTREAM = /^https:\/\//.test(process.env.PPT2PDF_UPSTREAM || '') ? process.env.PPT2PDF_UPSTREAM : DEFECTO;
const SB_URL = (process.env.SUPABASE_URL || 'https://abcktcwopnwesegxjmvn.supabase.co').replace(/\/+$/, '');
const SB_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_lhbejCKKnet8PItohYCkSg_j9FnSqGt'; // clave pública (apta para navegador)
const MAX = 4 * 1024 * 1024; // límite de cuerpo de las funciones de Vercel (4,5 MB)
const LIMITE = Number(process.env.PPT2PDF_LIMITE_HORA) || 20;
const VENTANA = 60 * 60 * 1000;

const usos = new Map();      // id de usuario → marcas de tiempo de sus conversiones
const sesiones = new Map();  // token → { id, hasta } (caché de 60 s para no consultar a Supabase en cada petición)

function texto(res, code, msg) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.end(msg);
}

async function sb(path, token) {
  return fetch(SB_URL + path, { headers: { apikey: SB_KEY, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(8000) });
}

// Devuelve el id del usuario si el token es válido y tiene permiso para usar Suc; si no, null.
async function autorizado(token) {
  const c = sesiones.get(token);
  if (c && c.hasta > Date.now()) return c.id;
  try {
    const u = await sb('/auth/v1/user', token);
    if (!u.ok) return null;
    const id = (await u.json()).id;
    if (!/^[0-9a-f-]{36}$/i.test(id || '')) return null;
    let r = await sb('/rest/v1/usuarios?id=eq.' + id + '&select=rol,activo,acceso_suc', token);
    if (!r.ok) r = await sb('/rest/v1/usuarios?id=eq.' + id + '&select=rol,activo', token); // por si aún no existe la columna acceso_suc
    if (!r.ok) return null;
    const f = (await r.json())[0];
    if (!f || f.activo !== true) return null;
    if (f.rol !== 'superadmin' && f.acceso_suc !== true) return null;
    if (sesiones.size > 200) sesiones.clear();
    sesiones.set(token, { id, hasta: Date.now() + 60000 });
    return id;
  } catch (e) { return null; }
}

function dentroDelLimite(id) {
  const ahora = Date.now(), l = (usos.get(id) || []).filter(t => ahora - t < VENTANA);
  if (l.length >= LIMITE) { usos.set(id, l); return false; }
  l.push(ahora); usos.set(id, l);
  if (usos.size > 500) { for (const [k, v] of usos) if (!v.some(t => ahora - t < VENTANA)) usos.delete(k); }
  return true;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return texto(res, 405, 'Solo POST'); }

  const m = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/.exec(req.headers['authorization'] || '');
  if (!m) return texto(res, 401, 'Hace falta iniciar sesión');
  const id = await autorizado(m[1]);
  if (!id) return texto(res, 403, 'Sin permiso para usar el conversor');
  if (!dentroDelLimite(id)) return texto(res, 429, 'Demasiadas conversiones seguidas; inténtalo más tarde');

  const ct = req.headers['content-type'] || '';
  if (!/^multipart\/form-data/i.test(ct)) return texto(res, 400, 'Se esperaba multipart/form-data');
  if (Number(req.headers['content-length']) > MAX) return texto(res, 413, 'Archivo demasiado grande para la pasarela (máx. 4 MB)');

  const chunks = []; let n = 0;
  try {
    for await (const c of req) { n += c.length; if (n > MAX) return texto(res, 413, 'Archivo demasiado grande para la pasarela (máx. 4 MB)'); chunks.push(c); }
    const up = await fetch(UPSTREAM, { method: 'POST', headers: { 'content-type': ct }, body: Buffer.concat(chunks), signal: AbortSignal.timeout(55000) });
    const buf = Buffer.from(await up.arrayBuffer());
    const esPdf = buf.length > 4 && buf.subarray(0, 1024).toString('latin1').includes('%PDF-');   // se comprueba el contenido, no la cabecera
    if (!up.ok || !esPdf) return texto(res, up.ok ? 502 : up.status, 'El conversor no devolvió un PDF');
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(buf);
  } catch (e) {
    texto(res, 502, 'No se pudo contactar con el conversor');
  }
};
