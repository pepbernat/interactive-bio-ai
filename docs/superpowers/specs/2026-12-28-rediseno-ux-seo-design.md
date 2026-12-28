# Rediseño de la página pública: UX/UI y SEO

Fecha: 2026-12-28 · Rama: `feat/rediseno-ux-seo` (desde `main`)
Mockups aprobados: lienzo «Rediseño pepbernat.es» (desktop 1440, mobile completo, mobile a mitad de scroll).

## Intención

La página pública era poco más que un chat: Google no tenía contenido que indexar sobre Pep Bernat y en mobile el chat quedaba fuera de la primera pantalla. El rediseño convierte la home en un perfil profesional indexable que mantiene el asistente como pieza principal.

## Objetivos

- Que una búsqueda por «Pep Bernat» o «Pep Bernat Llaneras» encuentre una página con nombre, cargo, trayectoria, formación y prensa en HTML estático.
- Chat utilizable en la primera pantalla en desktop (1440×900) y en mobile (390×844).
- Carga sin CSS de terceros que bloquee el pintado.
- Contraste AA, objetivos táctiles de 44 px, foco visible y respeto a `prefers-reduced-motion`.

## Fuera de alcance

- El dashboard de administración (`/dashboard`) y su hoja `styles.css` no cambian.
- El backend del chat (`/api/chat`), el prompt y la estrategia de contexto no cambian.
- No se añaden páginas nuevas ni versiones en otros idiomas.
- La redirección del dominio sin `www` se configura en Cloudflare, fuera del repositorio.

## Qué haría de esto un fracaso

- Datos del perfil que no estén en `knowledge.md`.
- Que el chat deje de funcionar o pierda los avisos de límite del servidor.
- Contenido oculto en mobile que solo exista «para SEO».

## Enfoques considerados

1. **Perfil completo con el chat como pieza principal (elegido).** Una sola página con secciones estáticas y el chat en la cabecera. Es el único que resuelve la falta de contenido indexable y el problema de mobile.
2. **Solo SEO técnico sobre el diseño actual.** Rápido, pero la página seguiría sin contenido y el mobile no mejoraría.
3. **Varias páginas (`/trayectoria`, `/prensa`).** Descartado: para búsquedas por nombre rinde más una página fuerte, y el servidor sirve una sola.

## Diseño

**Estructura de la página**

1. Barra de navegación fija: marca «Pep Bernat», anclas a secciones y enlace a LinkedIn.
2. Cabecera oscura: `h1` «Pep Bernat Llaneras», cargo, resumen, tres datos (15+ años, 8 mercados, PDD IESE) y la tarjeta del chat.
3. Trayectoria: perfil de etapa de montaña con ocho hitos (2009–2026) y tres tarjetas por empresa. En mobile pasa a lista vertical con el perfil como tira decorativa.
4. Especialidades: tres columnas (travel tech, negocio y marketing, transformación digital).
5. Formación y prensa: dos listas con años.
6. Preguntas frecuentes: cuatro `details` nativos.
7. Pie: llamada a LinkedIn, enlaces y copyright.

**Sistema visual «Tramuntana»**

| Papel | Color |
| --- | --- |
| Tinta / cabecera y pie | `#0E222B` |
| Fondo caliza | `#F4F5F2` |
| Superficie | `#FFFFFF` |
| Texto | `#10212B` |
| Texto secundario | `#4E6068` |
| Acción (verde mar) | `#0B5D6B` |
| Acento marès | `#E08A2C` (gráficos), `#F0A24A` (sobre oscuro), `#8F520A` (texto sobre claro) |

Tipografía: Bricolage Grotesque (titulares) e Inter (texto), autoalojadas en WOFF2 variable, subconjunto latino.

**Chat**

- Tarjeta con cabecera (avatar, título, botón de reiniciar), mensajes con scroll propio, preguntas sugeridas y caja de escritura en una fila.
- Se indica que es un asistente de IA.
- Se eliminan la espera artificial, el efecto letra a letra y el segundo mensaje automático.
- En mobile, al salir el chat de la vista aparece una barra inferior «Pregúntame algo…» que vuelve a él.
- Se conservan el límite de 200 caracteres, los avisos del servidor (400/429) y el reinicio de sesión.

**SEO técnico**

- `title` de unos 55 caracteres y `description` de menos de 160.
- Se elimina `meta keywords`.
- Open Graph de tipo `profile` con imagen 1200×630 y `twitter:image`.
- JSON-LD con `WebSite`, `ProfilePage`, `Person` (con `sameAs`, `image`, `worksFor`, `alumniOf`) y `FAQPage`.
- Avatar a 96 y 192 px con `width`/`height`; iconos en SVG en línea; sin Font Awesome ni Google Fonts.
- `sitemap.xml` con `lastmod` actualizado; `knowledge.md` con la URL `www`.

## Decisiones de construcción (mías)

- Hoja nueva `client/site.css`; `styles.css` queda para el dashboard.
- Sin dependencias nuevas: las fuentes se copian a `client/fonts/` y las imágenes derivadas se generan una vez y se versionan.
- `scripts/build.js` pasa a minificar `site.css` y a copiar `fonts/` y las imágenes nuevas.
- Los hitos del perfil de montaña son HTML (`ol`); el trazado es un SVG decorativo. Las alturas son ilustrativas.

## Verificación

No hay tests ni linter en el proyecto. Se verifica en navegador: chat de extremo a extremo en local, capturas a 1440×900 y 390×844, navegación por teclado, `npm run build` y validación del JSON-LD.
