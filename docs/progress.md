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

## C0 · Verificación de riesgos (en curso)
Hecho:
- Dependencias instaladas y tipos leídos: `@sqds/multisig` 2.1.4, `@solana/spl-token` 0.4.15, `@solana/web3.js` 1.99 (fijado a 1.x; la 3.x rompe los tipos de Squads).
- Scripts listos y con typecheck verde: `scripts/gen-keys.ts`, `scripts/create-test-token.ts`, `scripts/c0-squads-risk.ts`. No hay Solana CLI en el contenedor, así que las claves se generan con web3.js en `.keys/` (ignorada por Git).
- `tsconfig` target subido a ES2020 (BigInt para montos).

Bloqueado:
- El faucet del RPC público de devnet está cerrado (HTTP 410). El `payer` (6mZkyFgvY83MnDH7xscmFT9uAokLNwKPBjDryYEZLfig) tiene 0 SOL. Hace falta fondearlo a mano (faucet.solana.com) con ~2 SOL de devnet. Sin eso no se puede crear mint, multisig ni transacciones.

Pendiente:
- Correr los scripts, página `/c0` con Phantom, y revisar si la app real de Squads permite adjuntar recibos o notas por transacción.

Hallazgo de diseño (a confirmar al correr): la bóveda necesita algo de SOL para pagar la renta de la cuenta de token del destinatario cuando esa cuenta se crea dentro de la propuesta.
