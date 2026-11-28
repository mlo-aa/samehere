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

## C0 · Verificación de riesgos (casi cerrado; falta probar el botón Approve de /c0 con Phantom)
Evidencia en devnet (todo con claves de prueba de `.keys/`):
- Mint de prueba (6 decimales): https://explorer.solana.com/address/FufaVaffveFVweH5P32PJrVqDXvEbYKemPct7cq1aWpF?cluster=devnet
- Multisig 2 de 3: https://explorer.solana.com/address/8whzxjpnhqTPdBdRYQJAF7VAWJdFJn9csZmRYwPzRy5o?cluster=devnet
- Bóveda (vault 0): https://explorer.solana.com/address/Ei6qK2x1mEguY1UycoCk4wBdPXyJT84rrUj6c2rLHWoL?cluster=devnet
- Pago ejecutado y verificado: https://explorer.solana.com/tx/2FGRJTBRQmyazqsGurAQ5cJ3Mv7oFrZyzh2f5kGLyjVtAvLiyJQ2YLPTkSbyMDaQW1hvpoJ4vF9gonCLBsoxF8F6?cluster=devnet
  Saldos: bóveda 3000 -> 2000, destinatario 0 -> 1000 (USDC devnet). Verificado por diferencia de saldos de token en la transacción confirmada.
- Con 1 aprobación el programa rechaza la ejecución ("Invalid proposal status"); con 2 ejecuta.
- Propuesta #4: Emilio la aprobó on-chain con admin-b (verificado por mí en la cadena: Approved, 2 de 2: admin-a y admin-b). No se ejecutó el pago de esa propuesta; queda sin ejecutar a propósito.
- Propuesta #5 pendiente (1 aprobación de admin-a) creada para probar el botón Approve de `/c0` con Phantom.

Hallazgos que cambian el diseño (llevar a C1/C5):
1. `rpc.vaultTransactionCreate`, `rpc.proposalCreate` y `rpc.vaultTransactionExecute` devuelven la firma sin esperar confirmación: hay que confirmar cada paso antes del siguiente o el preflight del siguiente falla con `InvalidTransactionIndex`.
2. En `rpc.*`, `creator` y `member` son solo `PublicKey`: su firma va en `signers`. Si falta, el SDK lanza `TypeError: Cannot set property logs of Error which has only a getter` (enmascara el error real). Para depurar: construir con `multisig.transactions.*` y usar `simulateTransaction`.
3. La bóveda paga la renta de la cuenta de token del destinatario cuando se crea dentro de la propuesta: hay que dejarle un poco de SOL (se usaron 0.01 SOL).
4. `@solana/web3.js` debe quedar en 1.x (Squads, spl-token y wallet-adapter lo exigen).
5. El puerto de cadena se mantiene como está en el documento por ahora; el modelo "aprobaciones en cadena" encaja con `ProposalState`.
6. El SDK acepta `memo` en la creación de la transacción de bóveda y en la aprobación; sirve para guardar un hash de recibo on-chain si se quiere. Si la app de Squads permite adjuntar recibos o notas en su interfaz: NO verificado (necesita abrir la app con wallet).

Pendiente de C0:
- Que Emilio apruebe la propuesta #5 desde el botón de `/c0` (https://samehere-iota.vercel.app/c0) con Phantom en devnet. La aprobación on-chain con la clave admin-b ya está comprobada con #4; lo que falta probar es el flujo de la UI con Phantom.
- Revisar en la app real de Squads lo de recibos/notas.
