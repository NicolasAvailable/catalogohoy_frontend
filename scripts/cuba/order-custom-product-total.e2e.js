// Crear orden → "Producto adicional" (sin inventario, caso Arriaga Cars): el precio
// escrito o subido con +/- tiene que sumar en el Subtotal de la línea y en el Total
// de la orden en tiempo real, también con el traductor de Chrome activo, y la orden
// se guarda con ese total.
// El traductor de Chrome se simula como lo hace Google Translate: cada nodo de texto
// pasa a <font><font>texto</font></font> y respeta translate="no".
// MODE=antes quita translate="no" para mostrar el bug tal cual lo vio el cliente.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { setupMock } = require('./mock');

const OUT = process.env.OUT || path.join(require('os').tmpdir(), 'cuba-shots');
const MODE = process.env.MODE || 'despues';
const BASE = process.env.BASE || 'http://localhost:4200';
fs.mkdirSync(OUT, { recursive: true });
const results = [];

(async () => {
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, locale: 'es-ES', recordVideo: { dir: OUT, size: { width: 1400, height: 900 } } });
  const page = await context.newPage();
  const posted = [];
  await setupMock(page, {
    routes: {
      // Sin inventario: la tienda no tiene productos.
      '/rest/v1/products': (route) => route.fulfill({ status: 200, headers: { 'content-range': '*/0' }, json: [] }),
      '/rest/v1/orders': (route, req) => {
        if (req.method() === 'POST') { const b = JSON.parse(req.postData() || '{}'); const row = Array.isArray(b) ? b[0] : b; posted.push(row); return route.fulfill({ status: 201, json: { id: 9001, order_number: 1, ...row } }); }
        return route.fulfill({ status: 200, headers: { 'content-range': '*/0' }, json: [] });
      },
    },
  });
  await page.addInitScript(() => {
    window.addEventListener('DOMContentLoaded', () => {
      const dot = document.createElement('div');
      dot.style.cssText = 'position:fixed;z-index:999999;width:18px;height:18px;border-radius:50%;background:rgba(239,68,68,.55);border:2px solid #fff;pointer-events:none;transform:translate(-50%,-50%);left:-50px;top:-50px';
      document.body.appendChild(dot);
      addEventListener('mousemove', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
      const cap = document.createElement('div'); cap.id = '__caption'; cap.setAttribute('translate', 'no');
      cap.style.cssText = 'position:fixed;z-index:999998;left:50%;top:14px;transform:translateX(-50%);background:rgba(17,24,39,.92);color:#fff;font:600 17px/1.35 system-ui,sans-serif;padding:9px 16px;border-radius:12px;max-width:80%;text-align:center;display:none;pointer-events:none';
      document.body.appendChild(cap);
    });
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const caption = async (t, ms = 1600) => { await page.evaluate((x) => { const c = document.getElementById('__caption'); if (c) { c.textContent = x; c.style.display = x ? 'block' : 'none'; } }, t); if (ms) await page.waitForTimeout(ms); };
  const shot = (n) => page.screenshot({ path: path.join(OUT, `${MODE}-${n}.png`) });
  const moveClick = async (loc) => { await loc.scrollIntoViewIfNeeded(); const b = await loc.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 10 }); await page.waitForTimeout(150); await loc.click(); };
  const step = async (name, fn) => {
    try { await fn(); results.push(`✅ ${name}`); }
    catch (e) { results.push(`❌ ${name}: ${e.message.split('\n').slice(0, 3).join(' / ')}`); await shot(`fallo-${results.length}`); }
  };
  const lineSubtotal = () => page.locator('#custom-price-0').locator('xpath=ancestor::div[contains(@class,"border-grey-200")][1]').locator('p.text-lg').innerText();
  const orderTotal = async () => (await page.locator('body').innerText()).match(/\nTotal\n\$ ([\d.,]+)/)?.[1];
  const expectMoney = async (want) => {
    for (let i = 0; i < 20; i++) { const s = (await lineSubtotal()).trim(); const t = await orderTotal(); if (s === `$ ${want}` && t === want) return; await page.waitForTimeout(150); }
    throw new Error(`Subtotal "${(await lineSubtotal()).trim()}", Total "${await orderTotal()}", esperaba ${want}`);
  };
  const translatePage = () => page.evaluate(() => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = []; while (w.nextNode()) if (w.currentNode.nodeValue.trim()) nodes.push(w.currentNode);
    for (const n of nodes) {
      if (n.parentElement.closest('[translate=no],.notranslate,script,style')) continue;
      const f1 = document.createElement('font'); const f2 = document.createElement('font');
      f2.textContent = n.nodeValue; f1.appendChild(f2); n.replaceWith(f1);
    }
  });

  await step('Abre Órdenes → Crear orden (tienda sin inventario)', async () => {
    await page.goto(`${BASE}/admin/orders/create`);
    await page.getByRole('button', { name: 'Agregar producto' }).waitFor({ timeout: 30000 });
    if (MODE === 'antes') await page.evaluate(() => document.documentElement.removeAttribute('translate'));
    await caption(MODE === 'antes' ? 'ANTES: sin translate="no", con el traductor de Chrome' : 'DESPUÉS: Crear orden con "Producto adicional"');
  });

  await step('Agrega un "Producto adicional" (Otros → Producto personalizado)', async () => {
    await moveClick(page.getByRole('button', { name: 'Agregar producto' }));
    await moveClick(page.locator('#product-0'));
    await moveClick(page.getByText('Producto personalizado'));
    await page.locator('#custom-price-0').waitFor();
    await page.locator('#custom-name-0').fill('Cambio de pastillas de freno');
    await shot('1-producto-adicional');
  });

  await step('Activa el traductor de Chrome (simulado)', async () => {
    await translatePage();
    await caption('Traductor de Chrome activado (como el cliente)');
  });

  await step('Escribe el precio 25 → Subtotal y Total $ 25.00 (sin salir del campo)', async () => {
    await caption('Escribe el precio: 25', 0);
    await moveClick(page.locator('#custom-price-0'));
    await page.locator('#custom-price-0').pressSequentially('25', { delay: 180 });
    await page.waitForTimeout(500);
    await shot('2-precio-escrito');
    await expectMoney('25.00');
    await caption('Subtotal y Total suman el precio en vivo');
  });

  await step('Cambia el precio a 27 → $ 27.00', async () => {
    await caption('Cambia el precio: 27', 0);
    await page.locator('#custom-name-0').click();
    await moveClick(page.locator('#custom-price-0'));
    await page.waitForTimeout(250);
    await page.locator('#custom-price-0').pressSequentially('27', { delay: 180 });
    await page.waitForTimeout(500);
    await shot('3-precio-cambiado');
    await expectMoney('27.00');
  });

  await step('Cantidad 2 → Subtotal y Total $ 54.00', async () => {
    await caption('Cantidad 2 → precio × cantidad', 0);
    const qtyPlus = page.locator('#quantity-0').locator('xpath=ancestor::p-inputnumber').locator('button').first();
    await moveClick(qtyPlus);
    await page.waitForTimeout(500);
    await expectMoney('54.00');
    await page.getByText('Total', { exact: true }).last().scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await shot('4-total-orden');
  });

  await step('Guarda la orden con total $ 54.00', async () => {
    await page.locator('#custom-price-0').scrollIntoViewIfNeeded();
    await page.locator('input[placeholder="Juan Pérez"]').fill('Cliente de prueba');
    await caption('Guardar la orden', 0);
    await moveClick(page.getByRole('button', { name: 'Guardar' }));
    for (let i = 0; i < 40 && !posted.length; i++) await page.waitForTimeout(150);
    if (!posted.length) throw new Error('no se envió la orden');
    const o = posted[0];
    const line = (o.products || [])[0] || {};
    console.log('payload:', JSON.stringify({ total_usd: o.total_usd, total: o.total, products: o.products }));
    const total = Number(o.total_usd ?? o.total);
    if (total !== 54) throw new Error(`total guardado ${total}, esperaba 54`);
    if (line.price !== 27 || line.quantity !== 2 || line.total !== 54) throw new Error(`línea guardada ${JSON.stringify(line)}`);
    await caption('Orden guardada con total $ 54.00 ✓', 1800);
    await shot('5-guardada');
  });

  if (errors.length) results.push(`⚠️ errores de página: ${errors.slice(0, 3).join(' | ')}`);
  console.log(results.join('\n'));
  const vid = page.video();
  await context.close();
  if (vid) fs.renameSync(await vid.path(), path.join(OUT, `${MODE}-producto-adicional.webm`));
  await browser.close();
  process.exit(results.some((r) => r.startsWith('❌')) ? 1 : 0);
})();
