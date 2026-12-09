> **OBSOLETE (historical log).** This file is the hackathon-era work log, written when samehere ran on Solana devnet (Squads, Phantom). None of that is the current product. samehere now runs on **Stellar testnet** with **Pollar** wallets and the **treasury contract v2** (`contracts/`). For the current state read [`README.md`](../README.md), [`architecture.md`](architecture.md) and [`known-issues.md`](known-issues.md). Kept only as history; its production domain is https://samehereapp.vercel.app.

> Internal working notes (Spanish), not product documentation.

# Progreso

Bitácora por checkpoint, con evidencia y lo que quedó sin verificar. Las secciones están en orden cronológico y conservan lo que se sabía en ese momento; **el estado vigente está resumido aquí arriba**.

## Patrocinios por hitos · PARADO

No se escribió adaptador, migración ni pantalla. La plata no se manda a una wallet de admin.

- **Qué se quería:** un escrow multi-release v2 de Trustless Work (testnet, `https://beta.api.trustlesswork.com`). El patrocinador deposita; cada hito se libera a la tesorería (`C…`) cuando hay evidencia y su aprobación. El gasto 2 de 3 no se toca.
- **Contrato:** en `multi-release-main-v2`, el receiver de cada hito es un `Address` y el pago sale por `token::Client::transfer`. Un contrato puede recibir USDC por el SAC sin trustline clásica. La comisión del protocolo es 30 puntos básicos, división entera hacia abajo (`amount * 30 / 10000`); con comisión de plataforma 0 el neto es el monto menos ese piso. El admin no puede ser el receiver.
- **API (la que arma el XDR):** antes del deploy exige que cada receiver tenga trustline clásica del activo. Si no, responde 422 `ESCROW_RECEIVER_TRUSTLINE_MISSING` (`trustline-missing` o `account-missing`). Una dirección `C…` no es una cuenta clásica y no puede abrir esa trustline. El skill oficial (Trustless Work, verificado contra el código de su API) no exime a los contratos. Sin ese deploy, el resto del flujo no existe.
- **Qué sigue:** hace falta que Trustless Work acepte un receiver `C…` en el preflight, o una decisión de producto distinta. No se construyó un escrow propio.

## Proveedores por hitos · PARADO en el fondeo

No se escribió adaptador, migración ni pantalla. El gasto, la aprobación 2 de 3 y el "Pagado" verificado en la red quedan como están. La plata no sale hacia una wallet de admin ni hacia una intermedia.

- **Qué se quería:** que la tesorería (`C…`, multifirma 2 de 3) depositara en un escrow multi-release v2 y el proveedor (`G…`) cobrara por hitos, con evidencia y disputa.
- **Llamada en testnet:** `POST https://beta.api.trustlesswork.com/escrow/multi-release/v2/fund` con `signer` y `contractId` iguales a la tesorería de referencia `CCVDMQDBCGDJNPLZKUSUC4TZ7BHAXGANWE7OOCER5ZT2VFNMTDR6UJ3F` y `amount` 1. Este entorno no tiene `x-api-key`. La respuesta exacta fue 401 `AUTH_CREDENTIAL_MISSING`: "Missing x-api-key header or Authorization: Bearer token" (`instance` `/escrow/multi-release/v2/fund`, `traceId` `d8a44019-5728-4e1a-8c8c-ef0038a081d6`). La API no llegó a evaluar el signer.
- **Por qué igual no puede:** `fund_escrow` (rama `multi-release-main-v2`, `contracts/escrow/src/core/escrow.rs`) hace `signer.require_auth()` y después `token.transfer` desde ese signer hacia el escrow, y recién ahí suma `FundedAmount`. La docs del error `TOKEN_ACCOUNT_NOT_CLASSIC` (422, todas las variantes) dicen: "The address is not a classic Stellar account, which this token operation requires." y "Use a classic Stellar account address for this role." No recibí ese 422 en vivo: la llamada se cortó en el 401. El código documentado para una dirección que no es `G…` es ese.
- **La tesorería no puede firmar esa llamada.** No implementa `__check_auth` (`contracts/treasury/src/lib.rs`). Stellar solo deja que un contrato autorice `require_auth` desde una transacción externa si es cuenta de contrato (docs de autorización, consultadas con Stellar Raven el 2026-12-06). `execute` solo transfiere el activo al destinatario; no puede invocar `fund_escrow`. Una transferencia cruda sube el saldo del token del escrow y no escribe `FundedAmount`, así que el protocolo no lo cuenta como depósito.
- **Red:** la factory que publica esa rama (`CBMEZ3FEJISOCYOTRXJAPUZEPH4IL43P6VQ4FQOZSIQEFL5HJH3WDYHQ`) no está en el ledger de testnet (Stellar Expert: "Contract not found on the ledger").
- **Qué sigue:** hace falta que el fondeo acepte a la tesorería como quien deposita, sin wallet clásica de por medio. Hasta entonces no hay pago a proveedores por este camino.

## Tesorería v2 · `__check_auth` (revisión de Soroban pendiente)

Sebastián aprobó que la tesorería v2 sea cuenta de contrato para autorizar `fund_escrow`. El código está en `contracts/treasury`. **No se desplegó y no se usó con plata.** Hace falta que alguien que sepa de Soroban lo revise antes de mover USDC de verdad.

- **Diseño:** una propuesta de auth guarda las dos invocaciones que piden firma (contrato, función, monto, escrow y token) y un ledger de expiración. `__check_auth` acepta solo si cada context coincide, en ese orden, y después marca la propuesta como consumida. No hay owner ni llave de emergencia: la firma es el id de la propuesta, y hace falta el umbral (2 de 3 cuando el equipo está declarado). `execute` de un pago sigue siendo la transferencia SAC de siempre y no pasa por `__check_auth`, porque la tesorería es quien llama al token.
- **v1 no se puede actualizar.** La instancia de referencia `CCVDMQDBCGDJNPLZKUSUC4TZ7BHAXGANWE7OOCER5ZT2VFNMTDR6UJ3F` (WASM `8e784c1fa9d47589ea8722089efd23b3079e010627cf18f4075e48453e94cb33`) no tiene `propose_upgrade` ni `__check_auth`. Hay que desplegar una tesorería nueva con este WASM. A partir de ahí, `propose_upgrade` (el mismo 2 de 3) cambia el WASM sin cambiar la dirección. No existe todavía una tesorería v2 en testnet.
- **Tests:** `cargo +1.88.0 test -p samehere-treasury --locked` — 21 passed. El positivo arma el árbol real de `fund_escrow` + `transfer` y lo autoriza una vez. Fallan a propósito: otro monto, otro escrow, otro token, otra función, un context de más, un replay, una sola aprobación, una propuesta vencida, y el intento del admin que inicializó (no hay otra llave).
- **Fondeo en testnet:** no se reintentó. Este entorno no tiene `x-api-key` de Trustless Work. Sin esa clave la API responde 401 `AUTH_CREDENTIAL_MISSING` y no evalúa el signer. No se inventó ni se buscó una clave.
- **Flujo de proveedores:** no se escribió. El gasto, la aprobación 2 de 3 y el "Pagado" verificado siguen igual.

## Merge de `main` (PRs #29 a #33) en esta rama

`git merge origin/main` (`e43fec0`), sin rebase. Conflictos solo en `contracts/README.md`, `contracts/treasury/src/lib.rs` y `contracts/treasury/src/test.rs`. En los tres mandó la versión de `main` y encima quedó `__check_auth`.

- **Qué se conservó de `main`:** rotación `propose_replace` (2 de 3, el owner sigue el asiento), `propose_upgrade(creator, wasm_hash)` sin expiración, recuperación de emergencia (7 días, solo el owner, sube `epoch`), feature `v3`, y los errores 15 a 20 (`Stale` … `InvalidRecovery`). La firma vieja de `propose_upgrade(creator, wasm_hash, expiration)` y los errores 15 a 17 de esta rama no se desplegaron nunca; no se adivinó una mezcla.
- **`__check_auth`:** propuesta aparte (`propose_auth` / `approve_auth`), no un `kind` más del pago. Errores nuevos `AuthMismatch 21`, `Expired 22`, `Consumed 23`. Guarda el `epoch`. Al usarla, si el `epoch` cambió o si algún admin que aprobó ya no está sentado, devuelve `Stale` y no la consume. Reemplazar a quien no votó no la invalida. El owner y la recuperación no autorizan el fondeo solos.
- **Tests:** `cargo +1.88.0 test -p samehere-treasury --locked` — 33 passed. Con `--features v3` — 33 passed (cambia el test del equipo incompleto). El caso nuevo que falla a propósito: una auth aprobada por dos admins, después se rota a uno de esos dos, y `__check_auth` da `Stale` sin consumirla. También queda `Stale` después de `finish_recovery`.
- **Hash:** el WASM desplegado sigue siendo `b067acd1…10fe`. Un build de esta rama no da ese hash. No se subió nada. Sigue haciendo falta la revisión de Soroban antes de plata real. No hay `x-api-key`; el fondeo en testnet no se reintentó.

## Estado actual

- **Producción:** <https://samehereapp.vercel.app> (dominio oficial). Repo: <https://github.com/mlo-aa/samehere>. Despliegue de Vercel desde `main`; cada rama tiene su preview.
- **En `main`:** C0 a C7, lectura de recibos con IA (#1), acceso con contraseña (#2), invitaciones simples (#3), landing completa (#4), la UI de toda la app (#5), el panel `/app` con barra lateral, resumen, recorrido y español/inglés (#7), admins 2 y 3 por correo con wallets de Pollar y pagos apagados hasta completar el equipo (#8) y el video de lanzamiento en la landing (#9).
- **Base de datos:** migraciones `0001` a `0005` en `supabase/migrations/`. La `0005` existe y es **necesaria** para "Just me for now" (equipo declarado, invitaciones de admin y su activación). Según Emilio ya está aplicada en Supabase; este repositorio no lo puede comprobar.
- **Video:** el video de lanzamiento está en la landing, justo después del hero (`/video/samehere-demo.mp4`).
- **Documentación pública:** `/docs` explica cómo funciona samehere, con el bloque "Wallets con Pollar".
- **Sin proveedor todavía:** el resumen con IA del reporte (el reporte usa un resumen determinista y sin la etiqueta de IA).
- **Variables de entorno:** los nombres están en `.env.example` y en el README (incluidas `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY` y `POLLAR_SECRET_KEY`); los valores nunca se guardan en el repositorio.
- **Sin verificar:** Pollar real (login, `GET /v3/users`, firma de Squads con la política del panel), `addMember` contra devnet y las pantallas con sesión en un navegador.
- **Pendiente de cerrar la hackathon:** capturas de las pantallas de la app con sesión (`docs/screenshots/`) y un reporte público de ejemplo.
- **Cuentas y auth:** Supabase con "Confirm email" desactivado; por eso las invitaciones solo se reclaman con una sesión que vino de un enlace por correo (ver "Invitaciones simples").

## Paso 0 · Repositorio y despliegue
- [x] Proyecto base Next.js (App Router, TS, Tailwind, pnpm)
- [x] Repo `mlo-aa/samehere` en GitHub (rama `main` subida)
- [x] Despliegue en Vercel (`mlo-aas-projects`, proyecto `samehere`), creado por Emilio desde el panel
- [x] Variables de entorno cargadas en Vercel (ver "Estado actual")

Repo: https://github.com/mlo-aa/samehere
Producción: https://samehereapp.vercel.app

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

## C1 · Capa de cadena y dominio: ENTREGADO y verificado en devnet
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

Prueba de integración en devnet (OPCIONAL, `src/chain/solana/solana.integration.test.ts`): corre la MISMA suite de contrato contra el adaptador real (Squads v4). Se activa con:
`RUN_DEVNET_INTEGRATION=1 pnpm vitest run src/chain/solana --reporter=verbose`
Resultado final: 19 de 19 pasan, código de salida 0, sin errores no manejados (~9.5 min, ~0.34 SOL de devnet por corrida). Quedó confirmado en la red real: creación de multisig 2 de 3 con ATA y SOL en la bóveda, depósitos y `listIncomingTransfers`, umbral (1 aprobación no ejecuta, 2 sí), ejecución, `executeSignature`, y `verifyPayment` con memo (acepta el correcto, rechaza el distinto, rechaza monto o destinatario distintos, no lanza con una firma desconocida y rechaza el pago de otra tesorería).
Historia de la verificación (4 corridas fallidas antes de la verde, todas por causas distintas):
1. Primeras corridas: falta de SOL del payer (el harness gastaba demasiado) y 429 del RPC público.
2. La suite encontró dos supuestos del contrato que solo valían para los falsos y los corregí en el contrato, no en el adaptador: (a) el orden de `approvals`/`rejections` no es el orden de voto (Squads los guarda ordenados por clave) y ahora se compara como conjunto, documentado en `port.ts`; (b) en Squads un miembro puede cambiar su voto (aprobar y luego rechazar); solo repetir el mismo voto falla. El contrato ya no afirma nada sobre cambiar de voto (queda definido por cada adaptador).
3. Los errores 429 no manejados venían de `Connection.confirmTransaction` de web3.js (vigilante de altura de bloque en segundo plano). El adaptador ahora confirma por polling de `getSignatureStatuses` (`confirmSignature`) con reintento ante 429.
4. El harness de prueba retenía el SOL de las wallets hasta el final y dejaba al payer casi sin fondos a mitad de corrida; ahora devuelve el sobrante después de cada prueba (hook opcional `afterEach` del harness).
Para correrla hace falta: `.keys/payer.json` con SOL de devnet, `.keys/c0-state.json` con el mint (se genera con `scripts/gen-keys.ts` y `scripts/create-test-token.ts`), y conviene un RPC propio en `NEXT_PUBLIC_SOLANA_RPC_URL` (el público tira 429 con frecuencia, aunque el adaptador reintenta).

Pendiente / dudoso:
- Cambiar de voto en Squads existe y los falsos lo prohíben. Si el producto debe permitir "cambiar mi voto", habrá que modelarlo en el puerto en C5.
- `executeSignature` en Solana es de mejor esfuerzo (ver punto 6 arriba), pero la prueba en devnet lo comprobó para el caso normal.
- El adaptador usa transacciones legacy sin tablas de direcciones: una propuesta que las necesite lanza un error claro.

Siguiente: C2 (Supabase, RLS, Auth, "Crear organización"), a la espera de tu aprobación.

## C2 · Supabase, acceso y organización: ENTREGADO (migración aplicada y probado con Supabase y Phantom reales en las pruebas posteriores)
Entregado:
- `supabase/migrations/0001_init.sql`: esquema de la sección 7 + RLS en las 8 tablas + bucket privado `receipts` con políticas + funciones auxiliares + triggers de guarda. Mejoras sobre el esquema original (todas defensivas): `unique (chain, multisig_ref)` (una multisig = una organización), `check` de que un admin tiene wallet, `create_organization()` (security definer) como única forma de crear organización + primer admin, y triggers que impiden: marcar `pagado` salvo con `service_role` (regla 7), editar la configuración de cadena de una organización, tocar montos/firma de un ingreso (el admin solo asigna), reescribir gastos finales, fijar `execute_signature`/`verified_at` desde un cliente, y modificar o borrar `events` (ni siquiera `service_role`).
- `src/db/rls.test.ts`: 52 pruebas que ejecutan la migración REAL sobre Postgres en memoria (PGlite) con un stub mínimo de los esquemas `auth` y `storage` de Supabase. Incluye la prueba obligatoria (un usuario de otra organización no lee nada ajeno, en las 8 tablas; ni escribe), roles (admin, solicitante, lector), `pagado` solo del verificador, `events` de solo escritura, `create_organization()` y el bucket. Verificación por mutación: debilité `organizations_select` (fallan 3 pruebas) y el trigger de `pagado` (falla 1).
- Auth por enlace mágico: `/login`, `/auth/callback` (solo redirige a rutas del mismo origen), `/auth/signout`, `src/proxy.ts` (refresca la sesión y manda a `/login` desde `/orgs/*` si no hay sesión). Clientes en `src/lib/supabase/`.
- "Crear organización" (`/orgs/new`): Phantom → `ChainSigner.createTreasury` (multisig 2 de 3 + ATA de la bóveda + 0.01 SOL) → `POST /api/orgs`, que NO confía en el cliente: lee miembros, umbral y dirección de la bóveda desde la cadena (`verifyNewOrganization`, 5 pruebas) y exige que la wallet conectada sea miembro on-chain antes de llamar a `create_organization()` con la sesión del usuario. Si la multisig se creó pero el registro falla, el formulario permite reintentar solo el registro. `/orgs/[id]` muestra la multisig y la bóveda en el explorador, "k de n" y los miembros leídos de la cadena, y "Admin verified" si la wallet del admin está entre ellos.
- El proveedor de Phantom vive en `src/chain/solana/wallet.tsx` (regla de cadena).

Cambios sobre el puerto:
8. `ChainReader.getTreasuryConfig(multisigRef) -> { members, threshold, treasuryAddress }`: hace falta para verificar al admin contra la cadena. Implementado en los dos falsos, en Solana y en el esqueleto de Stellar; entra en la suite de contrato (corre contra los falsos; NO la volví a correr contra devnet, ver abajo).

Suposiciones que conviene que confirmes:
- "El solicitante solo ve los suyos más los de su fondo en modo lectura" es ambiguo. Implementé: el solicitante ve SOLO sus propios gastos, y puede leer los fondos (nombre y descripción). Si querías que vea también los gastos de los fondos donde tiene gastos, es un cambio de una política.
- Cambiar el voto (aprobar y luego rechazar) queda para C5.

Seguridad: el hueco de la prueba de control de wallet quedó CERRADO en C2b (ver abajo). Nota: `create_organization()` ya no recibe la sesión del usuario sino `_user`, y solo el `service_role` puede ejecutarla.

NO verificado (requiere tu Supabase y Phantom):
- La migración corre sobre Postgres real de Supabase: probada solo en PGlite con stubs. Los nombres de funciones de Supabase que uso (`auth.uid()`, `auth.role()`, `storage.buckets`, `storage.objects`) son los estándar, pero no los ejercité allí.
- Magic link de punta a punta, y la creación de la organización con Phantom desde la app.
- No tengo las variables de Supabase en este entorno (Vercel no me deja leerlas): las páginas se verificaron sin ellas ("Supabase is not configured").

Pasos para cerrar C2 (tuyos):
1. En Supabase: SQL Editor, pegar y ejecutar `supabase/migrations/0001_init.sql` completo. Debe terminar sin errores.
2. En Vercel, agregar `NEXT_PUBLIC_DEFAULT_ASSET_MINT=FufaVaffveFVweH5P32PJrVqDXvEbYKemPct7cq1aWpF` (el mint de C0) y, si tenés uno, `NEXT_PUBLIC_SOLANA_RPC_URL`. Redeploy.
3. Entrar a /login con tu correo, abrir el enlace, ir a "Create an organization", conectar Phantom (devnet, con ~0.05 SOL), poner dos wallets más, y crear.
4. Comprobar que `/orgs/<id>` muestra "2 of 3" y el enlace del explorador con 3 miembros.

## C2b · Prueba de control de wallet: ENTREGADO
El hueco: en C2 el servidor comparaba la wallet declarada por el cliente con los miembros de la multisig, pero no probaba que el usuario la controlara. Al revisarlo encontré además uno peor, que corregí aquí: `create_organization()` era ejecutable por cualquier usuario autenticado directamente contra la API de Supabase con su propia sesión, así que la verificación de cadena de `/api/orgs` se podía saltear llamando a la función a mano.

Qué hace ahora (todo en `supabase/migrations/0001_init.sql` y `src/server/walletProof.ts`):
- Desafío de un solo uso: `POST /api/wallet/challenge` emite un nonce aleatorio de 64 hex que vence a los 5 minutos, atado a usuario + wallet + propósito (`register-organization` o `claim-admin`). Máximo 20 pendientes por usuario. La tabla `wallet_nonces` no es legible ni escribible por clientes.
- Mensaje firmado: incluye dominio, wallet, nonce, propósito, emisión y vencimiento, y aclara que no mueve fondos. El servidor lo reconstruye con sus propios registros; el cliente nunca lo envía.
- Verificación: el servidor quema el nonce con una única sentencia atómica (de N usos concurrentes gana exactamente uno) y verifica la firma ed25519 con `ChainReader.verifyMessageSignature` (tweetnacl en Solana). Un intento fallido también quema el nonce.
- Sin prueba válida no hay admin: `members` exige `wallet_verified_at` para `role = 'admin'` (constraint), y esa columna solo la fija el servidor (trigger). Las funciones `create_organization`, `claim_admin`, `issue_wallet_nonce` y `consume_wallet_nonce` son solo del `service_role`, y los admins ya no pueden crear, promover, editar ni borrar admins desde el cliente (políticas de `members`).
- Orden en `POST /api/orgs`: primero lectura de la cadena (miembros, umbral y bóveda salen de la cadena), después la prueba de firma. Si la multisig todavía no se puede leer, el nonce no se quema y el cliente reintenta con el mismo.
- Nuevo flujo "Join as admin" (`/orgs/join`, `POST /api/orgs/claim-admin`): los otros miembros de la multisig se hacen admin con el mismo mecanismo (wallet en la multisig on-chain + firma).
- Verificación contra la cadena en cada acción sensible: `assertOnChainAdmin` relee los miembros de la multisig en cada acción de administración y falla cerrado si la cadena no se puede leer o si la wallet ya no es miembro, aunque la base diga admin.

Pruebas pedidas (todas pasan): nonce reutilizado, nonce vencido, firma de otra wallet y wallet que está en la multisig pero no firmó, tanto a nivel lógica (`walletProof.test.ts`, con reloj inyectado) como en la base (`rls.test.ts`: reuso, vencimiento, otro usuario/wallet/propósito, concurrencia, tope de pendientes, clientes sin acceso a la tabla). Además: dominio alterado, mensaje distinto, firma vacía, 4 envíos concurrentes de la misma prueba. Verificación por mutación: quitar la marca de "usado" rompe 2 pruebas; quitar el vencimiento rompe 1.
En la red real (devnet) pasaron los contratos nuevos del puerto: firma de mensaje de la wallet correcta, rechazo de la firma de otra wallet miembro de la misma tesorería, y de mensaje distinto o basura.

Cambios sobre el puerto: `WalletPort.signMessage`, `ChainReader.verifyMessageSignature`, y `listIncomingTransfers({ beforeSignature })` (paginar hacia atrás; lo usa C3).

Límites conocidos:
- La prueba confirma control de la wallet en el momento del registro. Si más adelante alguien cambia de wallet, hay que repetir la prueba (no hay sesión de wallet persistente).
- El dominio firmado sale de `x-forwarded-host` o del host de la petición; en Vercel lo fija la plataforma.
- Sin Supabase real no pude ejecutar el flujo completo (migración, rutas y Phantom): sigue pendiente tu paso de aplicar la migración (ahora actualizada: si ya aplicaste la anterior, hay que reaplicarla en un proyecto limpio o borrar las tablas, porque cambió el esquema). _(Actualizado: la migración se aplicó y el flujo se probó con Supabase y Phantom reales; ver "C5 validado".)_

## C3 · Ingresos y fondos: ENTREGADO (verificado contra devnet y probado por Emilio con Supabase real; ver "Ajustes tras la primera prueba real")
Entregado:
- `src/server/syncIncomes.ts`: lee los depósitos de la bóveda con `ChainReader.listIncomingTransfers` (en Solana se calcula por diferencia de saldos de token de la cuenta de la bóveda en cada transacción confirmada, no por instrucciones; el remitente es quien perdió saldo) y guarda cada uno una sola vez. Idempotente por firma: restricción `unique (org_id, chain_signature)` + `ON CONFLICT DO NOTHING`, y además solo mira lo más nuevo que el último ingreso guardado. Pagina hacia atrás con `beforeSignature` hasta agotar el historial.
- Decisión de diseño: si el historial supera el tope de páginas (50 de 100 transferencias) el sync FALLA sin guardar nada (`SyncTooLargeError`). Mi primera versión guardaba lo más nuevo y cortaba, lo que habría dejado huecos permanentes (nunca recupera lo más viejo); lo encontré porque mi propia prueba era demasiado débil, y la corregí con una prueba que exige que no se guarde nada parcial.
- `POST /api/orgs/[id]/sync`: lo puede llamar cualquier miembro; una sola ejecución por organización a la vez y un resultado de menos de 4 s se reutiliza (`SingleFlight`), así que varias pantallas abiertas cuestan un escaneo, no uno cada una.
- Pantalla `/orgs/[id]/incomes`: consulta cada ~10 s mientras está abierta y visible, más botón "Sync now"; ingresos "sin asignar" con enlace al explorador; fondos con su presupuesto (suma de ingresos asignados, en BigInt, mostrado como "USDC (devnet)"); crear fondo; asignar un ingreso a un fondo con la etiqueta del pagador.
- Acciones de administración (`POST .../funds`, `POST .../incomes/[incomeId]/assign`): relee en cada llamada, desde la cadena, que la wallet verificada del admin siga siendo miembro de la multisig (`getAdminContext`), y escribe con la sesión del usuario, o sea bajo RLS (doble barrera). Un ingreso se asigna una sola vez; no se puede mover después (hacerlo podría dejar un fondo con más obligaciones que presupuesto).
- Migración: `incomes.block_time` (hora de la cadena), inmutable salvo para el servidor.

Evidencia en devnet (`scripts/c3-sync-check.ts`, sync real contra la bóveda de C0):
- Primer sync: encontró el depósito de 3000 USDC (devnet) de C0. Segundo sync: 0 nuevos.
- Envié 12.345678 USDC (devnet) a la bóveda: https://explorer.solana.com/tx/9KJNs96PmTPH7ooMePevfMKiVZgCqiRjPjgy8VYF8PfZCCtNVSgCYzBmtB2P5E9k63eAg8HLxoenaYvuodMfYRK?cluster=devnet
  El ingreso apareció a los 11.2 s (incluye 4 reintentos por 429 del RPC público), con monto y remitente correctos. Sincronizar de nuevo: 0 duplicados. Asignado a un fondo, el presupuesto pasa de 0 a 12.345678 y los 3000 siguen sin asignar.
- Pruebas automáticas: 16 de sync (incluye concurrencia, paginación, historial gigante, errores de cadena), 2 del almacenamiento Supabase (ON CONFLICT y errores), 2 de SingleFlight, y en la base: duplicado de firma rechazado, mismo `signature` en otra organización permitido, admin asigna pero no puede tocar monto ni `block_time`.

Qué NO se verificó (necesita tu Supabase):
- La ruta `/api/orgs/[id]/sync`, la pantalla y los formularios corriendo contra Supabase real: la lógica está probada, el cableado HTTP/UI no se ejecutó de punta a punta (solo compila, pasa lint y renderiza las páginas públicas).
- La latencia real con la pantalla abierta: en el script salió 11.2 s; con la pantalla, el peor caso es ~10 s de intervalo + confirmación + escaneo, o sea un poco más; sigue siendo menor que los 30 s pedidos con margen, pero no lo medí en la pantalla.
- El RPC público devuelve 429 con frecuencia (aparecen reintentos en el script). Un RPC propio en `NEXT_PUBLIC_SOLANA_RPC_URL` lo mejora.

Para probarlo (tuyo):
1. La migración cambió desde C2 (nonces, funciones solo de `service_role`, `block_time`...). Si ya aplicaste la anterior: en el SQL Editor corré `supabase/dev-reset.sql` (DESTRUCTIVO, solo desarrollo) y luego `supabase/migrations/0001_init.sql` completo. Si no aplicaste ninguna, solo la segunda.
2. Confirmá que `SUPABASE_SERVICE_ROLE_KEY` está en Vercel (la usa el servidor para el sync y para registrar organizaciones).
3. Creá la organización (firmará un mensaje en Phantom además de crear la multisig), abrí "Incomes and funds", enviá tokens de prueba a la bóveda y comprobá que aparece "sin asignar" en menos de 30 s.

## C4-lite · Solicitud con recibo, todo manual: ENTREGADO (la lectura con IA llegó después, en C4b)
Alcance (acordado): formulario de solicitud, archivo al bucket privado con la sesión del usuario, SHA-256 en el servidor y todos los campos del recibo a mano. `ReceiptReader` está definido con una implementación vacía; no hay llamadas a la API de Anthropic.
- Formulario `/orgs/[id]/expenses`: fondo, concepto, monto a pagar (se escribe en decimales, se convierte a unidades mínimas con BigInt y se muestra el entero), wallet de pago, archivo (JPG, PNG o PDF, máx. 5 MB) y los campos del recibo: proveedor, monto del recibo, moneda, fecha y categoría (lista fija en `domain/categories.ts` para que el reporte agrupe bien). Si el monto del recibo difiere del solicitado, avisa en el formulario y queda marcado en la lista y en el detalle.
- Flujo: (1) `POST /api/orgs/[id]/expenses` valida todo y crea la solicitud; (2) el navegador sube el archivo directo al bucket con su sesión (así no choca con el tope de ~4.5 MB por petición de las funciones de Vercel, que impediría llegar a 5 MB); (3) `POST .../receipt`: el SERVIDOR relee el objeto con la sesión del usuario, valida el tipo REAL por los primeros bytes (no por el nombre ni por lo que declara el navegador) y el tamaño, calcula el SHA-256 y lo guarda. Un archivo que no pasa se borra del bucket y no se guarda nada.
- La base impide falsificar el hash: `receipt_sha256`, `receipt_path` y `ai_status` solo los escribe el servidor (trigger), y una solicitud nueva no puede nacer con ellos. El bucket está limitado en la propia migración a 5 MB y a image/jpeg, image/png y application/pdf, y solo se puede subir un recibo a un gasto todavía pendiente y sin recibo.
- `ReceiptReader` (`src/ai/receiptReader.ts`): interfaz + `UnavailableReceiptReader`, que responde "no disponible" y deja el flujo manual. Incluso una futura lectura "ok" solo prellena el formulario: el estado queda `manual` hasta que una persona confirme. Una regla de ESLint impide que `src/ai` importe código de cadena, de servidor o de base de datos (regla 6: la IA sugiere, no actúa), con prueba automática.
- Pruebas nuevas: tipo y tamaño (JPG/PNG/PDF aceptados; GIF, SVG, ejecutable, texto y vacío rechazados; un `.exe` declarado como PDF rechazado; exactamente 5 MB pasa y 5 MB + 1 byte falla), nombres de archivo y rutas (traversal, carpetas, acentos, emoji), hash contra un vector calculado aparte con `sha256sum` (`79707ed6...b40b6c`), finalización (borra lo inválido, no guarda nada, ruta ajena, ya adjunto, lector que falla), campos manuales y su validación.
- Bugs que encontraron las pruebas: un monto como `"1.5"` hacía lanzar una excepción en la validación (habría sido un 500), y los acentos de los nombres de archivo se rompían (`ñ` → `n-`). Corregidos.

Cómo probé el RLS del bucket entre organizaciones con dos usuarios:
1. Método: la migración REAL corre sobre Postgres en memoria (PGlite), con un stub mínimo de `auth` y `storage`. Cada usuario se simula con `request.jwt.claim.sub` y `set role authenticated`, igual que hace Supabase con el JWT.
2. Usuarios: Alice (admin) y Bob y Bobby (solicitantes) de la organización A, Dave (admin) de la B, Carol (lectora) y Eve (sin organización). Hay objetos reales en `org/gasto/archivo` de las dos organizaciones.
3. Qué se intenta: Dave sube a la carpeta de A, sube bajo el id de A con un gasto suyo, lee los recibos de A y lista el bucket; Bob lee el recibo de Bobby; Carol (lectora) sube; un anónimo lee; cualquiera sobrescribe o borra; subir a un gasto rechazado o que ya tiene recibo. Todo lo ajeno devuelve 0 filas o error; lo propio funciona.
4. Resultado: 69 pruebas de RLS en verde. Verificado por mutación sobre el bucket: abrir la política de lectura (`receipts_select`) hace fallar 3 pruebas, y quitar la condición de "gasto pendiente y sin recibo" de la política de subida hace fallar 1.
5. Límite: el stub de `storage` NO es el de Supabase. Para probar contra el real escribí `scripts/check-storage-rls.ts` (15 comprobaciones con dos usuarios temporales de dos organizaciones, incluidas subida cruzada, lectura cruzada, enlace firmado, listado, anónimo, URL pública, sobrescritura, borrado, GIF y archivo de más de 5 MB; limpia todo al terminar). NO lo corrí porque necesita tus claves: `NEXT_PUBLIC_SUPABASE_URL=... NEXT_PUBLIC_SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... pnpm tsx scripts/check-storage-rls.ts`.

NO verificado: rutas y formulario corriendo contra Supabase real (compilan y su lógica está probada); la subida directa del navegador al bucket; el script anterior.

## C5 · Propuesta, aprobación, ejecución y verificación: ENTREGADO y verificado de punta a punta en devnet (la interfaz la validó Emilio: ver "C5 validado")
Flujo (todo en `src/server/proposals.ts`, con las escrituras en funciones atómicas de la base que solo ejecuta el `service_role`):
1. Proponer (`.../propose/prepare` y `.../propose/register`): un admin (releído contra la multisig on-chain) pide qué firmar. El servidor BLOQUEA si el libre del fondo o el libre de la bóveda quedaría `< 0` (con -1 unidad bloquea, con 0 permite; la propia solicitud ya cuenta como obligación abierta) y exige recibo adjunto. El navegador crea la propuesta con Phantom (el hash del recibo va de memo). Antes de guardarla, el servidor vuelve a comprobar la liquidez y lee la propuesta de la cadena: solo la registra si paga exactamente el destinatario, el monto, el token y el memo de la solicitud. Una sola propuesta on-chain no puede servir a dos solicitudes.
2. Aprobar y rechazar: pantalla `/orgs/[id]/expenses/[eid]` con el estado leído de la cadena (quién aprobó, "k de n"), botones Aprobar/Rechazar con Phantom para miembros de la multisig que aún no votaron, y consulta cada ~10 s mientras espera. Con 1 aprobación no se puede ejecutar; con 2 pasa a "aprobado".
3. Ejecutar: cualquier miembro de la multisig ejecuta con Phantom al llegar al umbral (así funciona Squads).
4. Verificar: `verifyAndMarkPaid` es el único camino a `pagado`. Exige que la propuesta figure ejecutada en la cadena, que la firma sea la de esa ejecución, y que `verifyPayment` confirme con compromiso `confirmed`: transacción exitosa, de ESTA multisig, token correcto, monto y destinatario exactos por diferencia de saldos (la bóveda perdió ese monto y el destinatario lo recibió), y el memo del recibo. Solo entonces `mark_expense_paid` guarda en una sola transacción `execute_signature`, `verified_at` y el estado `pagado`. La interfaz solo muestra "Paid · verified on-chain" cuando la base dice `pagado`.

Hallazgos de seguridad de esta etapa (corregidos):
- Propuesta hostil: una propuesta puede contener la transferencia de tokens correcta MÁS una transferencia de SOL escondida fuera de la bóveda (o llamar a otro programa). Si el servidor solo comparara destinatario y monto, la aprobaría. Nuevo `ChainReader.getProposalDetails` decodifica la propuesta y la RECHAZA si hace algo más que un pago simple (una sola TransferChecked del activo de la tesorería, la creación de la cuenta del destinatario y un memo). Probado en devnet con una propuesta hostil real.
- Un pago ya hecho no puede pagar otra solicitud: con mismo destinatario, monto y recibo, la firma de OTRA ejecución pasaría `verifyPayment`. Por eso el verificador exige que la propuesta de ESTA solicitud esté ejecutada en la cadena y que la firma sea la suya, y un índice único impide usar una firma dos veces. Lo encontré porque una mutación (quitar esa comprobación) NO rompía ninguna prueba; escribí la prueba que faltaba.
- La base ya no deja que un admin cambie estados a mano: desde el cliente solo se puede rechazar una solicitud pendiente; propuesto, aprobado y pagado salen de funciones del servidor. `proposals` y `signatures` no se pueden escribir desde el cliente.

Cambios sobre el puerto: `ChainReader.getProposalDetails(t, p) -> { to, amountUnits, assetId, memo? }`.

Evidencia en devnet (`scripts/c5-e2e.ts`, adaptadores reales y lógica real del servidor; 20 comprobaciones, todas PASS):
- Multisig 6kipQnM6Ad1dp3H4w3vqCbdV9PaYgb8Cqkjo2jDvg3ab, bóveda 9peyNFN7ed7AiGBC2ehAn3ig3APZzPg7n525KH1gpibs, 2 de 3, fondeada con 5 USDC (devnet).
- Liquidez en el límite exacto sobre el saldo real: presupuesto 999999 para un pago de 1000000 BLOQUEA; 1000000 PERMITE.
- Propuesta #1 registrada con memo; la propuesta hostil (con SOL escondido) fue RECHAZADA y no quedó nada guardado.
- Con 1 aprobación la cadena rechaza ejecutar; con 2, ejecuta: https://explorer.solana.com/tx/5Ax1KaE38mzg2YFittEC98cJG8r53gF8GvkM3jxThyytgcDN2GhiaqL9Ky1Voe6fS7KqZ319gBSM6FdKiqh67xsz?cluster=devnet
- Sobre esa transacción real, `verifyPayment` RECHAZA: monto +1 unidad, otro memo, otro destinatario y la vista de otra multisig. Antes de verificar la solicitud NO está pagada; al verificar pasa a `pagado` con firma y hora, y el saldo de la bóveda baja de 5 a 4.
- Prueba de contrato `getProposalDetails` en devnet: pasa.

Pruebas automáticas nuevas: 34 de la lógica del servidor (liquidez -1/0/+1 en fondo y bóveda, reserva, obligaciones de otros fondos, propuestas que no coinciden, 1 vs 2 aprobaciones, transacción fallida SIMULADA, monto distinto SIMULADO, destinatario o memo distintos, error de lectura, reutilización de un pago, idempotencia) contra los dos modelos de cadena (aprobaciones on-chain y firmas off-chain); 10 del decodificador de propuestas (incluye la hostil, dos transferencias, otro programa, otro token, decimales, autoridad, lookup tables); 8 de `verifyPayment` de Solana con transacciones simuladas; 6 nuevas de RLS sobre las funciones del servidor y las transiciones; y las de ESLint. Verificado por mutación: ignorar el resultado de `verifyPayment` rompe 6 pruebas, ignorar el monto al registrar rompe 1, y las dos comprobaciones del verificador que mi primera versión no cubría rompen 1 cada una tras agregar su prueba.
Estado: `pnpm lint && pnpm typecheck && pnpm test` en verde (343 pasan, 25 son de devnet y quedan omitidas), `pnpm build` en verde.

NO verificado (necesita tu Supabase y Phantom):
- La interfaz y las rutas HTTP corriendo contra Supabase real: la lógica y la base están probadas por separado, pero el cableado completo (pantalla, `fetch`, funciones RPC de Supabase) no se ejecutó junta. Es lo primero que probaría.
- Que las funciones `register_proposal`, `advance_expense` y `mark_expense_paid` se invoquen bien desde `supabase-js` (el nombre y los tipos de los argumentos los probé en PGlite y con un stub, no contra el servidor real).
- Phantom firmando las transacciones de proponer, aprobar y ejecutar desde la pantalla: los mismos adaptadores sí corrieron en devnet con claves del repositorio.

Decisiones y límites que conviene que conozcas:
- Si la verificación falla (transacción fallida, monto distinto), la solicitud queda `aprobado`, sigue contando como obligación abierta, y el motivo queda en `events` (`payment.verification_failed`). No hay pantalla ni flujo para resolverlo; habría que decidirlo a mano.
- Si un admin crea la propuesta on-chain y el registro es rechazado (no coincide, o ya cambió la liquidez), la propuesta queda huérfana en la cadena: la pantalla avisa su número para que nadie la apruebe. No hay forma de cancelarla desde la app.
- En Squads un miembro puede cambiar su voto; la pantalla oculta los botones una vez que votaste.
- La migración cambió de nuevo: corré `supabase/dev-reset.sql` (DESTRUCTIVO, solo desarrollo) y luego `supabase/migrations/0001_init.sql` completo.

## Ajustes tras la primera prueba real de C3/C4 (observaciones de Emilio)
Qué funcionó en su prueba con Supabase y Phantom reales (lo que yo no podía verificar): el ingreso de 50 apareció "sin asignar" unos 2 s después de abrir la página, se asignó a un fondo nuevo con 50 de presupuesto, y una solicitud de 5 con recibo PNG quedó en "Requested" con el SHA-256 igual al del archivo.
- "Who paid?" era obligatorio al asignar un ingreso. Ahora es opcional (queda `null`; la lista muestra el remitente abreviado).
- La página de fondos solo mostraba el presupuesto. Ahora muestra Asignado, Pagado, Reservado por solicitudes y Libre (`fundSummary`, 3 pruebas nuevas), y avisa si un fondo tiene más solicitudes abiertas que dinero. Solo para admin y lector, que leen todas las solicitudes; el solicitante ve únicamente el presupuesto, porque por RLS solo ve las suyas y un "libre" calculado con eso sería incorrecto.
- La pantalla de aprobaciones ahora muestra el número de la propuesta on-chain y la dirección de la multisig.
- Herramienta `scripts/approve-as-admin-a.ts`: pone la aprobación de admin-a (llave de prueba de `.keys/`) en una propuesta existente. SOLO aprueba. Lee de la cadena qué paga la propuesta y se niega si no coincide con lo esperado (destinatario, monto, token, memo), si no está activa, si admin-a ya votó o si decodificar la propuesta falla. Sin `--yes` es un ensayo. Probada en devnet sobre una propuesta de prueba (#6 de la multisig de C0, que quedó con 1 de 2 aprobaciones, sin ejecutar).

## C5 validado por Emilio contra Supabase y Phantom reales
Ejecutó la propuesta #1 desde la pantalla con Phantom (admin-b): "Paid · verified on-chain", verificado 3:44:01 PM, sin el aviso de "NOT marked as paid". Tx: https://explorer.solana.com/tx/64W44hwKtVLqAg7NkDH8UJfWuwuuFWoK8Bur8a2SZBc6Hvmdey44qN5uW1oe3WnYoV9w9cRxKZWtk9EHjJ7at94z?cluster=devnet
Fondo "Operaciones prueba": Asignado 50, Pagado 5, Reservado 0, Libre 45. Es decir, el flujo completo de C5 (proponer, 2 de 3 aprobaciones, ejecutar, verificar en la cadena, "pagado") quedó probado de punta a punta con la base y la wallet reales. La segunda firma (admin-a) la puse con `scripts/approve-as-admin-a.ts` tras verificar en seco lo que pagaba la propuesta (multisig 88SJ5mBdh22xxMxXui9ay5kLDhLqiHkgbs77EpY2XUxL, propuesta #1): https://explorer.solana.com/tx/2yFt45YEgnev6sxUmV2za9zTPmPincCh6AnwunBvCfxoadJ8uPEGuuuBDg9oV84MrCTWBcYF9tujvZ2vPEHXBxt8?cluster=devnet

## C6 · Reporte del fondo y página pública: ENTREGADO; el resumen con IA sigue sin proveedor
Entregado:
- Reporte: sale de la función pura `buildFundReport` (ya existía y está probada). Nuevo `loadPublicReport` lo arma con una lista permitida de campos: nombre del fondo y de la organización, totales (recibido, pagado, reservado, saldo, libre), gasto por categoría, pagos verificados (monto, categoría, firma con enlace al explorador, hash SHA-256 del recibo, fecha de verificación) e ingresos (monto y firma con enlace). Las consultas ni siquiera piden concepto, proveedor, solicitante, dirección de pago, ruta del archivo, etiqueta del pagador, descripción del fondo ni dirección de origen, así que no pueden filtrarse.
- Página pública `/r/[fundId]` (sin cuenta, solo lectura, `noindex`): usa la clave de servicio solo en el servidor y solo muestra el fondo si `public_report` es verdadero. Un fondo privado y uno inexistente dan exactamente la misma respuesta (404).
- Página interna `/orgs/[id]/funds/[fundId]` (admin y lector): el mismo reporte aunque el fondo sea privado, más el interruptor "Public report" (solo admin, releído contra la multisig on-chain en cada cambio; queda en `events`). Enlace "Report" en cada fondo.
- Resumen: `describeReport` (determinista, calculado solo de las cifras) y la interfaz `ReportSummarizer`. A un resumidor de IA solo le llegan cifras ya calculadas (`SummaryFigures`: ni nombres, ni conceptos, ni firmas). Su texto solo se acepta si pasa `guardSummary`: no puede mencionar ningún número que no esté en las cifras, ni enlaces ni marcado, y debe ser un párrafo corto. La etiqueta "Resumen generado con IA" aparece SOLO cuando el texto vino de una IA y pasó el guardia; si no, se muestra el texto determinista sin etiqueta (no se rotula como IA algo que no lo es).

Pruebas (todas en verde, 367 en total): "reporte = libro" con las cifras de un ejemplo y con 300 libros aleatorios contrastados con un cálculo de referencia independiente (ingreso - pagado = saldo, saldo - reservado = libre, categorías y pagos suman, ingresos suman); no filtración con datos envenenados a propósito (nombres, concepto, proveedor, dirección de pago, ruta de archivo, remitente, etiqueta, descripción: ninguno aparece, y la forma del resultado es exactamente la permitida); fondo privado = inexistente; no se mezclan otros fondos ni otras organizaciones; la guarda del resumen (acepta formatos de las cifras, rechaza números inventados, enlaces y marcado); la etiqueta de IA solo cuando corresponde; la vista renderizada no tiene `<main>`, ni enlaces a archivos de recibo; y en la base, solo un admin puede cambiar `public_report`. Verificado por mutación: copiar las filas enteras en vez de campo por campo hace fallar 2 pruebas de filtración.

NO hecho: el resumen con un modelo real. Falta (1) tu OK, porque en C4 acordamos no llamar a la API de Anthropic todavía, y (2) `ANTHROPIC_API_KEY` (sensible) y `AI_MODEL` en Vercel. Con eso escribo el proveedor detrás de `ReportSummarizer`; el guardia y el respaldo ya están probados. Hasta entonces la página muestra el resumen determinista sin etiqueta. _(Actualizado: la clave y el modelo ya están en Vercel y se usan para leer recibos desde C4b; el resumen del reporte sigue sin conectarse a un modelo y queda en el roadmap.)_

NO verificado (necesita tu Supabase): la página pública y la interna con datos reales. Probarlo: en el reporte interno de un fondo, "Make public", y abrir el enlace en una ventana privada sin sesión.

Límites que conviene que conozcas:
- Los enlaces al explorador son lo que se pidió ("firmas con enlace al explorador"), y en la cadena cualquiera puede ver desde ahí el destinatario y el monto de cada pago. Que la página no muestre nombres no oculta la dirección de la wallet que recibió: es público por naturaleza de la cadena.
- El nombre de la organización y del fondo sí se muestran. Conviene no poner datos personales ahí antes de publicar.
- Para un fondo inexistente o privado la respuesta HTTP es 200 con el contenido de "404" (la página hace streaming y ya envió la cabecera cuando detecta que no existe). Indistinguibles entre sí; con `noindex` no afecta a buscadores.
- El reporte interno solo se ofrece a admin y lector, porque un solicitante solo ve sus propias solicitudes y su "reporte" sería incorrecto.

## C7 · Demo, marca y README: ENTREGADO (seed y depósito corridos contra Supabase y devnet reales; las tres firmas de Phantom las hace quien presenta)
Sin el resumen con IA, como se pidió: el reporte sigue con el resumen determinista y sin la etiqueta de IA.

Nombres: todo dato de la demo es ficticio y genérico, sin personas, empresas ni correos reales: "Orbit Community (demo)", patrocinador "Acme Sponsor (demo)", fondo "Community Event (demo)", solicitante "Requester (demo)", "Admin A/B/C (demo)", proveedor "Venue Demo SA". Todos llevan la marca "(demo)" (una prueba lo exige y también que no haya correos ni teléfonos). Se quitaron ZEEK, BAF y los nombres de pila de la interfaz, el seed, las pruebas, el README y `CLAUDE.md`. Los registros históricos de este archivo no los mencionan.

1. Seed repetible (`pnpm seed:demo`, `pnpm reset:demo`, `pnpm demo:deposit`, `pnpm demo:cosign`):
   - `seed:demo` reinicia la demo anterior (borra la organización demo, su solicitud y su recibo del bucket), crea una multisig 2 de 3 NUEVA en devnet con las claves de prueba, la organización con Admin B (la wallet de Phantom) como tu usuario, Admin A y Admin C, el fondo sin dinero, y la solicitud del solicitante con un recibo PDF generado en código y determinista (SHA-256 fijo, quedó anotado en el README). Escribe `.keys/demo-state.json`. No hace el ingreso del patrocinador: es el primer momento de la demo.
   - `demo:deposit` hace el pago del patrocinador (3000 USDC devnet). `demo:cosign` pone la 2.ª aprobación de admin-a SIN argumentos: busca en la cadena la propuesta que paga exactamente la solicitud (destinatario, monto, hash del recibo), la verifica y solo entonces aprueba; nunca ejecuta.
   - Migración nueva `0002_demo_purge.sql` (hay que aplicarla después de la 0001, sin rehacer nada): el trigger de solo-escritura de `events` impedía borrar CUALQUIER organización que tuviera eventos, así que el reinicio no era posible. La función `purge_demo_organization` es el único camino, solo para el `service_role` y solo para nombres que terminan en "(demo)". 5 pruebas de RLS nuevas: una organización real no se puede borrar ni purgar, ni siquiera con el rol de servicio.
   - La lógica del seed (orden, repetibilidad, que quede UNA sola organización demo, que el hash guardado sea el de los bytes subidos, que el reinicio no toque organizaciones reales, que no haya datos personales) está probada con una base en memoria. La parte que habla con Supabase (`scripts/lib/demoSupabase.ts`) NO está ejecutada contra un Supabase real.
2. Pulido visual con los tokens: fuentes Inter Tight, DM Sans y DM Mono (la spec final; `CLAUDE.md` seguía diciendo Geist y se corrigió); cifras tabulares; etiquetas DM Mono en mayúscula; cabecera con el `<Logo>`; landing con hero (degradado ocean→sky provisional con TODO para la foto de cielo), tarjetas flotantes con perspectiva leve (desactivada con `prefers-reduced-motion`), una sola forma lima al 10 % de opacidad, y el wordmark gigante recortado en el pie; chips de estado con la forma lima como glifo; stepper de aprobaciones con las tres formas (rellena = aprobada, contorno = pendiente, lima = ejecutada); estados vacíos y de error con el mismo componente (`not-found` y `error`); reporte interno y público reescritos; un token `danger` para errores (reemplaza `text-red-700`, que no era de la marca). Isotipo: el SVG maestro sin tocar, fijado por una prueba que compara los dos trazos y el viewBox byte a byte con el original, más que ninguna variante agrega contorno, sombra ni degradado y que nunca baja de 16 px. `<Logo variant="primary|mono|negative|mark">` cambia solo el fill. Favicon: `icon.png` de 32 px y `icon.svg` (el isotipo maestro), más `apple-icon.png` de 180 px sobre ocean. Revisado a ojo con capturas de landing (escritorio y celular), login, formularios, 404, reporte con datos de ejemplo y todas las variantes de los componentes; sin desbordes horizontales.
3. `README.md`: instalar, variables de entorno sin valores (tabla), migraciones, scripts de devnet, la demo y la sección "Demo de 3 minutos" con el guion en tabla y la cifra exacta de cada pantalla. Esas cifras salen de `demoScreens()` (el mismo código de dominio que usa la app) y una prueba falla si el README y el código dejan de coincidir; además comprueba que los comandos citados existan en `package.json` y que cada variable de `.env.example` esté documentada.
4. Recorrido en devnet. HECHO la parte de cadena y servidor (`pnpm demo:rehearsal`, adaptadores reales de Solana y lógica real del servidor, base en memoria). PENDIENTE las pantallas y Supabase (necesito valores tuyos, ver abajo). Última corrida, tiempos reales: _(Actualizado: el seed y el depósito corrieron después contra Supabase y devnet reales, ver abajo.)_

   | Paso | Segundos |
   | --- | --- |
   | Dejar fondeados a los admins de prueba | 0.2 |
   | Crear la multisig 2 de 3 en devnet (Squads) | 1.1 |
   | Seed: organización, admins, fondo, solicitud y recibo (en memoria) | 1.1 |
   | El patrocinador paga 3000 USDC (devnet) | 1.0 |
   | La app detecta el ingreso | 0.4 |
   | Proponer ANTES de asignar: bloqueado, libre -1000 | 0.0 |
   | Asignar y proponer: permitido | 0.0 |
   | 1.ª firma: crear la propuesta (Admin B) | 1.1 |
   | Servidor: comprobar en la cadena que paga lo pedido y registrarla | 0.1 |
   | 2.ª firma: Admin B aprueba (1 de 2) | 1.0 |
   | `demo:cosign`: admin-a verifica y aprueba (2 de 2) | 8.9 |
   | 3.ª firma: Admin B ejecuta | 2.0 |
   | Servidor: verificar en la cadena y marcar pagado | 0.4 |
   | **Total (13 pasos cronometrados)** | **16.4** |

   El ensayo tiene 11 comprobaciones. La primera corrida FALLÓ tras 3 comprobaciones por el bug de los números negativos (abajo). Las dos siguientes pasaron las 11: 15.5 s con los nombres viejos y 16.4 s con los nombres nuevos (la tabla es la de esta última). Quedó verificado en la red real: el ingreso se detecta y no se duplica, la propuesta se bloquea con libre exactamente -1000 y se permite al asignar, la propuesta se registra solo si la cadena confirma que paga lo pedido, 1 aprobación + admin-a = 2 de 2, la verificación marca pagado, la bóveda queda en 2000 y la wallet del solicitante recibió exactamente 1000.
   Lo que estos tiempos NO incluyen: lo que tarda una persona en tocar Phantom y leer (cada firma pide una confirmación humana), la carga de pantallas, ni el intervalo de consulta de la pantalla de ingresos (cada ~10 s, así que el ingreso puede tardar hasta ~10 s más en aparecer).

Lo que falló o quedó frágil (encontrado en C7):
- Bug real de la aplicación, ya corregido: `formatUnits` rechazaba cantidades negativas como texto. La demo empieza con un libre de -1000, de modo que la tarjeta del fondo en "Incomes and funds", el mensaje "propuesta bloqueada" y el reporte de un fondo sobrecomprometido habrían fallado justo en el momento central. Mis pruebas no lo vieron porque usaban `bigint`; lo encontró el ensayo. Corregido con pruebas para el texto negativo, el reporte con cifras negativas y la guarda del resumen.
- Comprobaciones vacías que yo mismo había escrito en el ensayo (una terminaba en `|| true`, otra era `check(..., true)`): las reemplacé por comprobaciones reales.
- El paso de `demo:cosign` tarda ~9 s en vez de ~1 s: hace varias lecturas seguidas y el RPC público de devnet devuelve 429, que se reintentan con espera. Con un RPC propio en `NEXT_PUBLIC_SOLANA_RPC_URL` debería bajar. Es lo más lento de la demo.
- `seed:demo` crea una multisig nueva en cada corrida (~0.03 SOL de devnet de `admin-a`); si se acaba el SOL hay que pedir más en faucet.solana.com. Al payer le quedan ~0.66 SOL.
- El seed del lado del servidor omite el desafío de firma de wallet (es el servidor actuando como tal); en la aplicación nadie se vuelve admin sin firmar.
- La demo exige 3 firmas de Phantom y 2 comandos de terminal (`demo:deposit` y `demo:cosign`). El de `cosign` queda fuera de la app; la alternativa es importar la clave de admin-a en otro perfil de Phantom.
- Caché local de Next: tras cambiar `globals.css`, `pnpm build` reutilizó un CSS viejo y la interfaz se veía sin estilos globales hasta borrar `.next`. Solo afecta compilaciones locales; Vercel construye desde cero.
- Un fondo privado o inexistente responde HTTP 200 con el contenido de "404" (streaming); sigue siendo igual para ambos.
- Las capturas son de un servidor local sin Supabase (la landing muestra "Supabase is not configured"); no vi las pantallas autenticadas con datos reales.

Corrida real contra tu Supabase y devnet (hecha después de que cargaras la URL, la clave anon, `DEMO_ADMIN_EMAIL` y la clave de servicio, y aplicaras la 0002):
- `pnpm seed:demo`: 5.6 s (reinicio 0 organizaciones previas; multisig 2 de 3 nueva en devnet; organización, fondo, solicitud y recibo con SHA-256 `ca5d7bf2…3ca8`, el fijado). Repetido una segunda vez: "reset: 1 previous demo organization(s) removed" y quedó UNA sola organización demo, 6.5 s en total. El reinicio funciona de verdad con la 0002.
- `pnpm demo:deposit`: 2.3 s (pago del patrocinador de 3000 USDC devnet, confirmado en 1.4 s). Quedó listo el estado inicial de la demo para tu cuenta.
- Qué NO hice: recorrer las pantallas autenticadas con capturas, porque entrar exige tu sesión y las firmas de Phantom no son automatizables; las firmas (proponer, aprobar, ejecutar con Admin B) las hacés vos y `pnpm demo:cosign` pone la 2.ª aprobación.
- Frágil, encontrado acá: los scripts usan `fetch` de Node, que NO pasa por el proxy de salida del contenedor de esta sesión: sin `NODE_USE_ENV_PROXY=1` Supabase recibe la petición sin credencial inyectada y responde "permission denied for table organizations". En tu máquina, con tu clave de servicio en `.env.local`, no hace falta. La clave de servicio guardada en esta sesión no está en `.env.local` (ahí solo hay la anon y un marcador).

## Login con contraseña (rama `login-password`, mergeado en #2)
- `/login`: correo + contraseña como opción principal, con "Create an account" en la misma pantalla (`signUp` / `signInWithPassword`, mínimo 8). Con "Confirm email" desactivado `signUp` devuelve sesión y entra de inmediato; si Supabase no devolviera sesión se muestra "revisá tu correo". El magic link quedó como opción secundaria ("Prefer no password?").
- Aviso no bloqueante "Confirm your email" con botón "Resend" (`auth.resend`) bajo la cabecera cuando `email_confirmed_at` es nulo; si el envío falla (límite de envíos u otro) muestra un mensaje amable y nada se rompe. Se puede cerrar.
- Mensajes de error amables (`src/lib/authForm.ts`, con pruebas); `next` solo acepta rutas del mismo sitio. No probado contra Supabase real desde esta sesión.
- `safeNext(raw, origin)` rechaza barras invertidas y caracteres de control y exige que `new URL(raw, origin)` conserve el origen (login y `/auth/callback`); pruebas con `/\evil.com` y `/\\evil.com`. `/login?error=auth` ahora muestra "The link expired or was opened in another browser. Request a new one." (en inglés, como el resto de la interfaz).

## C4b · Lectura de recibos con IA (rama `c4b-receipt-ai`, mergeado en #1)
- `@anthropic-ai/sdk` 1.14.0; leí sus tipos en `node_modules` (bloques `document` para PDF e `image` para JPG/PNG, `system`, `max_tokens`) antes de usarlos.
- `AnthropicReceiptReader` (`src/ai/receiptReader.ts`): `getReceiptReader()` lo devuelve solo si hay `ANTHROPIC_API_KEY`; si no, el placeholder. Modelo de `AI_MODEL` (por defecto `claude-sonnet-5-5`). Timeout de 25 s, sin reintentos, sin herramientas.
- La salida pasa por zod: proveedor, monto (texto decimal), moneda, fecha, categoría (las del dominio; una desconocida pasa a "other") y confianza. Las claves de más se descartan. El monto se convierte con `parseDecimalToUnits` (BigInt) y el resultado lo vuelve a juzgar `receiptFieldsSchema`; ningún monto pasa por number.
- El prompt de sistema declara que el contenido del recibo es dato, no instrucción.
- Nuevo `POST /api/orgs/[id]/receipts/read` (`src/server/receiptRead.ts`): sin estado, solo admin o solicitante. El formulario lo llama al elegir el archivo y rellena solo los campos vacíos, todos editables, con la leyenda "Suggested by AI". Si el monto leído difiere del pedido, alerta visible. Cualquier fallo (sin clave, timeout, API, JSON inválido, ilegible, archivo > 4 MB) deja el formulario manual como estaba.
- `finalizeReceipt` ya no lee con IA (antes llamaba al lector y descartaba el resultado): lo guardado es siempre lo que la persona confirmó, `ai_status` sigue en `manual`.
- Pruebas: 21 nuevas (lector falso ok/falla/JSON inválido/monto distinto, inyección, montos sobre 2^53, logs sin clave). La prueba contra la API real con el recibo demo se salta sin `ANTHROPIC_API_KEY`; NO corrió aquí (la clave está solo en Vercel).
- Ajustes tras revisión: `max_tokens` 2048 y `output_config.effort: "low"` (existen en los tipos del SDK 1.14.0; si la API respondiera 400 por ese parámetro, quitarlo); tope de 20 lecturas por usuario y hora en memoria (`src/server/rateLimit.ts`, por instancia: freno de costo, no de seguridad), que responde "unavailable" sin llamar a Anthropic; la moneda sugerida solo reemplaza la inicial o vacía y se lista en "Filled".
- Límite conocido: Vercel acepta cuerpos de ~4.5 MB, por eso la lectura automática se limita a 4 MB; un recibo válido de 4–5 MB se escribe a mano.

## Invitaciones simples (rama `invites`, mergeado en #3)
Revisión aplicada. La 0003 ya estaba aplicada en Supabase (20261129000551) y NO se tocó: los cambios SQL van en `0004_invites_server_only.sql`, incremental e idempotente (hay una prueba que la aplica dos veces). La 0004 se aplicó después (confirmado por Emilio).
- Prueba de control del correo: con "Confirm email" desactivado, `email_confirmed_at` se llena al registrarse y no prueba nada. Una invitación se reclama solo si el correo está confirmado Y la sesión actual vino de un enlace por correo: el claim `amr` del JWT (`supabase.auth.getClaims()`) debe incluir `otp` o `magiclink` (`signedInByEmailLink`, `canClaimInvites` en `src/domain/invites.ts`). Con contraseña nunca se reclama. `claimInvitesFor(user, amr)` ni siquiera llama a la base si no se cumple. Se reclama en `/auth/callback` y en la portada, y en la portada solo si `has_pending_invite()` da true.
- Si hay una invitación pendiente y la sesión no vino de un enlace, el encabezado muestra "You have a pending invitation. Verify your email to accept." con un botón "Send me a link" que envía un enlace mágico al propio correo (`shouldCreateUser: false`); el límite de envíos da un mensaje amable. Se quitó la llamada de claim del login por contraseña y la ruta `/api/auth/claim-invites`.
- Se eliminó el camino de aprobación para cuentas sin confirmar: sin ruta `approve`, sin botón ni texto en `InvitePanel`, y `approve_invite` e `invite_account_status` se borran en la 0004. `page.tsx` ya no usa `createSupabaseAdmin` ni muestra el estado de la cuenta.
- Escrituras solo por el servidor: la 0004 borra las políticas insert/update/delete (y revoca esos privilegios); queda solo el SELECT para admins de la organización. Las rutas POST y DELETE, tras `getAdminContext`, escriben con `createSupabaseAdmin()` filtrando por `org_id` e `invited_by = user.id` (revocar la invitación de otro admin da 404; la lista no ofrece "Revoke" en ellas).
- `accept_invites_for_user` borra con `DELETE ... RETURNING` (dentro de un CTE del bucle): dos llamadas simultáneas no duplican membresía, evento ni contador. El nombre visible es "Member" (ya no la parte local del correo).
- Invitar a quien ya es miembro: 409 "Already a member", comprobado con la función de servidor `email_is_member(org, email)` (members + auth.users); responde igual para "sin cuenta" y "cuenta que no es miembro".
- Pruebas: RLS sobre 0001 a 0004 (un admin de base de datos no escribe directo, el SELECT sigue aislado por organización, sin invitación no hay membresía, rol nunca admin, cuenta sin confirmar no se une, tres llamadas simultáneas aceptan una vez, `approve_invite` ya no existe, 0004 idempotente), dominio (`amr`: contraseña no, otp y magiclink sí), `claimInvitesFor` (contraseña o sin confirmar: cero llamadas a la base; otp y magiclink sí) y rutas (revocar con id de otra organización: 404; filtros por org e invitador; 409 "Already a member"). La concurrencia real no se puede probar en PGlite (una sola conexión): la garantía viene de que `DELETE` toma el bloqueo de fila.
- Riesgo que queda: los miembros por invitación no tienen wallet. Quien quiera ser admin sigue necesitando la firma de wallet.

## Landing page completa (rama `landing`, mergeado en #4)
- Secciones: hero con foto de cielo y velo ocean para legibilidad, propuesta de valor (3 tarjetas), "How it works" con scrollytelling (3 pasos; en escritorio la pantalla de cada paso queda fija a la derecha y cambia con el scroll, en móvil cada paso trae su pantalla), features (6), seguridad y transparencia, CTA a `/login` ("Create an account") y pie con enlaces, créditos y el wordmark.
- Sin dependencias nuevas: animaciones en CSS y un `IntersectionObserver` pequeño (`Reveal`, `HowItWorks`). Con `prefers-reduced-motion` todo se muestra sin movimiento; sin JavaScript el contenido sigue visible (`<noscript>`). El texto del hero no depende de JS (animación CSS) para no retrasar el LCP.
- Fotos (de las que mandaste, 2000 px de ancho) en `public/images/`, servidas con `next/image` (AVIF/WebP, `sizes="100vw"`, la del hero con `priority`). Son fondos decorativos, por eso `alt=""`. Créditos en el pie: Kaiya Inouye (Pexels License), CHUTTERSNAP (Unsplash License) y Dinkum (CC0). Ninguna licencia exige atribución; se incluye igual.
- Botones con brillo al pasar el mouse, elevación, estado de foco visible (anillo doble) y micro-animación al presionar; tarjetas que se elevan; glows lima.
- Lighthouse móvil (build de producción local, red estrangulada): rendimiento 88 a 92, accesibilidad 100, mejores prácticas 100, SEO 100; CLS 0 a 0.07, TBT 180 a 270 ms; el LCP (3.0 a 3.3 s) es la foto del hero.
- Las pantallas de los pasos son ilustraciones con datos de ejemplo (devnet), no datos reales. "Roles for everyone" describe los roles que ya existen; la invitación por correo está en otro PR.
- Aviso: una compilación con `next start` anterior seguía sirviendo HTML viejo si el puerto estaba ocupado; no afecta a Vercel.

## Landing v2 y marca en minúsculas (rama `landing`, mergeado en #4)
- Marca: siempre "samehere" en minúsculas (logo, `BRAND.name`, título y metadata, `README.md`, `CLAUDE.md`, pie). Una prueba (`src/lib/brand.test.ts`) falla si "SameHere" aparece en `src`, el README o `CLAUDE.md`. Excepciones a propósito: el texto del PDF demo (su SHA-256 está fijado) y un mensaje de prueba en `src/chain/testing/contract.ts`. Los comentarios de las migraciones SQL no se tocaron.
- Sin pills ni badges sobre el hero. La tecnología se nombra una vez, discreta, en "Under the hood" (texto plano) cerca del pie.
- Hero: cielo (foto 3, la más cercana a la referencia) con velo para legibilidad, titular centrado y cinco tarjetas flotantes de la UI en perspectiva 3D. Reaccionan al mouse, al scroll, al arrastre con el dedo y al giroscopio (DeviceOrientation: iOS pide permiso con un botón de texto "Tilt with your phone"; Android lo escucha directo; sin sensor queda el arrastre). Luz suave que sigue al puntero o al dedo y un ripple al tocar. Solo escribe variables CSS (sin re-render) y su bucle corre únicamente mientras algo cambia y el hero está visible. Con `prefers-reduced-motion` no se engancha nada.
- Statement con palabras que pasan de gris a tinta al hacer scroll; bento de tarjetas con tilt al pasar el mouse, degradados suaves y vidrio; contadores animados (100 %, 256, 8, 3) que son datos reales del producto (no métricas inventadas); campo de formas de marca con degradado y una versión lima que se ilumina bajo el puntero (estilo OnRamp); "How it works" con diagrama de flujo de nodos y líneas animadas que siguen el paso activo (fijo a la derecha en escritorio y pegado arriba en móvil).
- Fotos: 1 (Kaiya Inouye) en seguridad, 2 (CHUTTERSNAP) en cómo funciona, 3 (Dinkum) en el hero. Créditos en el pie.
- Verificado con Playwright: el mouse mueve las tarjetas (0 a 10.5°), el arrastre táctil las mueve y vuelven al soltar, el toque crea un ripple, el giroscopio (con el permiso simulado) las mueve, y con reduced-motion no se escribe ninguna variable. Sin desborde horizontal en escritorio ni en iPhone 13. Lighthouse: ver "Revisión del PR #4" abajo (números del estado final).

## Revisión del PR #4 (rama `landing`, mergeado)
- How it works (escritorio): los pasos inactivos atenúan solo número y título (`opacity-70`, nunca menos); el texto del cuerpo queda siempre en `text-white` y el velo de la foto se reforzó. Los números de paso y la etiqueta pasan de lima a `sky-100`.
- Marca: una sola señal lima por zona. La capa iluminada de `PatternField` es ahora `sky`; se quitaron `glow-lime`, la mancha lima con `blur-3xl` y las aureolas lima de los nodos (hecho = sky, actual = blanco con anillo blanco, líneas y punto en blanco). Hero: solo el botón es lima; la píldora "Execute" es ink (la tarjeta pasó a `off`), el chip "Paid" y la barra del fondo ya no son lima. El bento conserva una sola tarjeta lima (256); en "How it works" las señales lima son las de las propias pantallas de ejemplo; se quitó la forma lima tenue del CTA.
- Rendimiento móvil: `will-change` en `.tilt-card` solo en `:hover`; la barra pegada del diagrama en móvil es ocean-900 sólido (sin `backdrop-filter`); el oyente de `deviceorientation` se quita cuando el hero sale de pantalla y al volver se recalibra `base`, que también se recalibra si el ángulo cambia más de 60 grados; se borró `.drift`.
- `CLAUDE.md` §9: referencia de Figma devuelta a "SameHere — Brand Direction v1" (nombre real del archivo), foto en `public/images/sky-N.jpg` y alcance de marca = landing completa. La prueba de marca acepta esa única mención con mayúsculas, solo en `CLAUDE.md` y una sola vez.
- Lighthouse sobre el build de producción final (local, 2 corridas por modo): móvil rendimiento 86 y 92, accesibilidad 100 y 100, mejores prácticas 100, SEO 100, LCP 3.5 y 2.9 s, TBT 250 y 190 ms, CLS 0; escritorio rendimiento 100 y 100, accesibilidad 100, mejores prácticas 100, SEO 100, LCP 0.8 y 0.7 s, CLS 0. El rendimiento móvil varía entre corridas (86 a 92) y el LCP es la foto del hero. No se midió sobre Vercel.
- Conflicto de `docs/progress.md`: el PR #3 todavía no entró a `main`, así que no hay conflicto hoy; si entra primero, al rebasar quedan las dos secciones. _(Actualizado: el PR #3 entró primero y el conflicto se resolvió al rebasar, conservando ambas secciones.)_

## QA móvil de la landing (390 x 844; mergeado en #4)
- How it works bajo `lg`: el paso fijo ahora es una barra compacta (nodos de 24 px, sin etiquetas visibles; los nombres quedan para lectores de pantalla), opaca, y reserva espacio al final de la lista para posarse sin tapar la última pantalla. La sección recorta con `clip-path: inset(0 round 2rem)` además de `overflow-clip`, para que nada se pinte fuera de las esquinas redondeadas (Safari no recorta bien hijos compuestos con solo `overflow`).
- Tarjeta de propuesta: la etiqueta y el monto se apilan en móvil y "2 of 3" lleva espacios no separables, así que nunca se parte (lo mismo en la tarjeta del hero). El chip "Suggested by AI", el archivo y la barra "Paid" tampoco se parten.
- Hero móvil: tarjetas de 136 px con separación de 112 px, etiquetas cortas ("Proposal", "Fund") y relleno extra en el borde que tapa la tarjeta central, así cada línea visible se lee completa y se conserva el solapamiento 3D. En teléfonos el giro máximo es de 8 grados (12 en escritorio). Verificado a 390 x 844 con el giro al máximo en los dos sentidos.
- Máquina de escribir del paso 2: la animación usa `backwards` en vez de `both`, así que el recorte solo existe mientras espera y nunca queda un valor cortado al terminar (o si la animación no corre).
- Escritorio sin cambios, salvo que las tarjetas del hero usan etiquetas más cortas.

## UI de toda la app (rama `app-ui`, mergeado en #5)
- Sistema de diseño en `src/app/globals.css` (capa `components`, salvo la familia de botones que va sin capa para convivir con `.btn`): tarjetas (`.card`, `.card-tint`, `.card-hero`, `.card-link` con elevación), campos (`.input` con foco y anillo), avisos (`.notice*`), `.chip`, `.meter`, `.back-link`, esqueletos con brillo, toasts, pestañas. Sombras y radios salen de los mismos tokens de la landing; lima sigue siendo una sola señal de acción por zona.
- Componentes nuevos: `ToastProvider`/`useToast` (en el layout; sin proveedor no hace nada), `Skeleton`/`PageSkeleton`, `OrgNav` (pestañas de la organización en un `layout.tsx`, sin leer datos), `template.tsx` (transición de página), `orgs/loading.tsx`.
- Pantallas: login y registro (pestañas, mostrar/ocultar contraseña, panel de cielo con tarjeta de ejemplo), cabecera pegajosa con avatar, panel de organizaciones, resumen de la organización, ingresos y fondos (medidor de uso), solicitudes y nueva solicitud en dos pasos con la lectura de recibo con IA (aviso con pulso mientras lee), detalle y aprobaciones, invitaciones, reporte del fondo, página pública, avisos de correo e invitación, 404 y error.
- Toasts de éxito, error e información en: solicitud enviada, recibo leído o no disponible, ingreso asignado, fondo creado, reporte público activado o no, invitación agregada o revocada, cada acción de aprobación (proponer, aprobar, rechazar, ejecutar, verificar, rechazar la solicitud), organización creada, alta como admin, nuevos ingresos detectados y reenvío de enlaces. Los errores siguen en línea y además salen como toast.
- Solo presentación: no se tocaron rutas, APIs, consultas ni reglas. Las únicas líneas nuevas que no son estilo son las llamadas a `toast.*`, los `aria-label` y `aria-busy`.
- `prefers-reduced-motion`: sin transición de página, sin entrada escalonada, sin brillo de esqueleto, sin animación de toasts ni elevación de tarjetas.
- Verificación visual con una página temporal (no incluida) que montaba los componentes reales a 1280 y 390 px: sin desborde horizontal; capturas de login, formularios, tarjetas, avisos, toasts y estados vacíos. Las pantallas de servidor que dependen de Supabase autenticado (resumen, ingresos, solicitudes) no se vieron con datos reales: comparten las mismas clases.
- Lighthouse (build de producción local, móvil): `/login` rendimiento 86, accesibilidad 100, mejores prácticas 100; la página de componentes dio accesibilidad 92 por tres campos sin nombre accesible, ya corregidos con `aria-label` (no se volvió a medir).

## Revisión del PR #5 (rama `app-ui`, mergeado)
Solo presentación; no se tocaron rutas, APIs, consultas ni reglas de dominio.
- **"Paid / verified" nunca antes del servidor:** `run()` de `ExpenseActions` ya no da por bueno cualquier `fn()` que no lance: cada acción devuelve su resultado. "Verify" muestra "Payment verified" solo si `refreshChain` devolvió `paid.paid === true`; si no, un aviso informativo "Still checking the payment on-chain". "Execute" muestra siempre "Payment executed" y "Payment verified" solo bajo esa misma condición. La lógica vive en `verifyOutcome` y `executeOutcomes` (`src/lib/expenseUi.ts`) con pruebas.
- **Movimiento:** los tres `animate-pulse` pasaron a `motion-safe:animate-pulse`; el giro del botón ocupado se apaga con `prefers-reduced-motion` (antes la regla quedaba debajo de una sin capa y no aplicaba). Una prueba recorre `globals.css`: toda regla con `animation:` debe estar apagada en un bloque de movimiento reducido, y ningún componente puede usar `animate-*` sin `motion-safe:`.
- **Fundido de página:** se quitó `app/template.tsx` de la raíz. El fundido vive solo en `/orgs/[id]` (`OrgFade`, con clave por ruta, sin las pestañas); la landing no lo tiene.
- **Header y diagrama móvil:** el header tiene alto fijo (`--header-h`, 3.75 rem) y es opaco en móvil (blur solo desde `md`); el diagrama pegado de "How it works" usa `top: calc(var(--header-h) + .5rem)` (medido a 390 px: header termina en 61 px, diagrama en 68 px) y las anclas usan `scroll-padding-top`.
- **Login:** las pestañas ARIA (`tablist`/`tab`) se reemplazaron por dos botones segmentados con `aria-pressed`; el botón de mostrar contraseña salió del `<label>` (etiquetas con `htmlFor`), con `aria-label="Show password"` fijo y `aria-pressed`.
- **Toasts:** la cuenta regresiva se pausa con el mouse encima o el foco dentro y retoma con el tiempo que quedaba (mínimo 1.5 s); verificado: con el mouse encima sigue visible a los 6 s, más que su vida de 4.5 s. Los errores se muestran solo en línea (ya no se llama a `toast.error` en la app); los toasts son para éxitos e información.
- **Lima y contraste:** `.input::placeholder` usa `ink-500`; se quitó el brillo lima de `.btn-primary` (también afecta a la landing); lima queda en la acción principal de cada pantalla: "Free to request" del reporte pasó a sky, el chip "Paid" de las listas pasó a ink, "Approved" a sky con aro, las alertas (`notice-warn`, `chip-warn`) a blanco con borde ocean, el aviso "Paid" de la solicitud y los toasts de éxito usan glifo blanco, "Assign" es ocean, "Create fund" outline y "New organization" solo es lima si ya hay organizaciones. El stepper conserva lima para "ejecutada" (regla de marca).
- **Lighthouse móvil** (build de producción local, 3 corridas de la landing por rama): landing en `main` rendimiento 86/92/92, LCP 3.5/3.1/3.0 s (mediana 3.08 s), TBT 255/150/187 ms; en `app-ui` 86/93/91, LCP 3.6/3.1/3.1 s (mediana 3.13 s), TBT 229/114/175 ms; accesibilidad 100 y CLS 0 en ambas. La diferencia de LCP (0.05 s) está dentro del ruido entre corridas. `/login`: rendimiento 98, accesibilidad 100, mejores prácticas 100, LCP 2.1 s. Página de componentes (temporal, no incluida): rendimiento 92, accesibilidad 100, mejores prácticas 96, LCP 3.3 s.

## Correcciones de QA logueado del PR #5 (rama `app-ui`, mergeado)
Solo presentación; no se tocó la lógica de aprobaciones, pagos ni invitaciones.
1. **Resumen de la organización (`.card-hero`):** el color de fondo calculado era transparente (el degradado estaba, pero solo como imagen) y la etiqueta y los chips se forzaban a blanco con `!`. Ahora `.card-hero` lleva un color de fondo de respaldo (`ocean-700`) y el degradado parte de `ocean` (más oscuro), y las reglas de la etiqueta y los chips son propias (sin `!`) y sin capa: la regla global `.label` no tiene capa y le ganaba a cualquier regla dentro de la capa `components`. Medido: fondo `rgb(14, 69, 133)`, etiqueta blanca al 85 %, chips blancos sobre blanco al 16 %; el contraste del texto blanco sobre `ocean` supera 7:1.
2. **Hidratación (React #418) en solicitudes pagadas:** `toLocaleString()` daba distinto en el servidor (UTC, `en-US`) y en el navegador. Ahora `formatUtc` (`src/lib/format.ts`) usa configuración regional y zona fijas y rotula "UTC" (por ejemplo "Feb 2, 2026, 3:44 PM UTC"). Reproducido y verificado con el componente real en un navegador con `America/Bogota` + `en-US` y con `Asia/Tokyo` + `es-ES`: antes un error #418 en cada una, después 0 errores y el mismo texto.
3. **Fondos e ingresos en móvil:** `CreateFundForm` y `AssignForm` van en columna y de ancho completo hasta `sm`, y en fila desde `sm`. Medido a 390 px: tres controles de 266 px de ancho, apilados con 8 px de separación (antes se comprimían sin saltar de línea); a 1440 px, una sola fila.
4. **Panel antes de la portada con sesión:** "Your organizations" va ahora antes del hero (sin sesión no renderiza nada, así que el hero conserva su sitio y el LCP de quien no ha iniciado sesión). Con sesión empieza a 61 px y termina en 422 px (390 x 844) y 269 px (1440 x 900), dentro de la primera pantalla. Para mantener una sola señal lima por pantalla, "New organization" y "Create one" del panel pasaron a outline: lima queda en el botón del hero.

## Panel `/app`, resumen de la organización, recorrido e i18n en/es (rama `app-dashboard`)
Solo presentación y textos; no se tocó la lógica de aprobaciones, pagos, cadena ni autenticación (las lecturas nuevas son de solo lectura).
- **`/app`:** vista a pantalla completa sin marketing, con las organizaciones del usuario (rol y conteos de solicitudes por revisar y aprobaciones pendientes), "New organization", "Join as admin" y el reclamo de invitaciones (movido desde la portada). Con sesión, `/` redirige a `/app` (en `proxy.ts`) y el redirect posterior al login/callback también; la portada ya no muestra "Your organizations".
- **Dentro de la organización:** barra lateral (`OrgSidebar`, fija desde `lg`, enlaces en fila en móvil) y un resumen a ancho completo: saldo (libre, reservado, pagado, recibido), "Needs attention" (revisar, aprobar, ejecutar; con cuántas esperan mi aprobación, leído de la cadena sin firmar nada), actividad reciente, cuenta compartida y miembros. CTA principal lima por zona: "New request".
- **Ayuda:** una línea de ayuda (`PageHeader`/`.page-help`) y un estado vacío corto en Ingresos, Solicitudes, Aprobaciones/detalle, Pagadas, Reporte público e Invitaciones. Recorrido opcional de 5 pasos (`Tour`), descartable, guardado en `localStorage` (`samehere.tour.v1`), reabrible con "Take the tour".
- **i18n en/es:** el texto en inglés es la clave (`t("...")`), diccionario en `src/i18n/es.ts` (español neutro, sin regionalismos), cookie `samehere-lang` (1 año), por defecto el idioma del navegador. La portada sigue estática: el proxy reescribe `/` a `/l/en` o `/l/es` según cookie y `Accept-Language` (quien no tiene sesión no consulta Supabase, así que el LCP no empeora). Selector EN/ES en el header y en la landing. Una prueba falla si algún `t("...")` o mensaje de servidor no tiene entrada en español. "samehere" siempre en minúscula.
- Verificado en un build de producción local: landing en/es a 390 y 1440 px sin desborde horizontal, `lang` correcto, selector que cambia el idioma y la cookie, reescritura por cookie y por `Accept-Language`, `/app` sin sesión redirige a `/login?next=/app`. Las pantallas con sesión no se vieron con datos reales (no hay sesión de prueba): comparten las clases ya revisadas y la presentación del resumen está en `OverviewView`.

## Correcciones de revisión del PR #7 (rama `app-dashboard`)
Solo presentación y robustez de UI; sin cambios en APIs, escrituras ni reglas de dominio.
- **Idioma:** `LandingPage` envuelve su contenido en `lang={locale}` (el root layout sigue en `en` y `I18nProvider` actualiza `documentElement.lang`). `/l/<idioma desconocido>` ahora responde **404 real** (el proxy lo reescribe a una ruta inexistente); antes daba 200. En `/l/<idioma>` el selector muestra el idioma de la ruta y, al cambiarlo, guarda la cookie y vuelve a `/`; en `/` recarga y en el resto usa `router.refresh()`. `openGraph.locale` pasó a `es_LA`; "Footer" y el `aria-label` del logo ("samehere, home") están traducidos.
- **Tour:** si `localStorage` falla, se cierra igual (estado en memoria hasta recargar); foco al título del paso (`tabIndex=-1`), Escape cierra, el foco vuelve a quien lo abrió o a `<main>`, y el título y cuerpo van en `aria-live="polite"`. `role="dialog"` sin `aria-modal` ni trampa de foco.
- **Cifras del resumen:** saldo, reservado, pagado, recibido y contadores se calculan con **todas** las filas de ingresos y gastos (paginadas con `range()`, solo las columnas necesarias, `src/lib/paginate.ts`); solo la lista de atención (100 abiertas) y la actividad (8) están limitadas. Prueba de dominio con 1200 filas.
- **Barra lateral en móvil:** la pestaña actual se centra al montar, hay un degradado de desborde solo cuando hay scroll, y "All organizations" es el primer ítem.
- Pruebas nuevas (jsdom): Tour (storage que lanza, Escape, foco, aria-live), OrgSidebar, `lang` de la landing, 404 de `/l/fr`, paginación.
- **Verificado** en un build de producción local con una página temporal (no incluida) que monta la barra y el Tour reales a 390 y 1440 px: sin desborde horizontal; en 390 px hay 253 px de scroll en las pestañas y "All organizations" visible; el foco cae en el título, Escape cierra y el foco vuelve a `<main>`; `curl` da `/l/fr` 404 y `/l/es` 200. **No verificado con sesión real** (no hay sesión de prueba en esta sesión): el resumen con datos, la barra dentro del layout real y el Tour con teclado en la app autenticada.

## QA con sesión del PR #7 (preview e980982) y arreglos
- **CSS del shell (alto):** el CSS publicado en e980982 terminaba justo después de `.card-hero .chip` (0 coincidencias de `.app-shell`, `.page-help`, `.tour`). El fuente de ese commit era idéntico al actual y un build limpio lo incluye; el despliegue siguiente (7f7ff59, `2-lr4nx6i1v7z.css`) sí trae las reglas (3 `.app-shell`, 1 `.page-help`, 2 `.tour`). La causa más probable fue caché de build/CSS reutilizada en ese primer despliegue: no había error de sintaxis ni bloque sin cerrar. Se agregó una prueba del fuente (llaves balanceadas, `.app-shell{display:grid}` y `grid-template-columns:15rem minmax(0,1fr)` a partir de 1024 px). Verificación del CSS construido: `.app-shell{...display:grid...}` y la columna de 15 rem a ≥1024 px están presentes.
- **Header en móvil (alto):** en <640 px todo menos el avatar va al menú del avatar (`<details>`: correo, Dashboard, Sign out); desde `sm` queda en fila. Medido a 390 px con textos en español y correo largo: sin desborde (0 px), también con el menú abierto.
- **PageHeader (medio):** en móvil el botón de acción va debajo de la ayuda (ayuda a 350 px de ancho; botón a 254 px, la ayuda termina en 242 px); desde `sm`, en fila como antes.
- **Selector de idioma (medio):** `aria-label` "EN, English" / "ES, Español" (el nombre accesible empieza con el texto visible).

## Admins 2 y 3 después, por email, con Pollar (rama `org-admins-later`)
Se puede crear una organización solo con la wallet de quien la crea y sumar a los admins 2 y 3 más tarde por email. Phantom sigue funcionando igual (y sigue siendo la única forma de **crear** la cuenta compartida).

**Flujo**
1. "Create your organization" → "Just me for now": la multisig de Squads nace con 1 miembro y umbral 1. La organización sigue declarando **2 de 3** (columnas `declared_threshold`/`declared_members`, por defecto 2 y 3).
2. En *People* un admin escribe el email del admin 2 (y luego del 3). Eso solo guarda una invitación (`admin_invites`): no da ningún permiso.
3. La persona entra a samehere con el enlace que llega a ese email, abre "Set up my wallet", inicia sesión en Pollar con **ese mismo email** (Google o código) y Pollar le crea una wallet Solana en devnet.
4. El servidor le pregunta a Pollar (Server API, `GET /v3/users?q=<email>`, clave secreta) qué wallet Solana tiene ese email, **solo si Pollar verificó el email** (Google o código; GitHub, wallets y passkeys no cuentan). La wallet nunca viene del navegador.
5. Un admin que ya está en la cuenta pulsa "Add to the shared account". El servidor dice qué firmar (`planAddMember`) y la wallet del admin firma **una** transacción de Squads: crear + proponer + aprobar + ejecutar un cambio de configuración (`AddMember`, y en el último asiento también `ChangeThreshold` a 2). Con umbral 1 un solo miembro puede hacerlo; por encima de 1 el cambio exige las aprobaciones del equipo y el método se niega (`not_bootstrap`).
6. Cuando la cadena lista la wallet de Pollar de esa persona, esa persona (sesión por enlace de email) la activa como admin (`activate_invited_admin`, solo servicio). Admin sigue significando "miembro de la multisig **en la cadena**".

**Sin pagos hasta que el equipo esté completo (lo importante)**
- `paymentReadiness(declarado, cadena)` (`src/domain/readiness.ts`): hay pagos solo si la cadena tiene al menos los miembros y el umbral declarados. Falla cerrado (números raros, cadena ilegible = sin pagos).
- Servidor: `prepareProposal` y `registerProposal` lo comprueban leyendo la cadena (`team_incomplete` / `chain_unavailable`); `syncProposal` no pasa nada a `aprobado` ni `pagado` si las aprobaciones son menos que las declaradas, aunque la cadena diga "aprobada" con umbral 1 (`hasEnoughApprovals`).
- Interfaz: banner "Team status" en el resumen y en la solicitud; Proponer, Aprobar, Rechazar y Ejecutar quedan deshabilitados con la razón.
- **Límite real:** mientras el umbral on-chain es 1, quien tenga esa clave puede mover fondos de la bóveda directamente en la cadena, sin pasar por samehere. La app no lo puede impedir; solo se niega a registrarlo, a aprobarlo y a marcarlo "Paid". Recomendación: no recibir fondos de patrocinadores hasta completar el equipo.

**Migración `0005_org_admins_later.sql` (NO aplicada, idempotente)**: `declared_threshold`/`declared_members` en `organizations` (y en el guard de inmutabilidad), tabla `admin_invites` (RLS: solo admins leen; escribe solo el servidor), `activate_invited_admin()` y `has_pending_admin_invite()`. Aplicarla antes de usar el flujo; sin ella, el código usa 2 de 3 por defecto y las organizaciones existentes siguen igual.

**Variables a cargar en Vercel** (solo nombres; nunca en Git): `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY` (`pub_testnet_...`, pública por diseño) y `POLLAR_SECRET_KEY` (`sec_testnet_...`, sensible, solo servidor). Una clave de Live (`pub_mainnet_`/`sec_mainnet_`) se ignora o se rechaza: la app es solo devnet. Sin las claves todo lo demás funciona; solo no se puede invitar por email.

**Configuración en el panel de Pollar (Test mode), imprescindible para que una wallet de Pollar firme:**
1. Wallets > Settings > Enabled chains: **Solana**.
2. Wallets > Signing rules > Solana programs: permitir el programa de Squads `SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf` con las instrucciones `config_transaction_create`, `config_transaction_execute`, `proposal_create`, `proposal_approve`, `proposal_reject`, `vault_transaction_create`, `vault_transaction_execute` (Squads no publica IDL a Pollar: si no las lista por nombre, usar los discriminadores en hex), y un límite de gasto en **SOL** (el alquiler de las cuentas nuevas sale de la wallet del usuario).
3. Wallets > Starting balance: algo de SOL de devnet para wallets nuevas (o patrocinio de comisiones), porque una wallet nueva no tiene SOL para comisiones ni alquiler.

**Qué se probó y qué no**
- Probado (sin red): dominio `readiness`, `adminTeam` (flujo 1 → 2 → 3 sobre la cadena falsa), activación del invitado (la wallet sale de Pollar, no del navegador; otra wallet no toma el asiento), búsqueda en Pollar con respuesta falsa (email exacto, proveedor verificado, devnet, ambigüedad, claves), `verifyNewOrganization` en modo "later", `proposals` (sin pago con equipo incompleto, aunque la cadena diga "aprobada" con 1 voto), contrato de cadena (`addMember` en ambas falsas), `addMember` de Solana con RPC simulado (4 instrucciones Squads, un solo firmante), RLS de la migración (aislamiento, solo servicio, idempotencia).
- **No probado:** nada contra Pollar real (no hay claves en esta sesión), ni `addMember` contra devnet real (el test de integración existente se salta sin red; se agregó el caso al contrato), ni los flujos con sesión de navegador.
- **Suposiciones sin verificar con Pollar real:** (a) que `GET /v3/users?q=` devuelva `providers` con los valores `google`/`email` y `wallets[].network` que contenga "solana"; si no coinciden, nadie queda "found" y el flujo se detiene de forma segura; (b) que `client.solana.callProgram` firme las instrucciones de Squads con la política anterior.
- **SDK en pre-release:** `solana.callProgram` no existe en `@pollar/core` 0.12.0 estable (la documentación va por delante); por eso `@pollar/core` y `@pollar/react` están fijados a `0.12.1-rc.32`. Con el 0.12.0 estable, una wallet de Pollar puede iniciar sesión pero no firmar acciones de Squads (el botón muestra un mensaje claro). Volver al estable cuando salga 0.12.1.
- Pollar no ofrece firmar mensajes en Solana para wallets administradas, por eso el admin de Pollar no pasa por la prueba de firma de `claim-admin`: se reconoce por email verificado (Pollar) + sesión por enlace de email (Supabase) + membresía en la cadena.

## Revisión del PR #8 (rama `org-admins-later`)
Sin cambios a la política de readiness ni al flujo de Pollar.
- **Estado atascado:** `ChainSigner.addMember` recibe el equipo declarado y lo valida contra lo que la CADENA dice en ese momento (`assertTeamChange`, también en los adaptadores falsos y el contrato): no admite un asiento más allá del declarado, y el último asiento solo entra junto con el umbral declarado. Un plan viejo (sin umbral) aplicado con la cadena en 2 miembros falla. Nuevo camino `finishThreshold` (`nextTeamStep`, `planFinishThreshold`, `prepare` con `{finish:true}` y botón "Set approvals to 2"): 3 miembros con umbral 1 se arreglan con una firma y los pagos se encienden (probado en dominio, adminTeam, contrato y Solana con RPC simulado).
- **SDK bajo demanda:** `pollarWallet.tsx` ya no importa `@pollar/react`; `PollarBridge.tsx` es lo único que lo hace y se carga con `next/dynamic` solo si hay llave `pub_testnet_`. Comprobado con builds de producción y Playwright sobre una página temporal (no incluida) que monta `PollarWalletProvider`: sin llave, 12 JS cargados y **0** chunks con el SDK, estado `configured:false`; con una llave de prueba, 16 JS y **1** chunk con el SDK, estado `ready:true`. ExpenseActions, AdminsPanel y AdminInviteFlow usan ese mismo proveedor (no se probaron autenticadas).
- **Email verificado:** si la respuesta de Pollar trae `email_verified`/`emailVerified`, manda; si no, solo se aceptan usuarios cuyos proveedores sean TODOS `google` o `email` (un usuario con GitHub o wallet adicionales ya no cuenta). **Suposición sin verificar:** que `GET /v3/users` no traiga ese campo hoy (el OpenAPI no lo documenta) y que `providers` use esos nombres.
- **`team: "full"`:** el servidor exige ≥3 miembros y umbral ≥2 leídos de la cadena (prueba). **`syncProposal`:** además de las aprobaciones declaradas, relee la cadena y aplica `paymentReadiness`; si falla o la cadena no se lee, devuelve `held: "team_incomplete"`.
- **AdminInviteFlow:** si la sesión de Pollar tiene otro email que la invitación, muestra un aviso y permite cerrar esa sesión.
- **Sigue sin verificar:** Pollar real (login, `GET /v3/users`, `callProgram` con Squads), la política del panel de Pollar (programa de Squads, límite en SOL, saldo inicial), `addMember`/`finishThreshold` contra devnet, y las pantallas con sesión en un navegador.
