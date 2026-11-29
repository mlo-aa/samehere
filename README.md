# samehere

**Shared money. Shared decisions.**

> **TL;DR (EN):** samehere is a shared treasury for communities and small teams, running on Solana devnet. A group has a 2-of-3 Squads multisig; the creator signs with Phantom and can start alone (**Just me for now**), then invite admins 2 and 3 **by email**: they sign in to samehere, create an embedded Solana wallet with Pollar (Google or an email code, no extension, no seed phrase), and an existing admin adds that wallet on-chain. Payments stay off until the declared 2-of-3 team is complete. Deposits arrive on-chain, members file spending requests with a receipt (an AI model pre-fills the fields, a person confirms), admins approve on-chain, and the server only marks a request **Paid** after it verifies the transaction on the blockchain. UI in English and Spanish. **Demo video (3-minute pitch):** <https://youtu.be/K04pfDCQuAI> · Live demo: <https://samehereapp.vercel.app> (the launch video is also on the landing, right after the hero) · How it works: <https://samehereapp.vercel.app/docs>. Devnet only, test keys only (including Pollar **Test** keys), not custody.

## Qué es y qué problema resuelve

Las comunidades, asociaciones, startups y DAOs manejan dinero en común con herramientas que no encajan: una hoja de cálculo que cualquiera edita, un chat donde "alguien aprobó", fotos de recibos que se pierden y una persona que tiene la llave de todo. El resultado: nadie sabe cuánto dinero está libre, cuánto está comprometido ni quién autorizó qué, y rendir cuentas a quien aportó el dinero es un trabajo manual.

**samehere** pone las reglas en el sistema:

1. El dinero vive en una **multisig 2 de 3** (Squads v4): ninguna persona lo mueve sola. Quien crea la organización puede empezar **solo** y sumar a los admins 2 y 3 después, **por correo**; mientras el equipo no esté completo, los pagos están apagados.
2. Cada ingreso se detecta **en la cadena** y se asigna a un **fondo**; una solicitud no puede gastar más de lo que el fondo tiene libre.
3. Cada gasto lleva un **recibo** con huella SHA-256; la IA solo **sugiere** los datos, una persona los confirma.
4. Los administradores **aprueban en la cadena** y el pago se ejecuta con USDC.
5. Un **servidor verifica la transacción** (token, monto, destinatario, memo) antes de mostrar "Paid · verified on-chain". Ni el navegador ni un administrador pueden marcarlo a mano.
6. El **reporte del fondo** se arma solo y puede publicarse como página de solo lectura, sin nombres ni archivos.

> Solo devnet y claves de prueba. No es custodia, ni asesoría contable o fiscal, ni un producto para mainnet.

## Demo en vivo

- **App:** <https://samehereapp.vercel.app>
- **Video de la demo (pitch de 3 minutos):** <https://youtu.be/K04pfDCQuAI>
- **Video de lanzamiento:** también está en la landing, justo después del hero: <https://samehereapp.vercel.app> (archivo `/video/samehere-demo.mp4`).
- **Cómo funciona (en la app, inglés y español):** <https://samehereapp.vercel.app/docs>
- **Repositorio:** <https://github.com/mlo-aa/samehere>
- **X:** [@trysamehere](https://x.com/trysamehere)

## Capturas

| | |
| --- | --- |
| ![Landing: hero con tarjetas flotantes](docs/screenshots/landing-hero.jpg) | ![Landing en el teléfono](docs/screenshots/landing-mobile.jpg) |
| ![Cómo funciona: solicitud con recibo leído por IA](docs/screenshots/landing-how-it-works.jpg) | ![Reglas y cifras verificables](docs/screenshots/landing-bento.jpg) |

Las capturas son de la landing. Las pantallas de la app (organización, fondos, solicitud con aprobaciones, reporte público) requieren sesión y datos reales: siguen pendientes en `docs/screenshots/`.

## Funcionalidades

- **Acceso con correo y contraseña** (mínimo 8 caracteres) con registro en la misma pantalla, y enlace mágico como opción secundaria. Con "Confirm email" desactivado en Supabase, el registro entra de inmediato.
- **Organizaciones con multisig 2 de 3 (Squads v4)**: el admin 1 la crea con **Phantom**. Por defecto es **"Just me for now"**: la multisig nace con un solo miembro, la organización declara 2 de 3 y los **pagos quedan apagados** hasta completar el equipo; con **"I have all three wallets"** se crea ya con las tres. También se puede **unir** (Join as admin) quien ya es miembro de una multisig existente, probando el control de su wallet con una firma de un solo uso. Los miembros se leen de la cadena y se vuelven a comprobar en cada acción de administración.
- **Admins 2 y 3 por correo, con wallets de Pollar**: un administrador invita el correo; la persona inicia sesión en samehere con ese mismo correo y elige "Create my wallet": Pollar (Google o código por correo, sin extensión ni frase semilla) le crea una **wallet de Solana integrada**. Un administrador existente agrega esa wallet a la multisig en la cadena; con el equipo completo el umbral pasa a 2 y los pagos se activan. Solo modo **Test** de Pollar (`pub_testnet_`/`sec_testnet_`): una clave de Live se ignora o se rechaza. Una wallet integrada la guarda Pollar: es acceso fácil, no auto-custodia. Phantom sigue siendo opción. Detalle y matices en <https://samehereapp.vercel.app/docs>.
- **Ingresos y fondos**: el servidor detecta los depósitos a la bóveda, un administrador los asigna a un fondo y la app muestra Asignado, Pagado, Reservado y Libre. Una propuesta que superaría lo libre se bloquea.
- **Invitaciones**: un administrador invita un correo como solicitante o lector. La invitación se reclama solo cuando esa persona abre un enlace enviado a su correo (no basta con haberse registrado). Sin correos automáticos ni tokens propios.
- **Solicitudes con recibo leído por IA**: se sube un JPG, PNG o PDF (hasta 5 MB), un modelo de Anthropic **sugiere** proveedor, monto, moneda, fecha y categoría, y la persona confirma o corrige. Si el monto leído difiere del pedido, hay una alerta. Si la IA falla, el formulario manual sigue igual.
- **Pagos en USDC (devnet)**: propuesta, aprobaciones y ejecución firmadas con la wallet de cada administrador (Phantom o la wallet de Pollar), y verificación en la cadena antes de marcar "Paid". Con el equipo incompleto el servidor no registra propuestas ni pasa nada a "aprobado" o "pagado".
- **Reporte del fondo** interno y **página pública de solo lectura** (`/r/<fondo>`), con totales, categorías, enlaces a las transacciones y huellas de recibos. Nunca muestra archivos, nombres, conceptos ni wallets de personas.
- **Landing** y **UI** responsive, accesible, con `prefers-reduced-motion` respetado.
- **Panel `/app`:** con sesión, `/` y `/orgs` llevan a `/app`, que lista las organizaciones; dentro de cada una hay barra lateral y un resumen a pantalla completa, y un recorrido inicial opcional.
- **Inglés y español:** interfaz y landing con selector EN/ES (cookie `samehere-lang`, por defecto el idioma del navegador); la landing se sirve por idioma en `/l/en` y `/l/es`.
- **Landing con el video de lanzamiento** justo después del hero, y una página pública de documentación en `/docs`.

## Arquitectura

```mermaid
flowchart LR
  U["Persona (navegador)"] -->|"HTTPS"| N["Next.js 16 en Vercel<br/>pantallas + route handlers"]
  U -->|"firma con Phantom"| P["Phantom"]
  U -->|"admins 2 y 3: Google o código por correo"| PO["Pollar (modo Test)<br/>wallet integrada"]
  P -->|"transacciones"| S[("Solana devnet<br/>Squads v4 multisig + USDC")]
  PO -->|"transacciones"| S
  N -->|"qué wallet tiene un correo verificado"| PO
  N -->|"Auth, Postgres con RLS, Storage privado"| DB[("Supabase")]
  N -->|"lee ingresos, verifica pagos"| S
  N -->|"lectura de recibos (solo servidor)"| A["Anthropic API"]
  U -->|"sube el recibo con su sesión"| DB
```

El camino de un pago, con quién confía en qué:

```mermaid
sequenceDiagram
  participant R as Solicitante
  participant W as App (Next.js)
  participant D as Supabase (RLS)
  participant C as Solana (Squads)
  participant A as Anthropic
  R->>W: sube el recibo
  W->>A: lee el archivo (solo servidor)
  A-->>W: sugerencia (validada con zod)
  W-->>R: campos prellenados y editables
  R->>D: solicitud + recibo (hash SHA-256)
  Note over W,C: Admin 1 propone, Admin 2 aprueba, alguien ejecuta
  W->>C: lee la propuesta y comprueba que paga lo pedido
  C-->>W: transacción ejecutada
  W->>C: verifica token, monto, destinatario y memo
  W->>D: marca "pagado" (solo el verificador del servidor)
```

Decisiones de diseño que el código hace cumplir (con prueba):

- **Dinero en enteros**: unidades mínimas guardadas como texto y calculadas con `BigInt`; nunca `number`.
- **"Pagado" solo lo marca el verificador del servidor**, y también lo impide un trigger de la base.
- **La IA sugiere, nunca actúa**: `src/ai` no puede importar código de cadena, de servidor ni de base de datos (regla de ESLint). El texto de un recibo se trata como dato, no como instrucción.
- **Solo `src/chain/<nombre>/**` importa SDKs de cadena** (`@solana/*`, `@sqds/*`, `@stellar/*`), también por regla de ESLint. El resto habla con el puerto `src/chain/port.ts` (por eso se puede cambiar de cadena).
- **Administrador = miembro de la multisig en la cadena.** Por la vía de Phantom ("Join as admin"), además hay que firmar un desafío de un solo uso con la wallet. Por la vía de correo, la persona se activa solo cuando la cadena lista la wallet que Pollar reporta para su correo verificado (nunca una wallet enviada por el navegador).
- **Sin equipo completo no hay pagos**: la organización declara 2 de 3 y el servidor lo compara con la multisig en la cadena antes de proponer, registrar o aprobar (con prueba, incluso si la cadena dijera "aprobada" con un solo voto).

## Stack

Next.js 16 (App Router, TypeScript estricto) y Tailwind v4 en Vercel · Supabase (Auth, Postgres con RLS, Storage privado) · Solana devnet con `@solana/web3.js` 1.x, `@solana/spl-token`, Squads v4 (`@sqds/multisig`) y wallet-adapter (Phantom) · Pollar (`@pollar/core` y `@pollar/react`, solo modo Test) para las wallets integradas de los admins 2 y 3 · Anthropic SDK para la lectura de recibos · `zod`, Vitest, ESLint, pnpm · tipografías Inter Tight, DM Sans y DM Mono.

## Cómo probarlo como juez

### Ruta rápida (3 minutos, sin instalar nada, sin wallet)

Mirá primero el **video de la demo** (pitch de 3 minutos): <https://youtu.be/K04pfDCQuAI>.

1. Abrí <https://samehereapp.vercel.app>. Recorré la landing: el hero, el **video de lanzamiento** (justo después), "How it works" (el flujo se anima con el scroll) y la sección de seguridad. La guía de cómo funciona, incluido el bloque "Wallets with Pollar", está en <https://samehereapp.vercel.app/docs>.
2. **Create an account** → correo y contraseña de al menos 8 caracteres → entrás directo (sin confirmar el correo).
3. Entrás a `/app` y verás "No organization yet" con las opciones de crear una organización o unirte como admin.
4. Abrí **Create your organization**: por defecto es "Just me for now" y pide conectar Phantom en devnet. Sin wallet podés ver el formulario y sus validaciones, pero no crear la multisig.
5. **Reporte público de ejemplo** (`/r/<fondo>`, el resultado final sin cuenta): todavía no hay uno publicado; se agrega aquí cuando exista. Mientras tanto, la demo guiada lo genera.

### Ruta completa (con Phantom en devnet)

Necesitás Phantom en **Solana Devnet**, unos centavos de SOL de devnet (<https://faucet.solana.com>) y el token de prueba de la organización (6 decimales, se muestra como "USDC (devnet)").

1. **Create your organization**: conectá Phantom (admin 1). Elegí **"I have all three wallets"**, pegá las direcciones de otros dos admins, el mint del token de prueba y firmá la creación de la multisig 2 de 3; o dejá **"Just me for now"** y sumá a los admins 2 y 3 por correo desde *Invitations* (los pagos se activan al completar el equipo).
2. Depositá tokens de prueba a la dirección de la bóveda que muestra la organización. En **Incomes and funds** aparecen en segundos como ingreso sin asignar.
3. Creá un fondo y asigná el ingreso.
4. En **Spending requests** creá una solicitud: subí un recibo (la IA pre-llena los campos si está configurada; si no, se llenan a mano) y enviala.
5. Abrí la solicitud → **Propose the payment** (firma 1) → otro admin **Approve** (firma 2) → **Execute the payment** (firma 3). Después de ejecutar, la app verifica en la cadena y muestra **Paid · verified on-chain**.
6. En el fondo abrí **Report** → **Make public** y abrí el enlace en una ventana privada.

Para verlo todo sin preparar wallets, corré la **demo guiada** (abajo): un solo comando deja la organización lista.

## Instalar y correr en local

Requisitos: Node 22+, pnpm 10, un proyecto de Supabase, Phantom (para firmar en devnet) y claves de prueba de Solana. El SOL de devnet se pide a mano en <https://faucet.solana.com> (el faucet del RPC público está cerrado).

```bash
pnpm install
cp .env.example .env.local      # completá los valores (nombres en la tabla de abajo)
pnpm dev                        # http://localhost:3000
```

### Variables de entorno (`.env.local`, no se commitea)

Solo se listan los nombres: los valores se piden a cada servicio y nunca se escriben en el repositorio, en issues ni en el chat.

| Variable | Para qué | Dónde |
| --- | --- | --- |
| `NEXT_PUBLIC_SOLANA_RPC_URL` | RPC de devnet. Si falta usa el público, que limita (429) | cliente y servidor |
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto de Supabase | cliente y servidor |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | clave pública (anon) | cliente y servidor |
| `SUPABASE_SERVICE_ROLE_KEY` | clave de servicio. **Solo servidor**: registra organizaciones, sincroniza ingresos, verifica pagos, reclama invitaciones, páginas públicas | servidor |
| `NEXT_PUBLIC_DEFAULT_ASSET_MINT` | mint del token de prueba que se muestra como "USDC (devnet)" | cliente |
| `DEMO_ADMIN_EMAIL` | solo para `seed:demo`: el correo con el que iniciás sesión | scripts |
| `NEXT_PUBLIC_APP_URL` | opcional: la URL base que imprime el seed (por defecto <https://samehereapp.vercel.app>) | scripts |
| `ANTHROPIC_API_KEY`, `AI_MODEL` | lectura de recibos con IA. Sin clave el formulario se llena a mano; `AI_MODEL` por defecto `claude-sonnet-5-5`. El resumen con IA del reporte sigue desactivado | solo servidor, nunca `NEXT_PUBLIC_` |
| `NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY` | clave **publicable** de Pollar en modo Test (`pub_testnet_...`) para wallets por email. Opcional: sin ella solo funciona Phantom. Una clave `pub_mainnet_` se ignora | pública por diseño |
| `POLLAR_SECRET_KEY` | clave **secreta** de Pollar en modo Test (`sec_testnet_...`): el servidor le pregunta a Pollar qué wallet Solana tiene un email verificado. Una clave `sec_mainnet_` se rechaza | solo servidor, nunca `NEXT_PUBLIC_` |

En Supabase:

- **Authentication → URL Configuration**: poné la URL del sitio y agregá `<tu-url>/auth/callback` a las URLs de redirección.
- **Authentication → Providers → Email**: dejá "Confirm email" desactivado para que el registro con contraseña entre de inmediato. Por eso las invitaciones **no** se reclaman con la contraseña, sino con un enlace por correo.

### Migraciones

En el SQL Editor de Supabase, en este orden (cada una va después de la anterior):

1. `supabase/migrations/0001_init.sql`: esquema, RLS, bucket privado `receipts`, funciones del servidor.
2. `supabase/migrations/0002_demo_purge.sql`: permite borrar **solo** organizaciones cuyo nombre termina en "(demo)" (la usa el reinicio de la demo).
3. `supabase/migrations/0003_pending_invites.sql`: invitaciones simples (tabla `pending_invites` y funciones solo para el servidor). Sin ella la pantalla "Invite people" falla.
4. `supabase/migrations/0004_invites_server_only.sql`: las invitaciones solo se escriben desde el servidor, se quita la aprobación de cuentas sin confirmar y se reemplaza `accept_invites_for_user`. Se puede aplicar más de una vez.
5. `supabase/migrations/0005_org_admins_later.sql`: equipo declarado (2 de 3) por organización, invitaciones de admin por email y su activación (solo servidor). Idempotente; hay que aplicarla antes de usar "Just me for now".

`supabase/dev-reset.sql` borra todo lo de samehere para reaplicar desde cero (**destructivo, solo desarrollo**).

### Pruebas y calidad

```bash
pnpm lint && pnpm typecheck && pnpm test   # todo en verde antes de subir
pnpm build
```

La suite incluye dominio y dinero, el contrato de los adaptadores de cadena, las políticas de RLS sobre una base Postgres real en memoria (PGlite) con las cinco migraciones (0001 a 0005), el lector de recibos con un cliente falso (incluida una prueba de inyección), las invitaciones y el reclamo, y que el README cite las cifras exactas de la demo. Las pruebas contra devnet y contra la API real de Anthropic son opcionales y se saltan si no hay configuración: `RUN_DEVNET_INTEGRATION=1 pnpm vitest run src/chain/solana` gasta SOL de prueba.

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

## Seguridad y límites

**Qué protege hoy**

- **RLS en todas las tablas** de Supabase. Cada miembro solo lee su organización; un solicitante solo ve sus solicitudes; las invitaciones solo las leen los administradores y solo las escribe el servidor. Las políticas se prueban contra la migración real.
- **Bucket de recibos privado**: la subida y la lectura pasan por políticas de Storage; el servidor lee los bytes reales, valida el tipo y el tamaño (5 MB) y calcula el SHA-256 él mismo. Los enlaces al archivo son de 2 minutos.
- **Administradores**: pertenencia a la multisig comprobada en la cadena, repetida en cada acción de administración; por Phantom, además la firma de un desafío de un solo uso; por correo, el correo verificado por Pollar más la sesión de samehere por enlace de correo.
- **IA acotada**: el modelo no tiene herramientas, su salida se valida con `zod` (claves de más se descartan), el monto se convierte con `BigInt` en el servidor y todo lo leído es una sugerencia editable. Hay un tope de 20 lecturas por usuario y hora.
- **Pagos**: un pago solo cuenta tras verificar en la cadena token, monto, destinatario y memo; el sincronizador de ingresos tiene un solo vuelo a la vez y un límite de tamaño.
- **Páginas públicas** con lista de campos permitidos: sin nombres, conceptos, proveedores, wallets de personas ni archivos.
- **Secretos**: la clave de servicio y la de Anthropic son solo del servidor; las claves de prueba de Solana viven en `.keys/`, ignorada por Git.

**Riesgos y límites conocidos**

- Es **devnet** con claves de prueba: no hay auditoría ni revisión de seguridad independiente, y no debe usarse con dinero real.
- Con "Confirm email" desactivado, tener un correo confirmado no prueba nada: por eso las invitaciones exigen un enlace por correo. Un solicitante o lector entrado por invitación no tiene wallet; ser administrador exige estar en la multisig en la cadena (con firma de wallet por Phantom, o con la wallet de Pollar de un correo verificado).
- **Wallets de Pollar:** son custodiadas por Pollar (en modo Test, cifradas en sus servicios; Live usa otro esquema que samehere no usa). Con umbral 1 (equipo incompleto) esa clave podría mover fondos directo en la cadena sin pasar por samehere: conviene no recibir fondos hasta completar el equipo. No se probó contra Pollar real con claves de producción ni existe un modo Live en samehere.
- El tope de lecturas de IA vive en memoria de cada instancia de Vercel: es un freno de costo, no un límite estricto.
- Si la verificación de un pago falla, la solicitud queda "aprobado" y el motivo se registra, pero no hay pantalla para resolverlo. Una propuesta registrada y rechazada queda huérfana en la cadena.
- El RPC público de devnet limita con frecuencia (conviene uno propio en `NEXT_PUBLIC_SOLANA_RPC_URL`).
- La lectura de recibos solo corre con archivos de hasta 4 MB (límite de cuerpo de Vercel); uno más grande se escribe a mano.
- El detalle y la evidencia de cada checkpoint están en [`docs/progress.md`](docs/progress.md).

## Estructura

```
src/config/              nombre y tagline (brand.ts) y metadatos (seo.ts): un solo lugar
src/domain/              TS puro: dinero, liquidez, estados, hash, reporte, invitaciones (sin imports de cadena)
src/chain/               puerto + adaptadores (solana real, stellar esqueleto, dos falsos y la suite de contrato)
src/server/              sincronizador de ingresos, propuestas, verificador, reporte público, invitaciones, semilla de la demo
src/ai/                  lectura de recibos con Anthropic y resumen (interfaces; el resumen sin proveedor)
src/app/                 pantallas y rutas de Next.js (App Router)
src/components/          UI compartida (logo, formas, toasts, esqueletos, landing)
supabase/migrations/     esquema, RLS y funciones
scripts/                 scripts de devnet y de la demo
docs/progress.md         bitácora por checkpoint, con evidencia y lo que quedó sin verificar
docs/screenshots/        capturas usadas por este README
```

## Roadmap

- Resumen con IA del reporte (hoy el reporte usa un resumen determinista).
- Pantalla para resolver una verificación de pago fallida y limpiar propuestas huérfanas.
- Envío de correos de invitación y gestión de miembros (cambiar rol, quitar).
- Adaptador de Stellar (el puerto ya está; el adaptador es un esqueleto) y más activos que USDC.
- Presupuestos por categoría y exportaciones (CSV, contabilidad).
- Límite de lecturas de IA compartido entre instancias y observabilidad.
- Revisión de seguridad independiente antes de pensar en mainnet.

## Equipo

- **Emilio**: producto y desarrollo.

Construido para el hackathon **dev3pack** sobre Solana. Fotos de cielo: Kaiya Inouye (Pexels License), CHUTTERSNAP (Unsplash License) y Dinkum (CC0, Wikimedia Commons).
