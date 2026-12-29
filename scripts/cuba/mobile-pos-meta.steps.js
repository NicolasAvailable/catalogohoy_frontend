// Pasos del recorrido (ver mobile-pos-meta.e2e.js).
module.exports = async ({ page, go, shot, step, noOverflow, orders, setMeta, setRate, setOrderFail, getMetaStart, sends, setSendFail, H }) => {
  const tap = async (l) => { await l.tap(); await page.waitForTimeout(500); };
  const at = (p) => new URL(page.url()).pathname === p;

  // Menú
  await go('/admin');
  await tap(page.locator('button:has(ui-icon[name="menu"]):visible').first());
  const menu = page.locator('app-mobile-more-drawer aside');
  const txt = await menu.innerText();
  step('Menú: Punto de venta e Instagram y Facebook en Canales de venta', /Canales de venta[\s\S]*Punto de venta[\s\S]*Instagram y Facebook/i.test(txt));
  step('Menú: sin Gastos y facturas ni Referidos', !/Gastos y facturas|Referidos/i.test(txt));
  await menu.locator('nav').evaluate((n) => n.scrollTo(0, 9999));
  await shot('1-menu');

  // POS: directo a vender
  await tap(menu.getByText('Punto de venta'));
  await page.waitForTimeout(1500);
  step('Punto de venta abre en la misma pantalla', at('/pos'));
  step('Carrito vacío: solo invita a buscar', !/[Ee]scane/.test(await page.locator('body').innerText()));
  await shot('2-venta-vacia'); await noOverflow('Venta vacía');
  step('Primer chip: Agregar productos', (await page.locator('.tile').first().innerText()).trim() === 'Agregar productos');
  await tap(page.locator('.tile').first());
  await shot('3-buscar'); await noOverflow('Buscar productos');
  for (const i of [0, 1, 2, 3]) { if (!(await page.locator('.ps-card').count())) await tap(page.locator('.search-field')); await tap(page.locator('.ps-card').nth(i)); }
  const bar = page.locator('.added-bar');
  step('Al agregar avisa cuántos lleva', /Correa|Filtro/.test(await bar.innerText()) && /Tienes 4 productos en el carrito/.test(await bar.innerText()), (await bar.innerText()).replace(/\n/g, ' '));
  step('Los agregados quedan marcados en la lista', (await page.locator('.ps-qty').count()) === 4);
  const look = (i) => page.locator('.ps-card').nth(i).evaluate((e) => [getComputedStyle(e).borderColor, getComputedStyle(e).boxShadow].join());
  step('Los elegidos quedan con borde azul y los demás no', (await page.locator('.ps-card.selected').count()) === 4 && (await look(0)) === (await look(3)) && (await look(0)) !== (await look(5)));
  await shot('3b-agregado'); await noOverflow('Aviso de agregado');
  await tap(bar.getByText('Seguir agregando'));
  step('Seguir agregando deja el buscador abierto con el total a la vista', (await page.locator('.ps-card').count()) > 0 && /Ver carrito \(4\)/.test(await bar.innerText()));
  const first = page.locator('.ps-card').first();
  await tap(first.getByLabel('Agregar uno')); await tap(first.locator('.ps-thumb img, .ps-body').first());
  step('El contador sube al tocar + y al tocar la tarjeta', (await first.locator('.ps-qty').innerText()) === '3', await first.locator('.ps-qty').innerText());
  await shot('3d-contador');
  for (const n of [2, 1]) { await tap(first.getByLabel('Quitar uno')); step(`− baja el contador a ${n}`, (await first.locator('.ps-qty').innerText()) === String(n)); }
  const other = page.locator('.ps-card').nth(3);
  await tap(other.getByLabel('Quitar uno'));
  step('En cero deja de estar marcado', !(await other.locator('.ps-qty').count()) && !/selected/.test(await other.getAttribute('class')));
  await tap(other);
  if (await bar.getByText('Seguir agregando').count()) await tap(bar.getByText('Seguir agregando'));
  await shot('3c-seguir'); await noOverflow('Seguir agregando');
  await tap(bar.getByText('Ir a cobrar'));
  const cust = page.locator('.customer-modal');
  step('Ir a cobrar pregunta por el cliente', await cust.getByText('Cliente de la venta').isVisible() && !(await page.locator('.ps-modal').count()) && !(await page.locator('.pay-method').count()));
  await tap(page.locator('.modal-x'));

  // La app no ofrece escanear (la web sí).
  await tap(page.locator('.search-field'));
  const inSearch = await page.locator('.ps-scan').count();
  await tap(page.locator('.ps-card').nth(4)); await tap(bar.getByText('Ir a cobrar')); await tap(page.locator('.modal-x'));
  step('Sin botón de escanear en la venta ni en el buscador', !inSearch && !(await page.locator('.scan-btn, .ps-scan, pos-scanner, ui-icon[name="scan-barcode"]').count()));
  const cobrar = page.locator('.cobrar-btn');
  const b = await cobrar.boundingBox(); const nav = await page.locator('.pos-rail').boundingBox();
  step('Cobrar siempre visible con 5 productos', b.y + b.height <= nav.y && b.y > 0, `y=${Math.round(b.y)}`);
  await shot('4-carrito'); await noOverflow('Carrito');
  for (const [n, t] of [['cliente', 'Agregar cliente'], ['descuento', 'Aplicar descuento'], ['nota', 'Agregar nota']]) {
    await tap(page.locator('.tile', { hasText: t })); await shot(`5-${n}`); await noOverflow(n);
    await tap(page.locator('.modal-x'));
  }
  // Descuento: botones de una palabra; Aplicar y Quitar actúan de una vez.
  const total = async () => (await cobrar.innerText()).trim();
  const full = await total();
  await tap(page.locator('.tile', { hasText: 'Aplicar descuento' }));
  const disc = page.locator('.modal-card .modal-actions');
  step('Descuento: botones Quitar y Aplicar', (await disc.innerText()).split(/\s+/).join(' ') === 'Quitar Aplicar', (await disc.innerText()).replace(/\s+/g, ' '));
  await tap(page.locator('.pct-chip', { hasText: '10%' }));
  await tap(disc.getByText('Aplicar'));
  step('Aplicar descuenta y cierra', (await total()) !== full && !(await disc.count()), `${full} → ${await total()}`);
  await tap(page.locator('.tile', { hasText: 'de descuento' }));
  await shot('5e-descuento-aplicado'); await noOverflow('Descuento aplicado');
  await tap(disc.getByText('Quitar'));
  step('Quitar elimina el descuento y cierra', (await total()) === full && !(await disc.count()));

  // Cliente al cobrar: opcional, existente o nuevo.
  await tap(cobrar);
  step('Lista los clientes guardados', (await cust.locator('.cust-list .cust-row').count()) === 3);
  await shot('5b-cliente-cobrar'); await noOverflow('Cliente al cobrar');
  await tap(cust.getByText('Continuar sin cliente'));
  step('Sin cliente sigue al pago', await page.locator('.pay-method').first().isVisible() && /Sin cliente/.test(await page.locator('.cobrar-customer').innerText()));
  await tap(page.locator('.cobrar-customer'));
  // Visible de verdad con el teclado abierto (la hoja reserva ese espacio abajo).
  const inView = (l) => l.evaluate((e) => {
    const m = e.closest('.modal-card'); const r = e.getBoundingClientRect(); const p = e.closest('.cust-list').getBoundingClientRect();
    return r.height > 20 && r.bottom <= p.bottom + 1 && r.bottom <= m.getBoundingClientRect().bottom - parseFloat(getComputedStyle(m).paddingBottom) + 1;
  });
  for (const [q, n] of [['maria', 'María Pérez'], ['0000', 'Taller El Pistón'], ['30111222', 'Taller El Pistón']]) {
    await cust.locator('input').fill(q); await page.waitForTimeout(200);
    const rows = cust.locator('.cust-list .cust-row');
    step(`Buscar "${q}" encuentra a ${n}`, (await rows.count()) === 1 && (await rows.innerText()).includes(n) && await inView(rows));
  }
  await cust.locator('input').fill('Carla'); await page.waitForTimeout(200);
  step('Sin coincidencias lo dice y deja crear', await cust.getByText('No encontramos clientes').isVisible() && await inView(cust.locator('.cust-empty')));
  await shot('5c-sin-coincidencias');
  await tap(cust.locator('.cust-new'));
  step('Crear cliente trae el nombre buscado', (await cust.locator('input').first().inputValue()) === 'Carla');
  await shot('5d-crear-cliente'); await noOverflow('Crear cliente');
  await tap(cust.locator('.cust-back'));
  await cust.locator('input').fill(''); await page.waitForTimeout(200);
  await tap(cust.locator('.cust-list .cust-row').first());
  step('Elegir un cliente sigue al pago con su nombre', /María Pérez/.test(await page.locator('.cobrar-customer').innerText()) && await page.locator('.pay-method').first().isVisible());
  await tap(page.locator('.pay-method').first());
  await shot('6-cobrar'); await noOverflow('Cobrar');
  await tap(page.locator('.modal-card .btn-blue.full'));
  await page.waitForTimeout(1200);
  step('Venta guardada como venta del POS', orders.length === 1 && orders[0].source === 'pos', JSON.stringify(orders[0] ?? {}).slice(0, 90));
  step('La venta queda a nombre del cliente elegido', orders[0].name === 'María Pérez' && orders[0].phone === '+584121112233' && orders[0].nit === 'V-12345678', `${orders[0].name} ${orders[0].phone}`);
  await shot('7-exito');
  const wa = page.locator('.success-actions button', { hasText: /WhatsApp|Factura enviada|Enviando/ });
  const popups = []; page.on('popup', (p) => popups.push(p.url()));
  await tap(wa); await page.getByText('Factura enviada', { exact: true }).waitFor(); await page.waitForTimeout(400);
  step('Con teléfono: la factura en PDF sale directo a ese número', sends.length === 1 && sends[0].action === 'invoice' && /\.pdf/.test(sends[0].pdfUrl) && sends[0].to === '+584121112233', JSON.stringify(sends[0]));
  step('Después de enviar no se puede mandar dos veces', await wa.isDisabled());
  await shot('7a-factura-enviada'); await noOverflow('Factura enviada');
  await tap(page.getByText('Ver recibo'));
  await page.waitForTimeout(2500);
  const opened = await page.evaluate(() => window.__native.filter((m) => m.pluginId === 'Browser'));
  step('Ver recibo abre el PDF en el navegador de la app', opened.some((m) => /pdf/i.test(m.options?.url ?? '')), opened[0]?.options?.url);
  step('Venta cobrada: el botón dice Cerrar', (await page.locator('.success-card .btn-blue.full').innerText()).trim() === 'Cerrar');
  await tap(page.locator('.success-x'));
  step('La X cierra y deja la venta lista para otra', !(await page.locator('.success-card').count()) && await page.locator('.tile').first().isVisible() && at('/pos'));

  // Otras dos ventas: con cliente nuevo y sin cliente.
  const addOne = async () => {
    await tap(page.locator('.tile').first()); await tap(page.locator('.ps-card').first());
    await tap(page.locator('.added-bar').getByText('Ir a cobrar'));
  };
  const pay = async () => { await tap(page.locator('.pay-method').first()); await tap(page.locator('.modal-card .btn-blue.full')); await page.waitForTimeout(1000); await tap(page.locator('.success-card .btn-blue.full')); };
  await addOne();
  await tap(cust.locator('.cust-new'));
  step('Sin nombre no deja continuar con el cliente', await cust.locator('.btn-blue').isDisabled() && await cust.getByText('Continuar sin cliente').isVisible());
  await cust.locator('input').first().fill('Carla Gómez');
  await cust.locator('input[type="tel"]').fill('4149998877'); await page.waitForTimeout(300);
  await tap(cust.locator('.btn-blue'));
  await shot('7b-pago-cliente-nuevo'); await noOverflow('Pago con cliente');
  await pay();
  step('Venta con cliente nuevo', orders[1]?.name === 'Carla Gómez' && /4149998877$/.test((orders[1]?.phone ?? '').replace(/\D/g, '')), `${orders[1]?.name} ${orders[1]?.phone}`);
  await addOne();
  step('La venta siguiente arranca sin cliente', await cust.getByText('Continuar sin cliente').isVisible());
  await tap(cust.getByText('Continuar sin cliente'));
  await tap(page.locator('.pay-method').first()); await tap(page.locator('.modal-card .btn-blue.full')); await page.waitForTimeout(1000);
  await tap(wa);
  const ask = page.locator('.send-phone-modal'); const sendBtn = ask.locator('.btn-blue');
  step('Sin teléfono: lo pide con selector de país', await ask.locator('p-select').isVisible() && /\+58/.test(await ask.innerText()) && await sendBtn.isDisabled());
  await shot('7e-pedir-telefono'); await noOverflow('Pedir teléfono');
  await tap(ask.locator('p-select')); await shot('7f-paises');
  await tap(page.locator('.ui-phone__panel').getByText('Colombia'));
  await ask.locator('input[type="tel"]').fill('300'); await page.waitForTimeout(200);
  step('Teléfono incompleto no deja enviar', await sendBtn.isDisabled());
  await ask.locator('input[type="tel"]').fill('3001234567'); await page.waitForTimeout(200);
  await shot('7g-telefono-listo');
  setSendFail('falla'); await tap(sendBtn); await page.waitForTimeout(2500);
  step('Si WhatsApp falla lo dice y deja reintentar', await page.getByText('No se pudo enviar el mensaje').first().isVisible() && await wa.isEnabled() && sends.length === 1);
  setSendFail(null); await tap(wa); await page.getByText('Factura enviada', { exact: true }).waitFor();
  step('La factura va al teléfono escrito, con el país elegido', sends.length === 2 && sends[1].to === '+573001234567', sends[1]?.to);
  step('Sin nombre el saludo dice "Cliente", no "Venta"', orders[2].name === 'Cliente');
  step('Nunca abre WhatsApp para escribir a mano', !popups.length && !(await page.evaluate(() => window.__native.some((m) => /wa\.me|whatsapp/.test(m.options?.url ?? '')))));
  await tap(page.locator('.success-card .btn-blue.full'));
  step('Venta sin cliente', orders[2]?.source === 'pos', `${orders[2]?.name}`);

  // Tasa personalizada activa y sin valor: cobra con la del BCV y lo avisa.
  setRate({ exchange_rate_type: 'custom', custom_rate: null });
  await go('/pos');
  await addOne();
  await tap(cust.getByText('Continuar sin cliente'));
  step('Tasa personalizada vacía: avisa que usa la del BCV', await page.getByText('Tu tasa personalizada no tiene valor').isVisible());
  await shot('7c-tasa-vacia'); await noOverflow('Tasa vacía');
  setOrderFail(true);
  await tap(page.locator('.modal-card .btn-blue.full')); await page.waitForTimeout(600);
  const toastTxt = (await page.locator('[data-sonner-toast]').first().innerText()).trim();
  step('Si el cobro falla, el aviso dice por qué', /Falla de prueba del servidor/.test(toastTxt), toastTxt);
  await shot('7d-aviso-error');
  setOrderFail(false);
  await pay();
  step('Tasa personalizada vacía: la venta se cobra', orders[3]?.total_bs === orders[3]?.total_usd * 300, `Bs ${orders[3]?.total_bs}`);
  setRate({});

  // Secciones
  orders.push({ id: 900, tenant_id: 1, name: 'Devolución #100', status: 'completed', source: 'pos', products: [], total_usd: -5, total_bs: 0, created_at: new Date().toISOString() });
  for (const [n, l] of [['ventas', 'Ventas'], ['caja', 'Caja'], ['estadisticas', 'Estadísticas']]) {
    await tap(page.locator('.rail-item:visible', { hasText: new RegExp(`^\\s*${l}\\s*$`) })); await page.waitForTimeout(700);
    await shot(`8-${n}`); await noOverflow(l);
  }
  // Historial: la factura se puede enviar desde cada venta.
  await tap(page.locator('.rail-item:visible', { hasText: /^\s*Ventas\s*$/ })); await page.waitForTimeout(700);
  const sale = (n) => page.locator('.sale', { hasText: n }).first();
  const hist = page.locator('pos-send-invoice > button');
  await tap(sale('María Pérez'));
  step('Detalle de una venta: botón de enviar por WhatsApp', (await hist.innerText()).trim() === 'Enviar por WhatsApp');
  await hist.scrollIntoViewIfNeeded(); await shot('8b-detalle-venta'); await noOverflow('Detalle de venta');
  let had = sends.length;
  await tap(hist); await page.getByText('Factura enviada', { exact: true }).waitFor();
  step('Desde el historial la factura va al número del cliente', sends.length === had + 1 && sends.at(-1).to === '+584121112233' && /\.pdf/.test(sends.at(-1).pdfUrl), sends.at(-1)?.to);
  await shot('8c-detalle-enviada');
  await tap(page.locator('.back')); await tap(sale('Venta en tienda')); await tap(hist);
  step('Historial sin teléfono: lo pide con selector de país', await ask.locator('p-select').isVisible() && await sendBtn.isDisabled());
  await ask.locator('input[type="tel"]').fill('4241234567'); await ask.locator('input[type="text"]').fill('Luis Mora'); await page.waitForTimeout(200);
  await shot('8d-detalle-telefono'); await noOverflow('Teléfono desde el historial');
  had = sends.length;
  await tap(sendBtn); await page.getByText('Factura enviada', { exact: true }).waitFor();
  step('Guarda teléfono y nombre en la venta y la envía', sends.length === had + 1 && sends.at(-1).to === '+584241234567' && /Luis Mora/.test(await page.locator('.info').innerText()) && /4241234567/.test(await page.locator('.info').innerText()));
  await tap(page.locator('.back')); await tap(sale('Devolución'));
  step('Una devolución no ofrece enviar factura', !(await hist.count()));
  await tap(page.locator('.back'));
  await tap(page.locator('.rail-more')); await shot('9-mas');
  for (const n of ['Movimientos', 'Devoluciones', 'Configuración']) {
    if (!(await page.locator('.more-sheet').count())) await tap(page.locator('.rail-more'));
    await tap(page.locator('.more-row', { hasText: n })); await page.waitForTimeout(700);
    step(`Más → ${n}`, (await page.locator('.tb-title').innerText()) === n);
    await shot(`9-${n}`); await noOverflow(n);
  }
  await tap(page.locator('.tb-back')); await page.waitForTimeout(1000);
  step('Volver sale al panel', at('/admin'));

  // Meta
  await go('/admin/meta'); await shot('10-meta'); await noOverflow('Meta');
  await tap(page.getByText('Conectar con Meta')); await page.waitForTimeout(800);
  const br = () => page.evaluate(() => window.__native.filter((m) => m.pluginId === 'Browser').map((m) => [m.methodName, m.options?.url]));
  step('Meta se abre dentro de la app', (await br()).some(([m, u]) => m === 'open' && /facebook/.test(u)) && at('/admin/meta'));
  // Cerrar el navegador sin conectar deja la pantalla lista para reintentar.
  await page.evaluate(() => window.__cb.browserFinished({})); await page.waitForTimeout(600);
  step('Cerrar Meta sin conectar permite reintentar', await page.getByRole('button', { name: 'Conectar con Meta' }).isEnabled());
  await tap(page.getByText('Conectar con Meta')); await page.waitForTimeout(500);
  step('Meta recibe una dirección de vuelta https', /^https:/.test(getMetaStart()?.returnUrl ?? ''), getMetaStart()?.returnUrl);
  setMeta({ connected: true, business_id: '1', business_name: 'Repuestos Demo C.A.', catalog_id: '99', businesses: [{ id: '1', name: 'Repuestos Demo C.A.' }, { id: '2', name: 'Otro' }] });
  await page.getByText('Desconectar').waitFor({ timeout: 8000 }); await page.waitForTimeout(1200);
  step('Al conectar se cierra el navegador solo', (await br()).some(([m]) => m === 'close'));
  await shot('11-meta-conectado'); await noOverflow('Meta conectado');
};
