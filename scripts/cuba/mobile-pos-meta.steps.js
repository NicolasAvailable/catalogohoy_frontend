// Pasos del recorrido (ver mobile-pos-meta.e2e.js).
module.exports = async ({ page, go, shot, step, noOverflow, orders, setMeta, setRate, setOrderFail, getMetaStart, H }) => {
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
  await shot('2-venta-vacia'); await noOverflow('Venta vacía');
  step('Primer chip: Agregar productos', (await page.locator('.tile').first().innerText()).trim() === 'Agregar productos');
  await tap(page.locator('.tile').first());
  await shot('3-buscar'); await noOverflow('Buscar productos');
  for (const i of [0, 1, 2, 3]) { if (!(await page.locator('.ps-card').count())) await tap(page.locator('.search-field')); await tap(page.locator('.ps-card').nth(i)); }
  const bar = page.locator('.added-bar');
  step('Al agregar avisa cuántos lleva', /Correa|Filtro/.test(await bar.innerText()) && /Tienes 4 productos en el carrito/.test(await bar.innerText()), (await bar.innerText()).replace(/\n/g, ' '));
  step('Los agregados quedan marcados en la lista', (await page.locator('.ps-qty').count()) === 4);
  await shot('3b-agregado'); await noOverflow('Aviso de agregado');
  await tap(bar.getByText('Seguir agregando'));
  step('Seguir agregando deja el buscador abierto con el total a la vista', (await page.locator('.ps-card').count()) > 0 && /Ver carrito \(4\)/.test(await bar.innerText()));
  await shot('3c-seguir'); await noOverflow('Seguir agregando');
  await tap(bar.getByText('Ir a cobrar'));
  const cust = page.locator('.customer-modal');
  step('Ir a cobrar pregunta por el cliente', await cust.getByText('Cliente de la venta').isVisible() && !(await page.locator('.ps-modal').count()) && !(await page.locator('.pay-method').count()));
  await tap(page.locator('.modal-x'));

  // Escáner del iPhone: lee, avisa, permite escanear otro; cancelar y sin permiso.
  const scanWith = (v) => page.evaluate((x) => (window.__scan = x), v);
  await scanWith('SKU-5'); await tap(page.locator('.scan-btn'));
  const modal = page.locator('.added-modal');
  step('Escanear usa el lector del iPhone y agrega el producto', /Batería[\s\S]*Tienes 5 productos/.test(await modal.innerText()));
  await shot('3d-escaneado'); await noOverflow('Producto escaneado');
  await scanWith('OS-PLUG-BARC-0006'); await tap(modal.getByText('Escanear otro'));
  step('Cancelar el lector vuelve a la venta', !(await page.locator('pos-scanner').count()) && !(await modal.count()));
  await scanWith('OS-PLUG-BARC-0007'); await tap(page.locator('.scan-btn'));
  step('Sin permiso de cámara ofrece Ajustes y escribir el código', await page.getByText('Abrir Ajustes').isVisible() && await page.locator('.scanner-manual input').isVisible());
  await shot('3e-sin-permiso'); await noOverflow('Sin permiso');
  await tap(page.locator('.scanner-close'));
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
  await tap(page.getByText('Ver recibo'));
  await page.waitForTimeout(2500);
  const opened = await page.evaluate(() => window.__native.filter((m) => m.pluginId === 'Browser'));
  step('Ver recibo abre el PDF en el navegador de la app', opened.some((m) => /pdf/i.test(m.options?.url ?? '')), opened[0]?.options?.url);
  await tap(page.getByText('Nueva venta'));

  // Otras dos ventas: con cliente nuevo y sin cliente.
  const addOne = async () => {
    await tap(page.locator('.tile').first()); await tap(page.locator('.ps-card').first());
    await tap(page.locator('.added-bar').getByText('Ir a cobrar'));
  };
  const pay = async () => { await tap(page.locator('.pay-method').first()); await tap(page.locator('.modal-card .btn-blue.full')); await page.waitForTimeout(1000); await tap(page.getByText('Nueva venta')); };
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
  await pay();
  step('Venta sin cliente', orders[2]?.name === 'Venta en tienda' && !orders[2]?.phone, `${orders[2]?.name}`);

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
  for (const [n, l] of [['ventas', 'Ventas'], ['caja', 'Caja'], ['estadisticas', 'Estadísticas']]) {
    await tap(page.locator('.rail-item:visible', { hasText: new RegExp(`^\\s*${l}\\s*$`) })); await page.waitForTimeout(700);
    await shot(`8-${n}`); await noOverflow(l);
  }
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
