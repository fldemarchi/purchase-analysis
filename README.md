# Analizador de compra de departamento en Miami

App web local (single-page, sin backend) para analizar la compra de un departamento en
Miami como inversión, con compra a través de una LLC de Florida y la opción de combinar uso
personal y alquiler. Compara en paralelo dos estrategias
mutuamente excluyentes — **Escenario A (short-term rental con uso personal)** y
**Escenario B (long-term rental sin uso personal)** — y te dice cuál conviene y por qué.

Todo corre en el navegador. Los datos de propiedades y los supuestos financieros se
guardan en `localStorage`. No hay servidor, no hay base de datos.

## Correr la app

```bash
npm install
npm run dev
```

Abre en `http://localhost:5173`.

Otros comandos:

```bash
npm run test          # corre los tests unitarios (vitest)
npm run test:watch    # tests en modo watch
npm run build          # build de producción
npm run schema:export  # regenera schema/property.json desde src/lib/schema.ts
```

## Datos de ejemplo

- [`sample-data/sample-properties.csv`](sample-data/sample-properties.csv) — 6 propiedades
  ficticias con nombres de columna estilo Zillow/Redfin (para probar el mapeo de columnas).
- [`sample-data/sample-properties.json`](sample-data/sample-properties.json) — las mismas
  6 propiedades en el esquema interno, para probar el import por JSON pegado.

Ningún dato de estos archivos es real: son valores inventados para poder probar la app
de punta a punta (import → listado → detalle → comparador → sensibilidad).

## Cómo cargar propiedades

La pantalla "Agregar propiedad" acepta tres formatos y detecta automáticamente cuál es:

1. **CSV** (pegado o drag & drop de un archivo `.csv`): se muestra un paso de mapeo de
   columnas editable, con auto-detección por nombre de columna (inglés/español,
   Zillow/Redfin/Realtor.com y variantes genéricas).
2. **JSON pegado** (objeto único o array): se valida campo por campo contra el esquema
   (`src/lib/schema.ts` / `schema/property.json`). Un campo inválido no rechaza el resto
   del objeto — se marca en rojo y queda editable.
3. **Texto libre** copiado de un listing: se manda a la API de Anthropic
   (`claude-sonnet-4-6`) pidiendo *solo* un JSON con el esquema interno. Requiere que
   cargues tu propia API key (se guarda en `localStorage`, nunca se hardcodea ni se manda
   a otro lado).

En los tres casos, antes de guardar se muestra un formulario editable por propiedad con
color por procedencia del dato:

- 🔴 **rojo** — falta (`null`)
- 🟡 **amarillo** — inferido (extraído por el LLM de texto libre)
- 🟢 **verde** — editado a mano por vos
- ⚪ **gris** — viene de la fuente (CSV/JSON tal cual)

La app **nunca inventa ni estima** un valor faltante — todo lo que no está se guarda como
`null` y se completa a mano.

Deduplicación: al guardar, se busca una propiedad existente por `url` normalizada o por
`direccion` normalizada (minúsculas, sin acentos/puntuación, sin "apt/unit/suite"). Si hay
match, se ofrece actualizar en vez de duplicar.

Export: desde el Listado, "Exportar CSV" / "Exportar JSON" bajan todas las propiedades en
el mismo esquema que acepta el importador (round-trip completo, tests en
`src/lib/exportData.test.ts`).

## Backup y restauración completa

Como todo vive en `localStorage` del navegador, no hay servidor: si se borra el storage
(cambio de navegador, "borrar datos de navegación", modo incógnito, etc.) se pierde todo.
"Exportar CSV/JSON" solo cubre las propiedades — los **Supuestos** globales editados y los
**overrides por propiedad** no son datos tabulares y no entran en un CSV, así que desde el
Listado hay dos botones más:

- **"Backup completo"** descarga un único JSON con propiedades + supuestos globales +
  overrides por propiedad + metadata de campos (todo lo que hay en localStorage, salvo la
  Anthropic API key, que nunca se exporta).
- **"Restaurar backup"** sube ese JSON y **reemplaza** todos los datos actuales de la app
  (pide confirmación antes, porque es destructivo). Las propiedades se revalidan contra el
  esquema al restaurar — una fila corrupta se descarta y se avisa cuántas, sin tirar el
  resto del backup. Los supuestos se mergean profundamente contra los defaults actuales, así
  que un backup viejo (de antes de agregarse un campo nuevo) sigue restaurando bien.

Conviene bajar un "Backup completo" de vez en cuando, sobre todo antes de limpiar el
navegador o cambiar de máquina. Lógica en `src/lib/backup.ts`, tests en
`src/lib/backup.test.ts`.

## Estructura del código

```
src/lib/
  schema.ts        Esquema de Property (zod) + validación campo a campo + normalización
  finance.ts        Fórmulas financieras puras (PMT, NOI, DSCR, IRR, break-even, FIRPTA...)
  assumptions.ts     Supuestos globales editables + merge/diff con overrides por propiedad
  scenarios.ts       Motor de escenarios: arma A y B a partir de Property + Assumptions,
                     compara, proyecta 5/10 años, calcula venta/IRR/equity múltiple
  parseCsv.ts        PapaParse + mapeo de columnas + coerción de tipos
  parseText.ts       Llamada a la Anthropic API para texto libre de listings
  detectFormat.ts    Heurística CSV / JSON / texto
  dedupe.ts          Búsqueda de duplicados por url/dirección normalizada
  storage.ts         Persistencia en localStorage
  exportData.ts      Export a CSV/JSON (mismo esquema que el import)
  format.ts          Formato de moneda/porcentaje/fecha
  fieldMeta.ts        Metadata de UI por campo (labels, tipo de input, grupo)

src/components/     Pantallas y componentes de UI (React + Tailwind + Recharts)
src/state/AppState.tsx   Estado global (propiedades, supuestos, overrides) vía Context
scripts/export-schema.mts  Genera schema/property.json desde src/lib/schema.ts
schema/property.json        JSON Schema versionado del esquema de propiedad
```

`lib/finance.ts` y `lib/scenarios.ts` tienen tests unitarios (`*.test.ts`) para las
fórmulas clave: PMT, NOI, cash-on-cash, cap rate, DSCR, GRM, break-even (A y B), IRR/NPV,
FIRPTA, depreciación, y la lógica de viabilidad/veredicto de escenarios.

## Modelo financiero

### Financiamiento (foreign national loan vía LLC)

- **Loan amount** = precio × (1 − down payment %)
- **PMT (cuota mensual)**: fórmula estándar de anualidad,
  `PMT = P·r / (1 − (1+r)^-n)` con `r` = tasa mensual, `n` = plazo en meses.
- **PITI mensual** = PI + impuestos anuales/12 + seguros anuales/12 + HOA mensual.
- **Cash to close** = down payment + closing costs (%) + title + appraisal + legales +
  armado LLC + reservas del lender (meses de PITI) + amoblado inicial (solo Escenario A).
- **DSCR** = renta bruta / **PITIA** (Principal+Interés+Taxes+Insurance+Association/HOA)
  anual — el DSCR "de calificación" tal como lo calcula la mayoría de los programas de
  DSCR loan para inversores. **No es el mismo NOI completo** que usa la app para cash
  flow/cap rate/cash-on-cash: el lender no descuenta vacancy, management, mantenimiento,
  reserva SIRS ni costos de LLC — esos afectan tu bolsillo real (por eso siguen en el NOI y
  el cash flow), pero no le importan al banco para aprobarte el préstamo. Por construcción,
  el DSCR de calificación es siempre ≥ al DSCR "económico" (NOI/servicio de deuda) que se
  obtendría restando todo. Alerta visual si < umbral configurable (default 1.20, el mínimo
  habitual de estos préstamos).

### Compra 100% cash (Detalle → "Comprar con préstamo vs. comprar cash")

Para cada propiedad se calcula también la compra sin préstamo, para STR y LTR, y se compara
lado a lado con la compra financiada:

- **Cash to close (cash)** = precio + closing costs cash (% propio, default 1%) + title +
  legales + armado LLC + amoblado (STR) + assessment pendiente. **No incluye** appraisal,
  reservas exigidas por el lender ni los cargos del préstamo que van dentro del closing %
  financiado (puntos, doc stamps/intangible tax del préstamo, póliza del lender).
- Impuestos, seguro, HOA y mantenimiento de la LLC son iguales: el **NOI no cambia**; sin
  deuda, **cash flow = NOI**. El DSCR no aplica (no hay lender).
- El detalle muestra el desglose línea por línea del cash to close de las cuatro opciones y
  los **costos extra** (todo lo que se paga además del precio/down) en $ y como % del precio.
- **¿Conviene financiar?** Se compara el **valor presente neto** (VPN) de ambas formas al
  *costo de oportunidad del capital* (default 5%): inversión inicial, cash flows anuales y
  neto de venta al año 5/10. Financiar libera capital que se supone invertido a esa tasa.
  La conclusión es la misma para STR y LTR (los flujos del préstamo no dependen del tipo
  de alquiler). Se avisa además si hay **apalancamiento negativo** (cap rate < tasa del
  préstamo).
- Los tres supuestos son editables (global o por propiedad). El comparador también suma filas
  de la opción cash.

### ¿Cuánto préstamo pedir? (Detalle → tabla de niveles de préstamo)

La misma propiedad se calcula con varios down payments: desde el **mínimo que acepta el lender**
(supuesto editable, default 25%) pasando por 30/35/40/50/60/75% y el down payment actual, hasta
**100% cash**. Hay un selector STR/LTR. Para cada nivel se muestra el préstamo, la cuota P&I, el cash para
cerrar (con closing costs y costos del lender), los costos extra, el cash flow mensual, el cash-on-cash, el DSCR
del lender, el VPN al costo de oportunidad para cada año de salida y el IRR.

Un nivel es **viable** si el DSCR alcanza el mínimo del lender y el cash flow no es negativo. El **mejor
nivel** (★) es el viable con mayor VPN al horizonte más largo. Como el VPN es casi lineal en el
monto prestado, el óptimo suele ser un extremo: el máximo préstamo viable o cash.

### Plan de ahorro (pestaña "Plan de ahorro")

Para planificar una compra 100% cash:

- **Meta** = cash to close de una compra cash (precio + closing cash % + title + legales + LLC +
  amoblado si es STR) + **colchón** de N meses de costos fijos (HOA + property tax + seguro + LLC).
- La meta **se mueve**: el precio sube con la apreciación mientras ahorrás. El ahorro crece con el
  aporte mensual + el rendimiento. El resultado es el primer mes en que el ahorro alcanza la meta.
- También muestra el **ahorro mensual necesario** para comprar en 1, 2, 3 o 5 años, escenarios
  conservador, base y optimista, y el **precio máximo** que se puede comprar cash hoy.
- **Import del banco**: se sube un CSV de movimientos bancarios (detecta el formato de Mercury, o columnas
  genéricas fecha/descripción/monto).
  Las transferencias entre cuentas propias y el pago de la tarjeta se excluyen, para que nada se
  cuente dos veces. Los brokers cuentan como ahorro, y cada contraparte se puede reclasificar.
  Se calcula el ahorro neto mensual (promedio, mediana y peor mes) de los últimos 3, 6 o 12 meses.
- Los movimientos del banco **no se guardan**: se procesan en memoria. Solo se guardan los
  parámetros del plan en `localStorage`. Los CSV `*transactions*.csv` están en `.gitignore`.

### ¿Comprar ya con préstamo o esperar y comprar cash? (Plan de ahorro)

Simulación mes a mes del **patrimonio**, que se calcula como ahorro líquido + (valor del depto × (1 − costos de venta) −
saldo del préstamo). Se comparan cuatro estrategias con los parámetros del plan de ahorro:

1. **Préstamo apenas alcance**: compra cuando el ahorro cubre el cash to close financiado + max(reservas
   del lender, colchón).
2. **Préstamo + precancelar**: igual que la anterior, pero todo el ahorro mensual y el cash flow del depto van a
   bajar el préstamo.
3. **Esperar y comprar cash**: compra cuando el ahorro cubre el cash to close cash + el colchón.
4. **No comprar**: referencia (el ahorro rinde a la tasa del plan).

Mientras se espera, el precio sube con la suba de precios del plan y la renta, el ADR y el HOA con el crecimiento de renta.
Al comprar se usa el mismo motor de escenarios (NOI, DSCR, cash to close). Se puede usar una propiedad del
listado (STR o LTR) o un depto genérico (precio objetivo, HOA y renta LTR del plan). La mejor estrategia
es la de mayor patrimonio al horizonte entre las que el lender aprobaría. No incluye impuestos sobre la renta.

### Egresos operativos

- **Property tax** = precio × tasa (default 2.0%, sin homestead exemption, sin cap de
  Save Our Homes — reevaluado al precio de compra).
- **Seguro**: si el listing trae `seguro_estimado`, se usa ese total prorrateado en HO-6 /
  wind / flood según las proporciones de los % globales (queda marcado "inferido"). Si no,
  se estima 100% desde los defaults (% del precio para HO-6/wind, flat para flood).
- **Reserva SIRS/special assessments**: default $/año editable (ley de condominios de
  Florida post-Surfside), ajustado automáticamente según `reservas_hoa_estado` de la
  propiedad: ×0.5 si es `saludable` (ej. listing dice "reserves fully funded" / "milestone
  inspection complete"), ×2 si es `insuficiente`, sin ajuste si es `desconocido` o falta el
  dato. Los dos multiplicadores son editables en Supuestos.
- **Assessment pendiente** (`assessment_pendiente`): si el listing ya tiene un special
  assessment aprobado/pendiente, se suma completo al **cash to close** (supuesto
  conservador: se asume a cargo del comprador salvo que se negocie lo contrario en la
  oferta). No afecta el NOI recurrente, es un costo de una sola vez al cerrar.
- **Mantenimiento general**: % del ingreso bruto efectivo.
- **CapEx amoblado (solo A)**: % anual sobre el costo de amoblado inicial.

### Escenario A — STR con uso personal

- Modelo **mes a mes** (no un promedio anual): cada mes tiene su propia ocupación % y
  multiplicador de ADR (estacionalidad editable), y sus propios días de uso personal
  (tabla de 12 meses editable).
- `noches disponibles = días del mes − días de uso personal`
- `noches ocupadas = noches disponibles × ocupación %`
- `ADR del mes = ADR base de la propiedad × multiplicador estacional`
- `ingreso del mes = noches ocupadas × ADR del mes`
- Cleaning fee se modela como ingreso Y costo (pass-through) para que la línea sea visible
  aunque el efecto neto en caja sea ~0.
- Impuestos de alojamiento = renta STR × (sales tax estatal + surtax condado + tourist
  development tax), tres líneas editables por separado.
- **Viabilidad**: si `min_dias_alquiler` (del reglamento del condominio) es mayor a la
  estadía promedio asumida, el escenario se marca **inviable** y se muestra ANTES que
  cualquier número (banner rojo en el Detalle, columna "LTR (STR inviable)" en el Listado,
  y el veredicto A-vs-B pasa a recomendar LTR directamente sin comparar cifras).
- **Estado legal STR** (`str_permitido`): la app nunca asume que el STR es legal. Si es
  `prohibido`, `restringido` o `desconocido`, se muestra un warning destacado.
- **Break-even occupancy** ≈ costos fijos anuales (HOA + impuestos + seguros + servicios +
  LLC + SIRS + capex + licencia + servicio de deuda) / (365 × ADR blended × % de ingreso
  neto tras fees/impuestos/mantenimiento).

### Escenario B — LTR sin uso personal

- Renta mensual: `renta_ltr_mercado` del listing, o `rent_zestimate` como fallback.
- `EGI = renta anual bruta × (1 − vacancy %)`
- Egresos: management (%), mantenimiento general (%), rotación de inquilino ($ anual),
  HOA, impuestos, seguros, LLC, SIRS. Sin amoblado, sin cleaning, sin impuestos de
  alojamiento, sin licencia STR.
- **Break-even rent** = (costos fijos anuales + servicio de deuda) / (12 × (1 − vacancy%) ×
  (1 − management% − mantenimiento%)).

### Comparación A vs B

1. **Valor imputado de las vacaciones** = para cada mes, días de uso personal × ADR
   estacional de ese mes (o un valor fijo custom, editable). Se muestra como línea
   separada, nunca mezclada con el ingreso operativo.
2. Tres cifras por propiedad: **Cash flow A (caja)**, **Cash flow A + valor imputado**,
   **Cash flow B**.
3. **Veredicto**: quién gana en caja y quién en valor total, con la brecha en $/año y el
   ADR implícito de "a partir de qué valor por noche" cambia el resultado.
4. **Punto de indiferencia**: búsqueda sobre cuántas noches personales podés usar (a la
   tarifa ADR blended) antes de que el valor total de A caiga por debajo de B. Se calcula
   con `personalUseIndifferenceNights` en `finance.ts` (búsqueda lineal sobre
   `cashFlowA(nights) + nights·imputedValue >= cashFlowB`).
5. **Riesgo regulatorio**: si el STR se prohíbe, el downside case de A es directamente el
   cash flow de B (LLC ya con amoblado hundido).
6. **Umbral fiscal informativo**: si el uso personal supera 14 días/año o el 10% de las
   noches alquiladas, se muestra un warning sobre el cambio de tratamiento de deducciones
   (indicativo, no asesoramiento fiscal).

### Proyección y venta

- **Apreciación** compuesta anual sobre el precio de compra.
- **Amortización**: tabla mes a mes completa (`amortizationSchedule`), de la que se deriva
  saldo, capital acumulado e interés acumulado a N años.
- **Equity** = valor proyectado − saldo del préstamo.
- **Venta**: costos de venta (% default 7%) + retención **FIRPTA** (15% default, sobre el
  precio BRUTO de venta, no la ganancia) → equity neto.
- **IRR / equity múltiple**: cashflows = [−cash inicial, cash flow año 1, ..., cash flow
  año N + proceeds netos de venta], calculado con y sin FIRPTA, vía bisección sobre NPV
  (`irr()` en `finance.ts`).
- **Depreciación** informativa: (precio × (1 − % terreno)) / 27.5 años.

## Supuestos por defecto (`src/lib/assumptions.ts`)

Todos están marcados `// SUPUESTO – verificar` en el código y son editables desde el panel
"Supuestos" (global) o desde el Detalle de cada propiedad (override, con diff automático
contra el global — lo que no toques sigue el default global si cambia después).

| Grupo | Campo | Default |
|---|---|---|
| Financiamiento | Down payment | 35% |
| | Tasa de interés | 7.5% |
| | Plazo | 30 años, fijo |
| | Closing costs | 3% |
| | Title / Appraisal / Legales | $1,500 / $650 / $3,000 |
| | Armado LLC / mantenimiento anual | $500 / $550 |
| | Reservas exigidas | 6 meses PITI |
| | DSCR mínimo (alerta) | 1.20 |
| | Closing costs si se compra cash | 1% |
| | Costo de oportunidad del capital | 5% |
| | Down payment mínimo del lender | 25% |
| Impuestos/seguros | Property tax | 2.0% (sin homestead) |
| | Seguro HO-6 / wind (% precio) | 0.4% / 0.6% |
| | Seguro flood (flat) | $1,200/año |
| Operativo | Servicios | $150/mes |
| | Mantenimiento general | 5% del ingreso bruto |
| | Reserva SIRS (default) | $1,500/año |
| | Multiplicador SIRS si reservas saludables | ×0.5 |
| | Multiplicador SIRS si reservas insuficientes | ×2 |
| | CapEx amoblado | 10% anual del amoblado |
| Escenario A | Uso personal | 21 días/año (repartidos mar/jul/dic) |
| | Estadía promedio | 4 noches |
| | Cleaning fee | $150 |
| | Fee plataforma / management STR | 3% / 20% |
| | Amoblado inicial | $15,000 |
| | Sales tax / surtax / tourist tax | 6% / 1% / 6% |
| | Licencia STR | $500/año |
| Escenario B | Aumento anual renta | 3% |
| | Vacancy | 6% |
| | Management LTR | 9% |
| | Rotación inquilino | $500 |
| Proyección | Apreciación anual | 3% |
| | Costos de venta | 7% |
| | Retención FIRPTA | 15% |
| | Terreno (% del precio) | 20% |
| | Depreciación | 27.5 años |
| Fiscal (fijo por ley) | Umbral uso personal | 14 días o 10% de noches alquiladas |

## Esquema de propiedad

Fuente de verdad: [`src/lib/schema.ts`](src/lib/schema.ts) (zod). JSON Schema versionado
generado en [`schema/property.json`](schema/property.json) vía `npm run schema:export`.

| Campo | Tipo | Descripción |
|---|---|---|
| `url` | string \| null | Link al listing original |
| `direccion` | string \| null | Dirección completa |
| `zip` | string \| null | Código postal |
| `zona` | string \| null | Miami Beach, Aventura, etc. |
| `precio` | number \| null | Precio de lista (USD) |
| `beds` | number \| null | Dormitorios |
| `baths` | number \| null | Baños |
| `sqft` | number \| null | Superficie (sqft) |
| `año` | number \| null | Año de construcción |
| `tipo` | string \| null | Condo, Apartamento, Townhouse... |
| `piso` | number \| null | Piso de la unidad |
| `hoa_mensual` | number \| null | Expensas mensuales (USD) |
| `impuestos_anuales` | number \| null | Impuesto inmobiliario anual del listing (USD) |
| `zestimate` | number \| null | Zestimate (USD) |
| `rent_zestimate` | number \| null | Rent Zestimate mensual (USD) |
| `dias_publicado` | number \| null | Días en el mercado |
| `pileta` | boolean \| null | Pileta en el edificio |
| `gym` | boolean \| null | Gimnasio en el edificio |
| `cochera` | boolean \| null | Cochera/parking |
| `min_dias_alquiler` | number \| null | Mínimo de días por alquiler según reglamento |
| `str_permitido` | `permitido`\|`restringido`\|`prohibido`\|`desconocido`\|null | Estado legal del STR |
| `adr_estimado` | number \| null | ADR (Average Daily Rate) estimado, USD |
| `ocupacion_estimada` | number \| null | Ocupación de referencia del listing, 0–1 (informativa; el modelo usa la tabla mensual de Supuestos) |
| `renta_ltr_mercado` | number \| null | Renta de mercado LTR mensual (USD) |
| `seguro_estimado` | number \| null | Seguro anual total estimado (USD) |
| `flood_zone` | string \| null | Zona FEMA (AE, X, VE...) |
| `assessment_pendiente` | number \| null | Special assessment pendiente (USD, una vez) |
| `reservas_hoa_estado` | `saludable`\|`insuficiente`\|`desconocido`\|null | Estado de las reservas del HOA |
| `notas` | string \| null | Notas libres |
| `fotos` | string[] \| null | URLs de fotos, o data URIs de archivos subidos y comprimidos localmente. En CSV se serializan pipe-separated (`foto1.jpg\|foto2.jpg`) |
| `interesante` | boolean \| null | Marca personal de seguimiento ("me interesa"), checkbox ★ en el Listado. No viene del listing |

`id`, `createdAt`, `updatedAt` se generan/gestionan automáticamente por la app.

### Fila de ejemplo completa

```json
{
  "url": "https://www.zillow.com/homedetails/2201-collins-ave-unit-802-miami-beach-fl/222/",
  "direccion": "2201 Collins Ave Unit 802, Miami Beach, FL",
  "zip": "33139",
  "zona": "Miami Beach",
  "precio": 325000,
  "beds": 2,
  "baths": 2,
  "sqft": 900,
  "año": 1995,
  "tipo": "Condo",
  "piso": 8,
  "hoa_mensual": 850,
  "impuestos_anuales": 5100,
  "zestimate": 330000,
  "rent_zestimate": 2900,
  "dias_publicado": 20,
  "pileta": true,
  "gym": true,
  "cochera": true,
  "min_dias_alquiler": 1,
  "str_permitido": "permitido",
  "adr_estimado": 240,
  "ocupacion_estimada": 0.68,
  "renta_ltr_mercado": 2900,
  "seguro_estimado": 3600,
  "flood_zone": "AE",
  "assessment_pendiente": 0,
  "reservas_hoa_estado": "saludable",
  "notas": null
}
```

## Límites conocidos / decisiones de diseño

- No se hace fetch automático a Zillow/Redfin/Realtor.com (CORS + bot detection + ToS).
  Toda carga es por pegado, CSV o texto libre parseado por LLM.
- El modelo de estacionalidad/ocupación de Escenario A es mensual y **global** (con
  override por propiedad), no viene del campo `ocupacion_estimada` del listing — ese campo
  es solo de referencia informativa, mostrado en el detalle.
- Los cálculos de impuestos, FIRPTA y depreciación son indicativos, no asesoramiento
  fiscal ni legal.
- Pensada para desktop; funciona en pantallas angostas pero no está optimizada para móvil.
