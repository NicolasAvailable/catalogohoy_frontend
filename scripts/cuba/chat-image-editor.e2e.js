// Video + capturas del editor de imágenes del chat (CAT-208): pegar una captura
// en el composer → recortar 1:1, rotar, dibujar, agregar texto → enviar.
//
// Corre contra el dev server local con backend falso (mock.js): la conversación
// es de prueba ("Nicolas (prueba interna)"), la subida a S3 y la edge `wa-send`
// se simulan. No se le escribe a ningún cliente real ni se toca producción.
//
// Uso: CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-chat-editor \
//      IMAGE=/ruta/a/una/captura.png node scripts/cuba/chat-image-editor.e2e.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const BASE = process.env.BASE || 'http://localhost:4200';
const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-chat-editor');
const IMAGE = process.env.IMAGE; // opcional: si no, se dibuja una imagen de producto
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

const CHAT_ID = 501;
const results = [];
let n = 0;

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const W = 1280;
  const H = 820;
  const ctx = await browser.newContext({
    viewport: { width: W, height: H },
    locale: 'es-ES',
    recordVideo: { dir: OUT, size: { width: W, height: H } },
  });
  // Cursor visible + subtítulos.
  await ctx.addInitScript(() => {
    window.addEventListener('DOMContentLoaded', () => {
      const dot = document.createElement('div');
      dot.style.cssText = 'position:fixed;z-index:999999;width:18px;height:18px;border-radius:50%;background:rgba(239,68,68,.55);border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.3);pointer-events:none;transform:translate(-50%,-50%);left:-50px;top:-50px';
      document.body.appendChild(dot);
      addEventListener('mousemove', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
      const cap = document.createElement('div');
      cap.id = '__caption';
      cap.style.cssText = 'position:fixed;z-index:999998;left:16px;bottom:16px;background:rgba(17,24,39,.92);color:#fff;font:600 15px/1.35 system-ui,sans-serif;padding:9px 14px;border-radius:12px;max-width:300px;border:1px solid rgba(255,255,255,.25);display:none;pointer-events:none';
      document.body.appendChild(cap);
    });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  // ── Conversación de prueba + envío simulado ──────────────────────────────
  const now = Date.now();
  const iso = (msAgo) => new Date(now - msAgo).toISOString();
  const chat = {
    id: CHAT_ID, tenant_id: 1, customer_name: 'Nicolas (prueba interna)', customer_phone: '584120000000',
    channel: 'whatsapp', last_message: 'Hola, ¿me mandas la foto del reloj?', last_message_at: iso(60_000),
    last_message_is_mine: false, unread_count: 0, created_at: iso(86_400_000),
  };
  const messages = [
    { id: 9001, chat_id: CHAT_ID, content: 'Hola, ¿me mandas la foto del reloj?', is_mine: false, created_at: iso(60_000), message_type: 'text', status: 'read' },
  ];
  const uploads = {}; // nombre → bytes subidos
  const sends = [];

  await setupMock(page, {
    routes: {
      '/rest/v1/tenants': (route, req, url, db, single) =>
        route.fulfill({ json: single ? { id: 1, name: 'Tienda Demo', slug: 'catalogohoy', plan: 'avanzado', country_code: 'VE' } : [{ id: 1, name: 'Tienda Demo', slug: 'catalogohoy', plan: 'avanzado', country_code: 'VE' }] }),
      '/rest/v1/whatsapp_accounts': (route) =>
        route.fulfill({ json: [{ id: 1, tenant_id: 1, phone_number: '+58 412 0000000', display_name: 'Tienda Demo', status: 'active', created_at: iso(9e8) }] }),
      '/rest/v1/chats': (route, req, url, db, single) => route.fulfill({ json: single ? chat : [chat] }),
      '/rest/v1/chat_messages': (route, req, url, db, single) => route.fulfill({ json: single ? messages[0] : messages }),
      '/functions/v1/storage-sign-upload': (route, req) => {
        const body = JSON.parse(req.postData() || '{}');
        const name = `${Date.now()}-${body.fileName}`;
        return route.fulfill({ json: { uploadUrl: `https://s3mock.local/put/${name}`, publicUrl: `https://s3mock.local/media/${name}`, headers: { 'content-type': body.contentType } } });
      },
      '/functions/v1/wa-send': (route, req) => {
        const body = JSON.parse(req.postData() || '{}');
        sends.push(body);
        const msg = { id: 9100 + sends.length, chat_id: CHAT_ID, content: body.text || '📷 Imagen', is_mine: true, created_at: new Date().toISOString(), message_type: body.mediaType || 'text', media_url: body.mediaUrl, status: 'sent' };
        messages.push(msg);
        return route.fulfill({ json: { success: true, message: msg } });
      },
    },
  });
  // S3 falso: guarda lo subido y lo sirve para que la burbuja muestre la imagen real.
  await page.route(/^https:\/\/s3mock\.local\//, async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const name = u.pathname.split('/').pop();
    if (req.method() === 'PUT') {
      uploads[name] = { bytes: req.postDataBuffer(), type: req.headers()['content-type'] };
      return route.fulfill({ status: 200, body: '' });
    }
    const up = uploads[name];
    return up ? route.fulfill({ status: 200, body: up.bytes, contentType: up.type }) : route.fulfill({ status: 404, body: '' });
  });

  const caption = async (text) => {
    await page.evaluate((t) => { const c = document.getElementById('__caption'); if (!c) return; c.textContent = t; c.style.display = t ? 'block' : 'none'; }, text);
  };
  const shot = async (name) => page.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`) });
  const step = async (name, fn) => {
    try { await fn(); results.push(`✅ ${name}`); } catch (e) { results.push(`❌ ${name}: ${e.message.split('\n')[0]}`); await shot('error'); }
  };
  const glide = async (x0, y0, x1, y1, steps = 18) => {
    await page.mouse.move(x0, y0, { steps: 6 });
    await page.mouse.down();
    await page.mouse.move(x1, y1, { steps });
    await page.mouse.up();
  };

  await step('Abrir la conversación de prueba', async () => {
    await page.goto(`${BASE}/admin/chat/conversations`);
    await page.getByText('Nicolas (prueba interna)').first().click();
    await page.locator('textarea').first().waitFor();
    await caption('Conversación de prueba (backend simulado, no sale nada a WhatsApp)');
    await page.waitForTimeout(1500);
    await shot('chat');
  });

  await step('Pegar una captura en el composer abre la vista previa', async () => {
    await caption('Pego una captura con Ctrl+V en la caja de texto');
    const b64 = IMAGE ? fs.readFileSync(IMAGE).toString('base64') : null;
    await page.locator('textarea').first().click();
    await page.evaluate(async (b64) => {
      let blob;
      if (b64) {
        const bin = atob(b64);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        blob = new Blob([arr], { type: 'image/png' });
      } else {
        const c = document.createElement('canvas');
        c.width = 1400; c.height = 900;
        const x = c.getContext('2d');
        x.fillStyle = '#f3f4f6'; x.fillRect(0, 0, 1400, 900);
        x.fillStyle = '#111'; x.fillRect(0, 0, 1400, 70);
        x.fillStyle = '#fff'; x.font = 'bold 34px sans-serif'; x.fillText('TIENDA DE RELOJES', 40, 48);
        x.fillStyle = '#4d5b3a'; x.beginPath(); x.arc(500, 470, 210, 0, Math.PI * 2); x.fill();
        x.fillStyle = '#1f2937'; x.beginPath(); x.arc(500, 470, 170, 0, Math.PI * 2); x.fill();
        x.fillStyle = '#e5e7eb'; x.font = 'bold 60px sans-serif'; x.fillText('10:10', 420, 490);
        x.fillStyle = '#111'; x.font = 'bold 44px sans-serif'; x.fillText('Enduro 4', 820, 380);
        x.fillStyle = '#374151'; x.font = '30px sans-serif'; x.fillText('$1,149.00', 820, 440);
        blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      }
      const file = new File([blob], 'captura.png', { type: 'image/png' });
      const dt = new DataTransfer();
      dt.items.add(file);
      const ta = document.querySelector('textarea');
      ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }, b64);
    await page.locator('[data-testid="media-edit-crop"]').waitFor();
    await page.waitForTimeout(1200);
    await shot('preview-con-herramientas');
  });

  await step('Recortar en 1:1 y ajustar el recorte', async () => {
    await caption('Herramienta Recortar: proporción 1:1, ajusto las esquinas y muevo el recorte');
    await page.locator('[data-testid="media-edit-crop"]').first().click();
    await page.locator('ui-image-editor canvas').waitFor();
    await page.waitForTimeout(1000);
    await shot('editor-abierto');
    await page.getByRole('button', { name: '1:1', exact: true }).click();
    await page.waitForTimeout(700);
    let b = await page.locator('ui-image-editor .cursor-move').boundingBox();
    await glide(b.x + b.width, b.y + b.height, b.x + b.width - 160, b.y + b.height - 160);
    await page.waitForTimeout(400);
    b = await page.locator('ui-image-editor .cursor-move').boundingBox();
    await glide(b.x, b.y, b.x + 40, b.y + 40);
    await page.waitForTimeout(400);
    b = await page.locator('ui-image-editor .cursor-move').boundingBox();
    await glide(b.x + b.width / 2, b.y + b.height / 2, b.x + b.width / 2 - 60, b.y + b.height / 2 + 10);
    await page.waitForTimeout(800);
    await shot('recorte-1x1');
  });

  await step('Rotar y deshacer', async () => {
    await caption('Rotar a la derecha… y deshacer (Ctrl+Z)');
    await page.getByTitle('Rotar a la derecha').click();
    await page.waitForTimeout(1000);
    await shot('rotado');
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(1000);
  });

  await step('Dibujar encima', async () => {
    await caption('Herramienta Dibujar: marco el producto');
    await page.getByRole('button', { name: /Dibujar/ }).click();
    await page.waitForTimeout(600);
    const c = await page.locator('ui-image-editor canvas').boundingBox();
    const cx = c.x + c.width * 0.5;
    const cy = c.y + c.height * 0.5;
    const r = Math.min(c.width, c.height) * 0.38;
    await page.mouse.move(cx + r, cy, { steps: 5 });
    await page.mouse.down();
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2.05;
      await page.mouse.move(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.9);
    }
    await page.mouse.up();
    await page.waitForTimeout(800);
    await shot('dibujo');
  });

  await step('Agregar texto y moverlo', async () => {
    await caption('Herramienta Texto: escribo, cambio el color y lo arrastro');
    await page.getByRole('button', { name: /Texto/ }).click();
    await page.locator('ui-image-editor button[aria-label="#facc15"]').click();
    const input = page.locator('ui-image-editor input[type=text]');
    await input.pressSequentially('¡Disponible!', { delay: 60 });
    await input.press('Enter');
    if (await input.inputValue()) throw new Error('el texto no se agregó');
    await page.waitForTimeout(500);
    const c = await page.locator('ui-image-editor canvas').boundingBox();
    await glide(c.x + c.width / 2, c.y + c.height / 2, c.x + c.width / 2, c.y + c.height * 0.85);
    await page.waitForTimeout(800);
    await shot('texto');
  });

  await step('Listo: la vista previa muestra la imagen editada', async () => {
    await caption('Listo → la vista previa ya tiene la imagen editada');
    await page.locator('ui-image-editor').getByRole('button', { name: 'Listo', exact: true }).first().click();
    await page.locator('ui-image-editor').waitFor({ state: 'detached' });
    await page.waitForTimeout(1200);
    await shot('preview-editada');
  });

  await step('Reabrir el editor conserva los cambios (no destructivo)', async () => {
    await caption('Si vuelvo a abrir el editor, mis cambios siguen ahí y se pueden ajustar');
    await page.locator('[data-testid="media-edit-crop"]').first().click();
    await page.locator('ui-image-editor canvas').waitFor();
    await page.waitForTimeout(1500);
    await shot('reabierto');
    await page.locator('ui-image-editor').getByRole('button', { name: 'Listo', exact: true }).first().click();
    await page.locator('ui-image-editor').waitFor({ state: 'detached' });
  });

  await step('Enviar con comentario', async () => {
    await caption('Escribo un comentario y envío');
    const input = page.getByPlaceholder('Añade un comentario...');
    await input.pressSequentially('Este es el modelo que buscabas', { delay: 40 });
    await page.waitForTimeout(400);
    await input.press('Enter');
    await page.waitForTimeout(2500);
    await shot('enviado');
    if (sends.length !== 1) throw new Error(`wa-send llamado ${sends.length} veces`);
  });

  await step('Lo que se sube es la imagen editada (cuadrada)', async () => {
    const names = Object.keys(uploads);
    if (!names.length) throw new Error('no se subió nada');
    const up = uploads[names[0]];
    const dims = await page.evaluate(async ({ b64, type }) => {
      const img = new Image();
      img.src = `data:${type};base64,${b64}`;
      await img.decode();
      return { w: img.naturalWidth, h: img.naturalHeight };
    }, { b64: up.bytes.toString('base64'), type: up.type });
    results.push(`   subida: ${up.type} ${dims.w}×${dims.h}, ${Math.round(up.bytes.length / 1024)} KB · wa-send: ${JSON.stringify({ chatId: sends[0].chatId, mediaType: sends[0].mediaType, text: sends[0].text })}`);
    if (Math.abs(dims.w - dims.h) > 2) throw new Error(`no es cuadrada: ${dims.w}×${dims.h}`);
    await caption('Enviado: el cliente recibe la imagen recortada y anotada');
    await page.waitForTimeout(2500);
    await shot('final');
  });

  await caption('');
  await page.waitForTimeout(300);
  const video = await page.video().path();
  await ctx.close();
  await browser.close();
  const dest = path.join(OUT, 'chat-image-editor.webm');
  fs.renameSync(video, dest);

  console.log(results.join('\n'));
  const appErrors = errors.filter((e) => !/NavigatorLock|lock:sb-/.test(e));
  if (appErrors.length) console.log('Errores de la página:\n' + appErrors.join('\n'));
  console.log(`\nVideo: ${dest}\nCapturas: ${OUT}`);
  process.exit(results.some((r) => r.startsWith('❌')) ? 1 : 0);
})();
