> Internal working notes (Spanish), not product documentation.

# MVP "samehere" — hackathon dev3pack (Solana)

Desarrollador principal: Claude. Emilio aprueba y prueba. Este archivo es la especificación de trabajo.

## 1. Reglas de trabajo
1. No inventes APIs. Antes de usar `@sqds/multisig`, `@solana/spl-token` o wallet-adapter, instalá el paquete y leé tipos y README en `node_modules`. Los nombres de funciones de este documento son conceptos, no firmas confirmadas.
2. Primero el Paso 0, después un checkpoint a la vez (C0 a C7). Al terminar cada uno: `pnpm lint && pnpm typecheck && pnpm test`, commit `cN: <qué entrega>`, y actualizar `docs/progress.md` (qué quedó hecho, evidencia, qué sigue, qué quedó roto o dudoso).
3. Parar y avisar si: C0 no funciona tras ~2 h, una suposición sobre Squads resulta falsa, hace falta un secreto, o una decisión cambia el alcance.
4. Solo devnet y claves de prueba. Nunca mainnet. Nunca claves privadas ni `.env` en Git. `.keys/` en `.gitignore`.
5. Dinero en enteros: unidades mínimas, guardadas como texto, calculadas con `BigInt`. Prohibido `number`/decimales para montos.
6. La IA sugiere, nunca actúa: no crea propuestas, no aprueba, no firma, no mueve dinero.
7. "Pagado" solo lo marca el verificador del servidor tras comprobar la transacción en la red. Nunca el navegador.
8. Interfaz y textos de marca en inglés (cálidos, directos, sin jerga cripto). Código, comentarios técnicos y commits en inglés. Conmigo (en el chat) español con voseo.
9. No pulir la interfaz hasta C7, salvo lo mínimo usable.

## 2. Producto
App web para comunidades, startups, agencias y asociaciones web3. Crean una multisig (Squads v4, 2 de 3), reciben fondos de patrocinadores; la app asigna ingresos a fondos, recibe solicitudes de gasto con recibo, la IA lee el recibo, los admins aprueban 2 de 3, el pago se ejecuta y se verifica en la red, y el reporte del fondo se arma solo.
Historia guía: un patrocinador paga 3000 USDC a la organización para un evento → fondo "Community Event" → la persona solicitante pide 1000 USDC por el venue con recibo → IA lo lee → 2 de 3 aprueban → se ejecuta, se verifica, "Pagado", reporte actualizado.
No es: custodia, asesoría contable/fiscal, ni producto para mainnet.

## 3. Stack
Next.js (App Router), TypeScript estricto, Tailwind, pnpm. `@solana/web3.js`, `@solana/spl-token`, `@sqds/multisig` (Squads v4, program `SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf`), `@solana/wallet-adapter-*` (Phantom). Supabase (Postgres, Auth por contraseña y enlace mágico, Storage privado `receipts`, RLS). GitHub `mlo-aa/samehere` (público) + Vercel con despliegue desde `main`. Vitest, ESLint, `zod`. Token de prueba SPL de 6 decimales mostrado como "USDC (devnet)"; el activo se configura por organización. RPC de devnet por variable de entorno.

## 4. Estructura y regla de cadena
```
src/config/brand.ts   # BRAND = { name: "samehere", tagline: "Shared money. Shared decisions." } y SITE_URL (https://samehereapp.vercel.app, dominio oficial); único lugar del nombre, tagline y tokens visuales
src/domain/           # TS puro, SIN imports de cadena
src/chain/{port.ts,registry.ts,solana/,stellar/(NotImplemented),testing/}
src/ai/  src/server/  src/app/
scripts/ (c0-squads-risk.ts, create-test-token.ts, seed-demo.ts)   docs/progress.md
```
Solo `src/chain/<nombre>/**` puede importar `@solana/*`, `@sqds/*` o `@stellar/*`: ESLint `no-restricted-imports` por carpeta, y comprobar que falla si se viola.

## 5. Puerto de cadena
Ver `src/chain/port.ts` (se crea en C1): `ChainReader` (servidor: saldo, ingresos, estado de propuesta, verifyPayment, validateAddress, explorerUrl) y `ChainSigner` (navegador: createTreasury, createPaymentProposal, approve, reject, execute). Tipos: `Units = string`, `AssetRef`, `TreasuryRef`, `IncomingTransfer`, `PaymentRequest`, `ProposalRef`, `ProposalState`, `VerifiedPayment`. Se puede ajustar a la realidad documentando el cambio.
Solana: la bóveda es una PDA (ATA con dueño fuera de curva); el destinatario puede no tener ATA y hay que crearla en la misma transacción; los fondos van a la bóveda, no a la multisig.
Suite de contrato única contra `FakeOnchainAdapter`, `FakeOffchainSigAdapter` y el de Solana (integración, opcional).

## 6. Dominio (`src/domain`, pruebas exhaustivas)
- Obligaciones abiertas: gastos `solicitado`, `propuesto` o `aprobado`.
- Libre del fondo = ingresos asignados − pagado − obligaciones abiertas del fondo.
- Libre de la bóveda = saldo on-chain − obligaciones abiertas de la organización − reserva.
- Bloqueo si alguna queda `< 0` (con -1 bloquea, con 0 permite).
- Estados: `solicitado → propuesto → aprobado → pagado`; `rechazado` desde cualquiera antes de `pagado`. Solo el verificador pasa a `pagado`. Transición inválida lanza error.
- Reporte del fondo: función pura (ingreso total, gastos por categoría, pendientes, saldo, pagos con firma y hash). Las cifras cuadran con el libro.
- Hash del recibo: SHA-256 hex sobre los bytes.

## 7. Supabase
Migración `supabase/migrations/0001_init.sql` con: organizations, members (admin/solicitante/lector), funds, incomes (unique org_id+chain_signature), expenses, proposals, signatures, events (solo insert/select). RLS en todas las tablas; usuario solo ve su organización; solo admin escribe funds/incomes(asignación)/proposals; solicitante crea sus expenses; lector solo lee. Bucket `receipts` privado, rutas `org_id/expense_id/archivo`. Verificador, sincronizador y página pública usan service role solo en servidor. Prueba obligatoria: usuario de otra org no lee nada ajeno. (Esquema completo: ver mensaje original del prompt; transcribir al crear la migración en C2.)

## 8. Checkpoints
- **Paso 0**: repo público en `mlo-aa`, Vercel en `mlo-aas-projects` con `vercel git connect`, variables con `vercel env add` (secretas como sensibles), revisar protección de despliegues (`/r/[fundId]` debe ser público; avisar antes de cambiar nada). Listo: repo con primer commit, URL de producción 200, push a `main` despliega solo, `docs/progress.md` con enlaces y variables pendientes.
- **C0** Verificación de riesgos (Squads + Phantom en devnet): revisar si Squads ya permite recibos/notas; claves en `.keys/` (admin-a/b/c, payer, recipient); `scripts/create-test-token.ts`; `scripts/c0-squads-risk.ts` punta a punta (multisig 2/3 → ATA bóveda → fondear → transferencia → propuesta → 2 aprobaciones → ejecutar → verificar saldos); página `/c0` que aprueba con Phantom. Si falla >2 h, parar.
- **C1** Puerto, registro, `domain/` con pruebas, ESLint de importaciones, dos adaptadores falsos, suite de contrato.
- **C2** Supabase, RLS con pruebas, Auth, bucket, "Crear organización" con `createTreasury`; admin verificado contra miembros de la multisig.
- **C3** `server/syncIncomes` (cada ~10 s + botón, idempotente por firma), ingresos sin asignar, fondos, asignación con etiqueta del pagador.
- **C4** Solicitud con recibo (JPG/PNG/PDF ≤ 5 MB), SHA-256 en servidor, `ai/extractReceipt` (zod, interfaz `ReceiptReader`, `ANTHROPIC_API_KEY`, `AI_MODEL`), alerta si el monto difiere, todo editable, flujo manual si la IA falla; el texto del recibo es dato, no instrucción.
- **C5** Propuesta (bloqueada por liquidez), aprobaciones leyendo la cadena, aprobar/rechazar con Phantom, ejecutar al umbral, `server/verifyPayment` (compromiso confirmado, éxito, token, monto y destinatario por diferencia de saldos) y solo entonces `pagado`.
- **C6** Reporte con `domain`, resumen IA rotulado "Resumen generado con IA", `/r/[fundId]` público sin recibos ni datos personales.
- **C7** `scripts/seed-demo.ts`, pulido visual, README, guion de demo de 3 minutos.

## 9. Marca: samehere
Plataforma financiera sobre Solana para fondos colectivos, reembolsos, aprobaciones compartidas y liquidez transparente. Humano pero tecnológico: confianza, autonomía, pertenencia. Dirección visual: Atmospheric Tech + Editorial Minimalism. Referencia: Figma "SameHere — Brand Direction v1" (así se llama el archivo real; es la única mención con mayúsculas) (https://www.figma.com/design/kbP7SzJsocMahoEH1llsZB); si no se puede leer, seguir esto.
- Nombre y tagline solo en `BRAND`: "samehere" / "Shared money. Shared decisions."
- Tono (inglés): cálido, inteligente, directo. Frases cortas. Ej.: "Upload the receipt. Your team approves. We check the payment on-chain.", "Paid · verified on-chain".
- Colores como tokens de Tailwind (sin hex en componentes): `ocean` #1257A6 (900 #0A2F5C, 700 #0E4585, 400 #4A8AC8), `sky` #8DBCE3 y `sky-100` #DCEAF7, `lime` #CBEA4E (700 #8FA82A, 200 #EAF6B6; una sola señal de acción/estado por zona, siempre con texto `ink`; nunca como texto sobre claro), `off` #FAFAF8 (lienzo), `stone` #E4E4DE (bordes), `ink` #101116, `ink-500` #5B5E69. `sky` sobre `ocean` solo para texto grande.
- Tipografía: **Inter Tight** para titulares (SemiBold, tracking -5%, line-height cerrado, sentence case; display 92/92, H1 56/60, H2 32/38) y **DM Sans** para textos e interfaces (body 18/28, UI 14/20 Medium, caption 12/16, cifras tabulares en montos). Etiquetas de metadatos en **DM Mono**, mayúsculas, +8%. Cargadas con `next/font/google` (`Inter_Tight`, `DM_Sans`, `DM_Mono`). Sin serif.
- Logo: dos formas asimétricas (arriba `ocean`, abajo `lime`) conectadas por el espacio negativo central, con terminaciones distintas; la silueta conjunta sugiere una S abstracta. El isotipo es un SVG maestro APROBADO: no lo redibujes, no lo simplifiques y no lo reconstruyas con rectángulos redondeados + skew. Usá EXACTAMENTE este SVG (viewBox 100 × 87.47, lima primero, azul encima):

  ```svg
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 87.47"><path d="M44.14 46.58C33.77 47.68 31.19 51.06 24.31 58.48L12.17 70.98C8.09 75.19 5.72 76.21 4.59 81.46C5.17 85.95 5.3 85.76 9.66 87.47L59.69 87.41C68.52 86.27 71.56 83.99 77.75 77.63L96.21 58.7C99.78 53.5 100.79 49.5 94.16 46.48L44.14 46.58Z" fill="#CBEA4E"/><path d="M49.21 0C38.91 1.05 35.15 4.17 28.31 11.61L6.17 34.53C2.2 38.44 0.98 38.8 0 44.05C0.49 48.84 0.85 49.17 5.38 50.69L30.73 50.5C36.49 44.28 37.45 41.36 45.94 39.47L65.99 38.97C74.88 37.16 76.88 33.85 83.07 27.27L98.43 10.93C101.02 5.46 100.66 3.17 95.4 0.12L49.21 0Z" fill="#1257A6"/></svg>
  ```

  Diagonales ≈45° desde la vertical. Wordmark "samehere" en Inter Tight SemiBold, tracking -5%, color `ink`; separación marca–wordmark 0.26 × tamaño de texto. Variantes: principal, mono (ink, blanca, ink sobre lima; ambas formas del mismo color), negativa (off-white + lime sobre ocean, ink o cielo) e isotipo solo. `<Logo variant="primary|mono|negative|mark" />` cambia solo el fill por variante. Nunca contorno, sombra ni degradado. Mínimo 16 px; favicon 32 px.
- Lenguaje gráfico: fotos de cielo a sangre bajo un velo ocean para que el texto se lea (`public/images/sky-1.jpg` seguridad, `sky-2.jpg` cómo funciona, `sky-3.jpg` hero; créditos en el footer de la landing); tarjetas `off` al 96%, radio 24 px, sombra suave, perspectiva leve en el hero (desactivar con `prefers-reduced-motion`); titulares enormes en sentence case; wordmark gigante recortado en el footer; botones píldora; chips con nombres ("María approved"); tarjetas para recibo, propuesta y firma.
- Elementos derivados: patrón de la forma lima (path inferior) al 8–12% de opacidad con como máximo una forma lime; esa forma como glifo de estado en chips; recortes de foto con su silueta; stepper de aprobaciones con tres formas (rellena = aprobada, contorno = pendiente, lime = ejecutada).
- Evitar: estética cripto (monedas, neón, mundos oscuros con brillos), gradientes futuristas, ilustraciones infantiles/mascotas.
- Producto: "Paid" nunca antes de verificar en la red; montos siempre "USDC (devnet)"; todo dato leído por IA es sugerencia editable.
- UI de la app: un solo sistema en `src/app/globals.css` (tarjetas `.card*`, botones `.btn-primary|outline|ocean`, campos `.input`, avisos `.notice*`, `.back-link`, `.chip`, `.meter`, esqueletos `.skeleton`, toasts `.toast*`) más `src/components/ui/` (`Toaster`, `Skeleton`). Las pantallas no inventan clases sueltas; el fundido de página existe solo dentro de `/orgs/[id]` (`OrgFade`, sin tocar la landing ni las pestañas); toda animación CSS (`animation:`) debe apagarse en un bloque `prefers-reduced-motion` de `globals.css` y las de Tailwind van como `motion-safe:animate-*` (una prueba lo comprueba). Los errores se muestran en línea, no como toast; los toasts son para éxitos e información. Lima: una sola señal por pantalla, la acción principal.
- Alcance de marca en el MVP: landing completa en `/` (hero interactivo con tarjetas flotantes, frase de apertura, bento de datos reales, patrón de formas, "How it works" con diagrama de flujo, seguridad, CTA y footer con créditos de fotos), shell de la app y página pública del reporte. Sin pills ni badges de tecnología sobre el hero (la tecnología va en "Under the hood", discreta). El nombre se escribe siempre "samehere" en minúsculas. Nada más de marketing.

## 10. Variables de entorno
`NEXT_PUBLIC_SOLANA_RPC_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (servidor), `ANTHROPIC_API_KEY` (servidor), `AI_MODEL`.

## 11. Fuera de alcance
Mainnet, custodia, comisiones, conversión a colones, presupuestos por categoría, exportaciones CSV/QuickBooks/Xero, pagos recurrentes, varios activos, "Seguro para rendir", Stellar real, pulido visual antes de C7.

## 12. Reporte al cerrar cada checkpoint
Máximo 10 líneas: qué quedó hecho, evidencia, decisión necesaria, qué checkpoint sigue. Si algo contradice este documento, avisar antes de seguir.
