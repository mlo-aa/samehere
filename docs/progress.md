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
