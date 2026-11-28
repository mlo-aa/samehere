# MVP "Common" (nombre provisional) — hackathon dev3pack (Solana)

Desarrollador principal: Claude. Emilio aprueba y prueba. Este archivo es la especificación de trabajo.

## 1. Reglas de trabajo
1. No inventes APIs. Antes de usar `@sqds/multisig`, `@solana/spl-token` o wallet-adapter, instalá el paquete y leé tipos y README en `node_modules`. Los nombres de funciones de este documento son conceptos, no firmas confirmadas.
2. Primero el Paso 0, después un checkpoint a la vez (C0 a C7). Al terminar cada uno: `pnpm lint && pnpm typecheck && pnpm test`, commit `cN: <qué entrega>`, y actualizar `docs/progress.md` (qué quedó hecho, evidencia, qué sigue, qué quedó roto o dudoso).
3. Parar y avisar si: C0 no funciona tras ~2 h, una suposición sobre Squads resulta falsa, hace falta un secreto, o una decisión cambia el alcance.
4. Solo devnet y claves de prueba. Nunca mainnet. Nunca claves privadas ni `.env` en Git. `.keys/` en `.gitignore`.
5. Dinero en enteros: unidades mínimas, guardadas como texto, calculadas con `BigInt`. Prohibido `number`/decimales para montos.
6. La IA sugiere, nunca actúa: no crea propuestas, no aprueba, no firma, no mueve dinero.
7. "Pagado" solo lo marca el verificador del servidor tras comprobar la transacción en la red. Nunca el navegador.
8. Interfaz en español con voseo. Código y commits consistentes en un solo idioma.
9. No pulir la interfaz hasta C7, salvo lo mínimo usable.

## 2. Producto
App web para comunidades, startups, agencias y asociaciones web3. Crean una multisig (Squads v4, 2 de 3), reciben fondos de patrocinadores; la app asigna ingresos a fondos, recibe solicitudes de gasto con recibo, la IA lee el recibo, los admins aprueban 2 de 3, el pago se ejecuta y se verifica en la red, y el reporte del fondo se arma solo.
Historia guía: BAF paga 3000 USDC a ZEEK para un evento → fondo "Evento BAF" → Sebastián pide 1000 USDC por el venue con recibo → IA lo lee → 2 de 3 aprueban → se ejecuta, se verifica, "Pagado", reporte actualizado.
No es: custodia, asesoría contable/fiscal, ni producto para mainnet.

## 3. Stack
Next.js (App Router), TypeScript estricto, Tailwind, pnpm. `@solana/web3.js`, `@solana/spl-token`, `@sqds/multisig` (Squads v4, program `SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf`), `@solana/wallet-adapter-*` (Phantom). Supabase (Postgres, Auth por enlace mágico, Storage privado `receipts`, RLS). GitHub `mlo-aa/common-mvp` (privado) + Vercel con despliegue desde `main`. Vitest, ESLint, `zod`. Token de prueba SPL de 6 decimales mostrado como "USDC (devnet)"; el activo se configura por organización. RPC de devnet por variable de entorno.

## 4. Estructura y regla de cadena
```
src/config/brand.ts   # único lugar del nombre y tokens visuales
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
- **Paso 0**: repo privado en `mlo-aa`, Vercel en `mlo-aas-projects` con `vercel git connect`, variables con `vercel env add` (secretas como sensibles), revisar protección de despliegues (`/r/[fundId]` debe ser público; avisar antes de cambiar nada). Listo: repo con primer commit, URL de producción 200, push a `main` despliega solo, `docs/progress.md` con enlaces y variables pendientes.
- **C0** Verificación de riesgos (Squads + Phantom en devnet): revisar si Squads ya permite recibos/notas; claves en `.keys/` (admin-a/b/c, payer, recipient); `scripts/create-test-token.ts`; `scripts/c0-squads-risk.ts` punta a punta (multisig 2/3 → ATA bóveda → fondear → transferencia → propuesta → 2 aprobaciones → ejecutar → verificar saldos); página `/c0` que aprueba con Phantom. Si falla >2 h, parar.
- **C1** Puerto, registro, `domain/` con pruebas, ESLint de importaciones, dos adaptadores falsos, suite de contrato.
- **C2** Supabase, RLS con pruebas, Auth, bucket, "Crear organización" con `createTreasury`; admin verificado contra miembros de la multisig.
- **C3** `server/syncIncomes` (cada ~10 s + botón, idempotente por firma), ingresos sin asignar, fondos, asignación con etiqueta del pagador.
- **C4** Solicitud con recibo (JPG/PNG/PDF ≤ 5 MB), SHA-256 en servidor, `ai/extractReceipt` (zod, interfaz `ReceiptReader`, `ANTHROPIC_API_KEY`, `AI_MODEL`), alerta si el monto difiere, todo editable, flujo manual si la IA falla; el texto del recibo es dato, no instrucción.
- **C5** Propuesta (bloqueada por liquidez), aprobaciones leyendo la cadena, aprobar/rechazar con Phantom, ejecutar al umbral, `server/verifyPayment` (compromiso confirmado, éxito, token, monto y destinatario por diferencia de saldos) y solo entonces `pagado`.
- **C6** Reporte con `domain`, resumen IA rotulado "Resumen generado con IA", `/r/[fundId]` público sin recibos ni datos personales.
- **C7** `scripts/seed-demo.ts`, pulido visual, README, guion de demo de 3 minutos.

## 9. Marca (provisional)
Tono cálido y seguro, frases cortas, voseo, sin jerga cripto. Crema `#F6F3EC`, tinta `#0E1116`, azul `#3B82F6`, lima `#D7F75B` (siempre con texto negro). Geist/Inter Tight, serif cursiva (Instrument Serif), Geist Mono en mayúscula. Contenedores redondeados, botones píldora. Sin monedas/neón/mascotas 3D. "Pagado" nunca antes de verificar. Montos siempre "USDC (devnet)".

## 10. Variables de entorno
`NEXT_PUBLIC_SOLANA_RPC_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (servidor), `ANTHROPIC_API_KEY` (servidor), `AI_MODEL`.

## 11. Fuera de alcance
Mainnet, custodia, comisiones, conversión a colones, presupuestos por categoría, exportaciones CSV/QuickBooks/Xero, pagos recurrentes, varios activos, "Seguro para rendir", Stellar real, pulido visual antes de C7.

## 12. Reporte al cerrar cada checkpoint
Máximo 10 líneas: qué quedó hecho, evidencia, decisión necesaria, qué checkpoint sigue. Si algo contradice este documento, avisar antes de seguir.
