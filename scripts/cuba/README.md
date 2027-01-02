# Cuba — pruebas locales con evidencia

Probar una feature del admin en local **sin tocar producción**: el dev server corre normal y
Playwright intercepta todas las llamadas a Supabase (`mock.js`) con una sesión falsa de dueño
("Tienda Demo", tenant 1, moneda USD + Bs). Cada paso queda con ✅/❌ y capturas.

```bash
npx jest -c libs/catalogohoy/<lib>/jest.config.ts   # unitarias de la lib tocada
npx nx build catalogohoy                            # compila
npx nx serve catalogohoy --port 4200                # en segundo plano
# En el contenedor cloud hay que pasar el Chromium preinstalado:
CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-shots node scripts/cuba/expenses.e2e.js
CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-shots node scripts/cuba/orders-metrics.e2e.js
CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-shots node scripts/cuba/bulk-edit.e2e.js
# Comprar dominio (PR #165): video + capturas, edge `domains` y pago simulados
CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-domains node scripts/cuba/domains-demo.e2e.js
# Export de productos (CAT-114) con los productos reales de la cuenta demo (tenant 1997),
# bajados de prod en solo lectura a un JSON (ver cabecera del script):
PRODUCTS_JSON=/tmp/demo-products.json CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-shots node scripts/cuba/products-export.e2e.js
# Botones de la fila de productos en teléfono (CAT-133): solo lápiz y ⋯
PRODUCTS_JSON=/tmp/demo-products.json CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-shots node scripts/cuba/products-mobile-actions.e2e.js
# Editor de imágenes del chat (CAT-208): pegar captura → recortar/rotar/dibujar/texto → enviar. Video + capturas
CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-chat-editor node scripts/cuba/chat-image-editor.e2e.js
# Crear orden con "Producto adicional" (sin inventario): precio escrito y con +/- suma en vivo, con traductor de Chrome simulado. MODE=antes muestra el bug
CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-shots node scripts/cuba/order-custom-product-total.e2e.js
# Producto adicional con costo de producción (Arriaga Cars): se guarda en la línea y Métricas lo descuenta de la ganancia
CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-shots node scripts/cuba/order-custom-product-cost.e2e.js
# Descuento en la orden (CAT-228, Vania): sale de la ganancia, no del costo. MODE=antes sobre main muestra el bug
CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-shots node scripts/cuba/order-discount-profit.e2e.js
# Agotados en Crear/Editar orden (Motofox): se ven con "Agotado" pero no se pueden elegir (productos y variantes). MODE=antes sobre main muestra el bug
CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-agotados node scripts/cuba/order-out-of-stock.e2e.js
# Registro de clientes (CAT-239): paso a paso de 3 pantallas → "Activar registro" (Clientes y Editar catálogo), luego solo el switch; vista previa con la tienda demo Motorhub (solo lectura)
CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-signup node scripts/cuba/customer-signup-settings.e2e.js
# Onboarding paso 4 "¿Cómo nos conociste?" (CAT-122)
CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-shots node scripts/cuba/onboarding-source.e2e.js
# Peso del catálogo (Evania): xlsx/jsPDF no bajan al inicio y QR, recibo y Excel de órdenes siguen funcionando. Contra el build de producción servido en BASE
BASE=http://localhost:8081 CHROME_PATH=/opt/pw-browsers/chromium OUT=/tmp/cuba-shots node scripts/cuba/lazy-exports.e2e.js
# Apertura del catálogo: datos adelantados desde index.html, precio siempre fresco y respuestas perdidas que se reintentan. Tiendas reales en solo lectura
PORT=8082 STORES=evania,ale-phone-tech OUT=/tmp/cuba-shots node scripts/cuba/early-data.e2e.js
```

- `mock.js`: `setupMock(page, { log, routes })`. Con `log: true` imprime cada request para
  descubrir qué endpoints usa la pantalla; lo que no está mockeado responde `[]` / `null`.
  Agrega los de tu feature en `routes` (o un handler en memoria como `tenant_expenses`).
- `<feature>.e2e.js`: un script por feature, con `step()` por cada paso del usuario.
- Trampas: los `p-dialog` de PrimeNG se renderizan en `body` (no dentro de `ui-dialog`); usa
  `locale: 'es-ES'` en el contexto (si no, el admin sale en inglés); preferir `data-testid`
  a selectores de layout.
- Gráficas ApexCharts: espera una barra con `:not([val="0"])` (las de valor 0 no son visibles) y
  mueve el mouse con `page.mouse.move` al centro de la barra para que salga el tooltip; espera
  ~1 s tras cambiar de mes/periodo porque la gráfica se vuelve a dibujar.

- **Datos de la cuenta demo** (demo@catalogohoy.com → AutoRepuestos Rodriguez, tenant 1997): el
  contenedor cloud no llega a Supabase, así que no se puede hacer login real. Se leen sus filas de
  prod en solo lectura (Supabase MCP `execute_sql`) a un JSON y el mock las sirve. Nunca escribir
  en prod desde una prueba.
- **Descargas**: `acceptDownloads: true` en el contexto + `page.waitForEvent('download')`, y leer el
  archivo con `xlsx` para verificar el contenido real, no solo el toast.
