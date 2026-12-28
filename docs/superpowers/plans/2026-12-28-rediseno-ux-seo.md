# Rediseño UX/UI y SEO de la página pública — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Convertir la home en un perfil indexable de Pep Bernat con el chat en la primera pantalla, según los mockups aprobados.

**Architecture:** Sigue siendo una página estática servida por Express. Se reescribe `client/index.html`, se añade una hoja propia `client/site.css` y se simplifica `client/main.js`. `styles.css` no se toca porque lo usa el dashboard.

**Tech Stack:** HTML, CSS y JavaScript sin framework; Node + Express; build propio (`scripts/build.js`, Terser, clean-css).

**Spec:** `docs/superpowers/specs/2026-12-28-rediseno-ux-seo-design.md`

## Global Constraints

- Ningún dato del perfil que no esté en `knowledge.md`.
- Sin dependencias nuevas en `package.json`.
- `client/styles.css`, `client/dashboard.html`, `server.js` (rutas y API) y `client/ai-engine.js` no cambian.
- Paleta exacta: `#0E222B`, `#F4F5F2`, `#FFFFFF`, `#10212B`, `#4E6068`, `#0B5D6B`, `#E08A2C`, `#F0A24A`, `#8F520A`.
- Fuentes: Bricolage Grotesque e Inter, WOFF2 variable, subconjunto latino, en `client/fonts/`.
- Objetivos táctiles de 44 px como mínimo; texto con contraste 4.5:1; `prefers-reduced-motion` respetado.
- El proyecto no tiene test runner: cada tarea se verifica en navegador o con un comando.
- Sin commits hasta que Pep lo pida.

## Review Focus

- Respuesta larga del asistente con negritas y enlaces: debe verse entera con scroll dentro de la tarjeta, sin estirar la página.
- Aviso 429 o 400 del servidor: debe mostrarse como mensaje del asistente y dejar el envío habilitado.
- Página sin JavaScript: todo el perfil debe leerse; el chat muestra un aviso.
- Ancho de 320 px: sin scroll horizontal y con la caja de escritura en una fila.
- Dashboard (`/dashboard`): debe verse igual que antes.

---

### Task 1: Recursos estáticos

**Files:**
- Create: `client/fonts/inter-latin-wght-normal.woff2`, `client/fonts/bricolage-grotesque-latin-opsz-normal.woff2` (ejes de peso y tamaño óptico, como en el mockup), `client/fonts/OFL.txt`
- Create: `client/avatar-96.webp`, `client/avatar-192.webp`, `client/apple-touch-icon.png`, `client/og-image.jpg`

**Interfaces:**
- Produces: esas rutas, que usan las tareas 2, 3 y 5.

- [ ] **Step 1:** Obtener los WOFF2 latinos de los paquetes `@fontsource-variable/inter` y `@fontsource-variable/bricolage-grotesque` con `npm pack` en el scratchpad y copiarlos a `client/fonts/` con su licencia OFL.
- [ ] **Step 2:** Generar los avatares a 96 y 192 px con `sips` + `cwebp -q 82`, y `apple-touch-icon.png` a 180 px.
- [ ] **Step 3:** Generar `og-image.jpg` (1200×630) con Chrome headless a partir de una tarjeta HTML en el scratchpad: fondo `#0E222B`, nombre, cargo y avatar.
- [ ] **Step 4:** Verificar con `sips -g pixelWidth -g pixelHeight` y `ls -l` que las dimensiones son las indicadas y que cada avatar pesa menos de 15 KB.

### Task 2: `client/index.html`

**Files:**
- Modify: `client/index.html` (reescritura completa)

**Interfaces:**
- Produces (ids que usa `main.js`): `chatCard`, `chatMessages`, `chatInput`, `sendButton`, `charCount`, `clearHistory`, `askBar`, `siteNav`; botones `.chip[data-question]`; secciones `#inicio`, `#trayectoria`, `#especialidades`, `#formacion`, `#preguntas`.
- Produces (clases que usa `site.css`): las de la tarea 3.

- [ ] **Step 1:** `head`: `title` «Pep Bernat Llaneras | Director en Ávoris · Travel tech»; `description` de menos de 160 caracteres; sin `keywords`; canonical `https://www.pepbernat.es/`; Open Graph `profile` con `og:image` `https://www.pepbernat.es/og-image.jpg` (1200×630) y `twitter:image`; `theme-color` `#0E222B`; `preload` de las dos fuentes; `site.css`; iconos.
- [ ] **Step 2:** JSON-LD con `@graph`: `WebSite`, `ProfilePage`, `Person` (`sameAs` LinkedIn y GitHub, `image`, `worksFor`, `alumniOf`, `knowsAbout`, `knowsLanguage`) y `FAQPage` con las cuatro preguntas visibles.
- [ ] **Step 3:** `body` con la estructura de la especificación y el texto de los mockups. Un solo `h1`; `h2` por sección; `h3` dentro de ellas. Enlace «Saltar al contenido». `noscript` dentro de la tarjeta del chat.
- [ ] **Step 4:** Verificar: `node -e` que extrae el bloque JSON-LD y hace `JSON.parse`; contar un `h1`; longitud de `title` ≤ 60 y de `description` ≤ 160.

### Task 3: `client/site.css`

**Files:**
- Create: `client/site.css`

**Interfaces:**
- Consumes: las clases e ids de la tarea 2.
- Produces: clases de estado que conmuta `main.js`: `.is-scrolled` (en `#siteNav`), `.is-visible` (en `#askBar`), `.is-active` (enlace de la sección actual), `.is-near-limit` (en `#charCount`).

- [ ] **Step 1:** `@font-face` de las dos fuentes con `font-display: swap`; variables de color y tipografía en `:root`; reset mínimo; foco visible.
- [ ] **Step 2:** Navegación fija, cabecera con curvas de nivel y tarjeta del chat (mensajes con `overflow-y: auto` y alto acotado).
- [ ] **Step 3:** Trayectoria: rejilla de 8 columnas con el SVG detrás a partir de 1024 px; lista vertical invertida y tira de 96 px por debajo.
- [ ] **Step 4:** Especialidades, listas con años, `details`, pie y barra inferior de mobile.
- [ ] **Step 5:** `@media (prefers-reduced-motion: reduce)` sin animaciones ni scroll suave.

### Task 4: `client/main.js`

**Files:**
- Modify: `client/main.js` (reescritura)

**Interfaces:**
- Consumes: `AIEngine.processMessage(message, sessionId)` de `client/ai-engine.js`, que lee y escribe la global `chatState.sessionId`.
- Produces: la global `chatState` con `sessionId`, `messages`, `isProcessing`.

- [ ] **Step 1:** Conservar `escapeHTML` y `formatMessageContent` tal cual (negritas, enlaces y saltos de línea con escape previo).
- [ ] **Step 2:** Chat: enviar con botón y con Enter (Shift+Enter salta línea), preguntas sugeridas, indicador de escritura como burbuja, reinicio de sesión, contador visible desde 160 caracteres. Sin partículas, sin espera artificial, sin efecto letra a letra y sin segundo mensaje automático.
- [ ] **Step 3:** Navegación: `.is-scrolled` al pasar la cabecera, `.is-active` con `IntersectionObserver`, barra inferior visible cuando la tarjeta del chat sale de la vista y que al pulsarla vuelve al chat y enfoca la caja.
- [ ] **Step 4:** Verificar en local con `npm run dev`: enviar una pregunta sugerida y una escrita, reiniciar, y comprobar que no hay errores en consola.

### Task 5: Build, sitemap y base de conocimiento

**Files:**
- Modify: `scripts/build.js`, `client/sitemap.xml`, `knowledge.md`, `CLAUDE.md`

- [ ] **Step 1:** `build.js`: añadir `site.css` a `CSS_FILES`, los recursos nuevos a `STATIC_ASSETS` y la copia de la carpeta `fonts/`.
- [ ] **Step 2:** `sitemap.xml`: `lastmod` `2026-12-28`.
- [ ] **Step 3:** `knowledge.md`: web personal `https://www.pepbernat.es`.
- [ ] **Step 4:** `CLAUDE.md`: mencionar `site.css` y que `styles.css` es del dashboard.
- [ ] **Step 5:** Verificar: `npm run build` sin errores y `public/index.html` enlazando `site.<hash>.css` y `main.<hash>.js`.

### Task 6: Verificación final

- [ ] **Step 1:** Capturas a 1440×900 y 390×844: el chat entero dentro de la primera pantalla en ambas.
- [ ] **Step 2:** 320 px de ancho: `document.documentElement.scrollWidth === innerWidth`.
- [ ] **Step 3:** Recorrer con Tab: orden lógico y foco visible.
- [ ] **Step 4:** `/dashboard` se ve igual que en `main`.
- [ ] **Step 5:** Recursos cargados: ninguna petición a `fonts.googleapis.com` ni a `cdnjs.cloudflare.com`.
