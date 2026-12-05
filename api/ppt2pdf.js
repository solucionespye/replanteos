// Pasarela para el conversor PPT → PDF de Suc.
// El navegador no puede llamar directamente a best.free (bloqueo CORS), así que Suc envía el archivo aquí
// (mismo dominio) y esta función lo reenvía a best.free y devuelve el PDF. No guarda nada.
// Solo reenvía a una dirección fija, no es un proxy abierto.
const UPSTREAM = process.env.PPT2PDF_UPSTREAM || 'https://best.free/api/tools/ppt-to-pdf/';
const MAX = 4 * 1024 * 1024; // límite de cuerpo de las funciones de Vercel (4,5 MB)

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.statusCode = 405; res.setHeader('Allow', 'POST'); return res.end('Solo POST'); }
  const ct = req.headers['content-type'] || '';
  if (!/^multipart\/form-data/i.test(ct)) { res.statusCode = 400; return res.end('Se esperaba multipart/form-data'); }
  const chunks = []; let n = 0;
  try {
    for await (const c of req) { n += c.length; if (n > MAX) { res.statusCode = 413; return res.end('Archivo demasiado grande para la pasarela (máx. 4 MB)'); } chunks.push(c); }
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 55000);
    const up = await fetch(UPSTREAM, { method: 'POST', headers: { 'content-type': ct }, body: Buffer.concat(chunks), signal: ac.signal });
    clearTimeout(tm);
    const buf = Buffer.from(await up.arrayBuffer());
    res.statusCode = up.status;
    res.setHeader('Content-Type', up.headers.get('content-type') || 'application/pdf');
    res.setHeader('Cache-Control', 'no-store');
    res.end(buf);
  } catch (e) {
    res.statusCode = 502; res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('No se pudo contactar con el conversor: ' + (e && e.message || e));
  }
};
