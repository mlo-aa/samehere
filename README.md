# samehere

**Shared money. Shared decisions.** Tesorería compartida para comunidades, startups, agencias y asociaciones web3, sobre Solana (devnet).
Una organización crea una multisig 2 de 3 (Squads v4), recibe fondos, la app los asigna a fondos, recibe solicitudes de gasto con recibo, los administradores aprueban 2 de 3, el pago se ejecuta y **un servidor lo verifica en la cadena** antes de mostrarlo como pagado, y el reporte del fondo se arma solo.

> Solo devnet y claves de prueba. No es custodia, ni asesoría contable o fiscal, ni un producto para mainnet.

## Reglas que el código hace cumplir

- **Dinero en enteros**: unidades mínimas guardadas como texto y calculadas con `BigInt`; nunca `number`.
- **"Pagado" solo lo marca el verificador del servidor**, tras comprobar en la cadena que la transacción fue exitosa y que el token, el monto, el destinatario y el memo del recibo son los de la solicitud. Ni el navegador ni un administrador pueden marcarlo (también lo impide un trigger de la base).
- **La IA sugiere, nunca actúa**: `src/ai` no puede importar código de cadena, de servidor ni de base de datos (regla de ESLint con prueba).
- **Solo `src/chain/<nombre>/**` importa SDKs de cadena** (`@solana/*`, `@sqds/*`, `@stellar/*`), también por regla de ESLint con prueba. El resto habla con el puerto `src/chain/port.ts`.
- **Seguridad de acceso**: Supabase con RLS en todas las tablas; nadie se vuelve administrador sin firmar un desafío de un solo uso con su wallet y sin ser miembro de la multisig **en la cadena**, que se vuelve a comprobar en cada acción de administración.

## Requisitos

Node 22+, pnpm 10, una cuenta de Supabase, Phantom (para firmar en devnet) y claves de prueba de Solana. El SOL de devnet se pide a mano en <https://faucet.solana.com> (el faucet del RPC público está cerrado).

## Instalar y correr

```bash
pnpm install
cp .env.example .env.local      # completá los valores (ver tabla abajo)
pnpm dev                        # http://localhost:3000
```

```bash
pnpm lint && pnpm typecheck && pnpm test   # todo en verde antes de subir
pnpm build
```

### Variables de entorno (`.env.local`, no se commitea)

| Variable | Para qué | Dónde |
| --- | --- | --- |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | RPC de devnet. Si falta usa el público, que limita (429) | cliente y servidor |
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto de Supabase | cliente y servidor |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | clave pública (anon) | cliente y servidor |
| `SUPABASE_SERVICE_ROLE_KEY` | clave de servicio. **Solo servidor**: registra organizaciones, sincroniza ingresos, verifica pagos, páginas públicas | servidor |
| `NEXT_PUBLIC_DEFAULT_ASSET_MINT` | mint del token de prueba que se muestra como "USDC (devnet)" | cliente |
| `DEMO_ADMIN_EMAIL` | solo para `seed:demo`: el correo con el que iniciás sesión | scripts |
| `NEXT_PUBLIC_APP_URL` | opcional: la URL base que imprime el seed | scripts |
| `ANTHROPIC_API_KEY`, `AI_MODEL` | lectura de recibos con IA (C4b; sin clave se llena a mano; `AI_MODEL` por defecto `claude-sonnet-5-5`). El resumen con IA sigue desactivado | solo servidor, nunca `NEXT_PUBLIC_` |

En Supabase → Authentication → URL Configuration: poné la URL del sitio y agregá `<tu-url>/auth/callback` a las URLs de redirección (el inicio de sesión es por enlace mágico).

### Migraciones

En el SQL Editor de Supabase, en este orden:

1. `supabase/migrations/0001_init.sql`: esquema, RLS, bucket privado `receipts`, funciones del servidor.
2. `supabase/migrations/0002_demo_purge.sql`: permite borrar **solo** organizaciones cuyo nombre termina en "(demo)" (la usa el reinicio de la demo).
3. `supabase/migrations/0003_pending_invites.sql`: invitaciones simples (tabla `pending_invites` y funciones solo para el servidor). Sin ella la pantalla "Invite people" falla.
4. `supabase/migrations/0004_invites_server_only.sql`: las invitaciones solo se escriben desde el servidor, se quita la aprobación de cuentas sin confirmar y se reemplaza `accept_invites_for_user`. Va después de la 0003 y se puede aplicar más de una vez.

`supabase/dev-reset.sql` borra todo lo de samehere para reaplicar desde cero (**destructivo, solo desarrollo**).

## Scripts de devnet (`scripts/`)

Se corren con `pnpm tsx scripts/<nombre>.ts`. Las claves viven en `.keys/` (ignorada por Git: nunca se commitean).

| Script | Qué hace |
| --- | --- |
| `gen-keys.ts` | genera `admin-a`, `admin-b`, `admin-c`, `payer`, `recipient` y fondea los admins desde el `payer` (necesita SOL de devnet en el `payer`) |
| `create-test-token.ts` | crea el mint de prueba (6 decimales) y acuña al `payer`; guarda el mint en `.keys/c0-state.json` |
| `c0-squads-risk.ts` | verificación de riesgos original: multisig 2 de 3, fondeo, propuesta, 2 aprobaciones, ejecución |
| `c3-sync-check.ts` | el sincronizador de ingresos real contra una bóveda de devnet, con latencia |
| `c5-e2e.ts` | C5 de punta a punta con los adaptadores reales (liquidez, propuesta hostil rechazada, 1 vs 2 aprobaciones, verificación) |
| `approve-as-admin-a.ts` | pone la aprobación de admin-a en una propuesta, **solo si** lo que paga coincide con lo esperado. Sin `--yes` es un ensayo |
| `check-storage-rls.ts` | prueba las políticas del bucket contra tu Supabase real con dos usuarios temporales (necesita las tres claves) |
| `seed-demo.ts` / `demo-*.ts` | la demo guiada (abajo) |

Pruebas contra devnet (opcionales, gastan SOL de prueba): `RUN_DEVNET_INTEGRATION=1 pnpm vitest run src/chain/solana`.

## Demo guiada

La historia: un **patrocinador** paga 3000 USDC (devnet) a una **organización** para un evento. La app detecta el ingreso y se asigna al fondo **Community Event**. Una **persona solicitante** pagó 1000 USDC por el venue y presenta una solicitud con recibo. Dos de tres administradores aprueban, se ejecuta, se verifica y el reporte se actualiza. Todos los nombres son genéricos y ficticios (ninguna persona, empresa ni correo reales) y llevan la marca "(demo)": Orbit Community (demo), Acme Sponsor (demo), Community Event (demo), Requester (demo), Admin A, B y C (demo).

### Preparar (una vez por ensayo, sin pasos manuales)

```bash
pnpm seed:demo         # reinicia la demo anterior y crea Orbit Community (demo), sus 3 admins, el fondo y la solicitud del solicitante con su recibo
pnpm reset:demo        # solo borra la demo (organización, solicitud y recibo)
```

`seed:demo` crea una multisig 2 de 3 nueva en devnet con `admin-a`, `admin-b` y `admin-c`, te deja a vos como **Admin B** (la wallet que importás en Phantom), y deja la solicitud del solicitante esperando. **No** hace el ingreso del patrocinador: es el primer momento de la demo (`pnpm demo:deposit`).

Antes de empezar: Phantom en **Solana Devnet** con la clave de `.keys/admin-b.json` importada y unos centavos de SOL de devnet, sesión iniciada con tu correo en la app, y dos terminales abiertas en el repositorio.

### Demo de 3 minutos

Qué ve cada pantalla, con la cifra exacta. Los textos entre comillas son los de la interfaz.

| Tiempo | Qué hacés | Qué debe verse |
| --- | --- | --- |
| 0:00 | Abrí la organización **Orbit Community (demo)** | "Approvals needed: **2 of 3**"; tres miembros leídos de la cadena; "Admin verified" |
| 0:20 | Terminal: `pnpm demo:deposit` (paga el patrocinador). Abrí **Incomes and funds** | en unos segundos aparece un ingreso **sin asignar** de **3000 USDC (devnet)** con enlace al explorador |
| 0:45 | Mirá el fondo **Community Event (demo)** y entrá a **Spending requests → la solicitud del solicitante** → **Propose the payment** | Fondo: Assigned **0 USDC (devnet)**, Reserved by requests **1000 USDC (devnet)**, Free **-1000 USDC (devnet)**. La propuesta se **bloquea**: "Not enough free money in this fund (free after this request: -1000 USDC (devnet))" |
| 1:05 | En **Incomes and funds**, asigná el ingreso al fondo (etiqueta "Acme Sponsor (demo)") | Assigned **3000 USDC (devnet)**, Paid **0 USDC (devnet)**, Reserved **1000 USDC (devnet)**, Free **2000 USDC (devnet)** |
| 1:25 | Abrí la solicitud | **1000 USDC (devnet)**, recibo de "Venue Demo SA" (2026-01-15, venue), SHA-256 **ca5d7bf29a0dcf8365f99c70ef2625605a79dc56333d7b939fa6538aa5e23ca8**, "Open the receipt file" abre el PDF |
| 1:45 | **Propose the payment** y firmá en Phantom (1.ª firma) | "Awaiting approvals", "On-chain proposal #…", **0 of 2 approvals** |
| 2:10 | **Approve** y firmá en Phantom (2.ª firma). Terminal: `pnpm demo:cosign` (admin-a) | **1 of 2 approvals** y luego **2 of 2 approvals**; estado "Approved · ready to pay" |
| 2:30 | **Execute the payment** y firmá en Phantom (3.ª firma) | "Executed. Verifying the payment on the chain..." y después **"Paid · verified on-chain"** con la hora de verificación y el enlace a la transacción |
| 2:50 | Volvé a **Incomes and funds** y abrí **Report** → **Make public** → abrí el enlace en una ventana privada | Fondo: Assigned **3000 USDC (devnet)**, Paid **1000 USDC (devnet)**, Reserved **0 USDC (devnet)**, Free **2000 USDC (devnet)**. Reporte público: Received **3000**, Paid **1000**, Reserved **0**, Balance **2000**, Free to request **2000** (todo en USDC (devnet)); sin nombres ni archivos |

Resumen que muestra el reporte (calculado a partir de las cifras, **no** generado con IA, por eso sin la etiqueta de IA):

> This fund received 3000 USDC (devnet) and has paid 1000 USDC (devnet) in 1 verified payment. No money is reserved by open requests. 2000 USDC (devnet) is still free. The largest spending category is venue (1000 USDC (devnet)).

La bóveda termina con **2000 USDC (devnet)**. Se necesitan 3 firmas de Phantom (proponer, aprobar, ejecutar) y 2 comandos de terminal (`demo:deposit`, `demo:cosign`). Si preferís no usar la terminal para la segunda aprobación, importá también `.keys/admin-a.json` en otro perfil de Phantom y aprobá desde ahí.

Si la demo se corta: `pnpm reset:demo && pnpm seed:demo` y se vuelve a empezar (cada vez se crea una multisig nueva).

## Estructura

```
src/config/brand.ts      nombre y tagline (un solo lugar)
src/domain/              TS puro: dinero, liquidez, estados, hash, reporte (sin imports de cadena)
src/chain/               puerto + adaptadores (solana real, stellar esqueleto, dos falsos y la suite de contrato)
src/server/              sincronizador de ingresos, propuestas, verificador, reporte público, semilla de la demo
src/ai/                  lectura de recibos y resumen (interfaces; sin proveedor todavía)
src/app/                 pantallas y rutas de Next.js (App Router)
supabase/migrations/     esquema, RLS y funciones
scripts/                 scripts de devnet y de la demo
docs/progress.md         bitácora por checkpoint, con evidencia y lo que quedó sin verificar
```

## Límites conocidos

Están en `docs/progress.md` con su contexto. Los principales: el resumen y la lectura de recibos con IA no están conectados; si la verificación de un pago falla, la solicitud queda "aprobado" y el motivo se registra pero no hay pantalla para resolverlo; una propuesta registrada y rechazada queda huérfana en la cadena; el RPC público de devnet limita con frecuencia (conviene uno propio).
