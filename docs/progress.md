# Progreso

## Paso 0 · Repositorio y despliegue
- [x] Proyecto base Next.js (App Router, TS, Tailwind, pnpm)
- [x] Repo `mlo-aa/samehere` en GitHub (rama `main` subida)
- [x] Despliegue en Vercel (`mlo-aas-projects`, proyecto `samehere`), creado por Emilio desde el panel
- [ ] Variables de entorno cargadas

Repo: https://github.com/mlo-aa/samehere
Producción: https://samehere-iota.vercel.app (200, sin login de Vercel)

### Variables pendientes
Todas (`.env.example`): aún sin valores.

## C0 · Verificación de riesgos: CERRADO
Evidencia en devnet (claves de prueba de `.keys/`):
- Mint de prueba (6 decimales): https://explorer.solana.com/address/FufaVaffveFVweH5P32PJrVqDXvEbYKemPct7cq1aWpF?cluster=devnet
- Multisig 2 de 3: https://explorer.solana.com/address/8whzxjpnhqTPdBdRYQJAF7VAWJdFJn9csZmRYwPzRy5o?cluster=devnet
- Bóveda (vault 0): https://explorer.solana.com/address/Ei6qK2x1mEguY1UycoCk4wBdPXyJT84rrUj6c2rLHWoL?cluster=devnet
- Pago ejecutado y verificado: https://explorer.solana.com/tx/2FGRJTBRQmyazqsGurAQ5cJ3Mv7oFrZyzh2f5kGLyjVtAvLiyJQ2YLPTkSbyMDaQW1hvpoJ4vF9gonCLBsoxF8F6?cluster=devnet
  Saldos: bóveda 3000 -> 2000, destinatario 0 -> 1000 (USDC devnet), verificado por diferencia de saldos de token en la transacción confirmada.
- Con 1 aprobación el programa rechaza la ejecución ("Invalid proposal status"); con 2 ejecuta.
- Phantom: Emilio aprobó las propuestas #4 y #5 con admin-b (Phantom en devnet; #5 desde el botón de `/c0`, sin errores). Verifiqué en la cadena que ambas están `Approved` con aprobaciones de admin-a y admin-b. No se ejecutaron esos pagos a propósito (#4 y #5 quedan aprobadas sin ejecutar).

Criterio "Listo cuando": cumplido (script con pago verificado + aprobación desde Phantom).

Hallazgos que cambian el diseño (llevar a C1/C5):
1. `rpc.vaultTransactionCreate`, `rpc.proposalCreate` y `rpc.vaultTransactionExecute` devuelven la firma sin esperar confirmación: confirmar cada paso antes del siguiente o falla con `InvalidTransactionIndex`.
2. En `rpc.*`, `creator` y `member` son solo `PublicKey`: su firma va en `signers`. Si falta, el SDK lanza `TypeError: Cannot set property logs of Error which has only a getter` (enmascara el error real). Para depurar: construir con `multisig.transactions.*` y `simulateTransaction`.
3. La bóveda paga la renta de la cuenta de token del destinatario cuando se crea dentro de la propuesta: hay que dejarle algo de SOL (se usaron 0.01 SOL).
4. `@solana/web3.js` debe quedar en 1.x (Squads, spl-token y wallet-adapter lo exigen).
5. El faucet público del RPC de devnet está cerrado (HTTP 410): el SOL de devnet se pide a mano en faucet.solana.com.
6. El puerto de cadena del documento se mantiene; el modelo "aprobaciones en cadena" encaja con `ProposalState`.

Recibos y notas en Squads (investigado por Emilio, no verificado por Claude en la app):
- La app oficial de Squads solo funciona en mainnet: no ofrece devnet y rechazó el RPC de devnet. Con Phantom conectado, buscar la multisig de devnet dio "This Squad does not exist". No se firmó nada. Existe un cliente público de Squads donde se puede elegir el RPC; no hace falta para avanzar.
- Memo: existe un memo de texto, al crear la transacción de bóveda y en cada voto (el SDK lo expone: `memo?: string`; lo comprobé en los tipos). Queda guardado on-chain.
- Adjuntos: según lo que encontró Emilio en código y documentación de Squads, no hay campo para archivos o recibos; la propuesta on-chain no los guarda.
- Conclusión para C1: el recibo se guarda en nuestra app (bucket privado `receipts`) y se enlaza con la transacción poniendo su hash SHA-256 (o un link) en el `memo` de la transacción de bóveda. Así el memo on-chain conecta la transacción con el recibo sin subir el archivo.

Sin resolver o dudoso:
- La pantalla real de Squads sobre devnet no se vio. No bloquea.
- `/c0` y los scripts importan `@solana/*` fuera de `src/chain/solana`. Es temporal: la regla de ESLint llega en C1, y `/c0` se elimina o se mueve entonces.

Siguiente: C1 (puerto de cadena, dominio con pruebas, ESLint de importaciones, adaptadores falsos y suite de contrato).

## C1 · Capa de cadena y dominio: entregado, con un punto sin verificar en devnet
Entregables:
- `src/chain/port.ts` (puerto), `src/chain/registry.ts` (adaptador por `chain`), `src/chain/solana/` (adaptador real), `src/chain/stellar/` (esqueleto: todo lanza `NotImplemented`).
- `src/domain/`: `money` (BigInt), `expense` (máquina de estados), `liquidity`, `receipt` (SHA-256), `report` (reporte puro). 38 pruebas, incluidos los casos exactos -1, 0 y +1 de liquidez en fondo y en bóveda, y las 25 transiciones de estado (toda transición inválida lanza error para los tres actores; solo `verifier` llega a `pagado`).
- `src/chain/testing/`: `FakeOnchainAdapter` (aprobaciones en la cadena, estilo Squads), `FakeOffchainSigAdapter` (firmas fuera de la cadena hasta el umbral, estilo Stellar; el pago se liquida con todas las firmas y `verifyPayment` exige el umbral) y una suite de contrato única (`contract.ts`, 19 casos) que corre contra los dos. Los dos modelan el memo.
- Regla de ESLint (`eslint.config.mjs`): fuera de `src/chain/<nombre>/**` falla cualquier import de `@solana/*`, `@sqds/*` o `@stellar/*` (también `export ... from`, `import()` y `require()`); dentro de `solana` se prohíbe `@stellar/*` y viceversa. Prueba automática `src/chain/eslint-boundary.test.ts` (48+ casos) comprueba que falla donde debe y no falla donde no. Exención documentada: `scripts/**` (scripts sueltos de devnet, no entran en el bundle).
- `/c0` eliminada (cumplió su función en C0; la evidencia queda arriba). Las dependencias de wallet-adapter se quedan para C2, donde el proveedor de wallet vivirá dentro de `src/chain/solana/`.

Verificación de la suite de contrato (mutación): rompí a propósito un falso (umbral `>` en vez de `>=`) y el otro (sin chequeo de memo) y la suite falló en ambos, así que no es un verde vacío.

Cambios sobre el puerto de la sección 5 (todos documentados):
1. `PaymentRequest.memo?: string` (hash SHA-256 hex del recibo), decidido tras C0. `createPaymentProposal` lo envía; `verifyPayment` lo compara si viene y devuelve `ok:false` con `reason` si no coincide.
2. `ChainSigner.chain` (readonly): para que el registro y la suite comprueben que lector y firmante son del mismo modelo. Antes solo lo tenía `ChainReader`.
3. Semántica fijada en comentarios del puerto (la suite la exige): `listIncomingTransfers` devuelve lo más nuevo primero y `untilSignature` es exclusivo; `verifyPayment` nunca lanza por un pago malo, devuelve `ok:false` con motivo; en Solana `PaymentRequest.to` es la dirección de la wallet dueña (el adaptador deriva su cuenta de token y la crea dentro de la transacción si falta).
4. Memo en Solana: el `memo` de `vaultTransactionCreate` solo queda en la transacción de creación, no en la firma de ejecución que recibe `verifyPayment`. Por eso el adaptador, además de pasarlo a `vaultTransactionCreate`, mete una instrucción SPL Memo dentro del mensaje de bóveda; al ejecutar, el memo queda en los logs de la transacción de ejecución y `verifyPayment` lo busca ahí. (Decisión de implementación, no cambio de interfaz.)
5. `createTreasury` en Solana, además de la multisig, crea la ATA de la bóveda y le transfiere 0.01 SOL (hallazgo 3 de C0: la bóveda paga la renta de la ATA del destinatario).
6. `getProposalState().executeSignature` en Solana es de mejor esfuerzo: la propuesta no guarda esa firma, se toma la firma exitosa más reciente que toca la cuenta de la transacción de bóveda.
7. El adaptador de Solana reintenta con espera las lecturas que devuelven 429 (`withRetry`, probado offline).

Otros cambios: `typecheck` ahora es `next typegen && tsc --noEmit` (en un clon limpio `LayoutProps` no existe hasta generar los tipos); `tsconfig` target ES2020 (hecho en C0).

Prueba de integración en devnet (OPCIONAL, `src/chain/solana/solana.integration.test.ts`): corre la MISMA suite de contrato contra el adaptador real. Se activa con:
`RUN_DEVNET_INTEGRATION=1 pnpm vitest run src/chain/solana --reporter=verbose`
Estado: NO verificada del todo.
- Primera corrida: 16 de 19 pasaron, 3 fallaron con muchos errores 429 del RPC público de devnet. El detalle de cuáles fallaron se perdió (la salida estaba cortada con `tail`).
- Segunda corrida: 6 pasaron y 13 fallaron con `Transfer: insufficient lamports`: las dos corridas gastaron los ~2 SOL del payer (queda 0.005 SOL). Esos 13 fallos son falta de fondos, no un bug del adaptador.
- Después de eso reduje el gasto (las wallets de prueba devuelven el SOL sobrante al payer al terminar, top-up de 0.035 en vez de 0.04) y agregué el reintento de 429. Esos cambios NO se han vuelto a correr contra devnet.
- Sin confirmar en la red real: la verificación del memo vía logs (punto 4), `executeSignature` (punto 6) y `listIncomingTransfers`/`verifyPayment` en el flujo completo. Lo que sí pasó en la primera corrida incluye creación de multisig, depósitos y lectura de propuesta nueva, pero no puedo afirmar el resto.
- Para cerrarla hace falta fondear el payer (6mZkyFgvY83MnDH7xscmFT9uAokLNwKPBjDryYEZLfig) con ~1 SOL de devnet y, idealmente, un RPC propio en `NEXT_PUBLIC_SOLANA_RPC_URL` para evitar los 429.

Siguiente: C2 (Supabase, RLS, Auth, "Crear organización"), a la espera de tu aprobación.
