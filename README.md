# Glofy · Links (glofy.co/links)

Landing tipo link-in-bio para Instagram, ADS y campañas, con el bloque **Ask AI about Glofy** para AEO, más un admin de Comms para editar textos y links y ver métricas. Todo vive en `comms-glofy/links`; Desarrollo interviene una sola vez para mapear `glofy.co/links`.

## Archivos

| Archivo | Uso |
|---|---|
| `index.html` | La landing. Diseño, estilos y función de render en un solo archivo. |
| `content.json` | Textos y links. Es lo único que modifica el admin. |
| `admin.html` | Admin de Comms: Métricas, Contenido y Links para compartir. Solo en GitHub Pages. |
| `build.mjs` | Pre-renderiza `index.html` con el contenido de `content.json` y genera `llms.txt`. |
| `.github/workflows/deploy.yml` | En cada cambio corre `build.mjs` y publica en GitHub Pages. |
| `Code.gs` | Backend en Google Apps Script: métricas en un Google Sheet y publicación en GitHub. |

## Cómo funciona

1. Comms edita en `comms-glofy.github.io/links/admin.html` y toca **Publicar**.
2. Apps Script (que guarda el token de GitHub) hace un commit de `content.json` con el nombre de quien publicó.
3. El workflow pre-renderiza la página con el contenido nuevo y la publica en GitHub Pages (1 a 2 minutos).
4. `glofy.co/links` muestra esa página, porque Desarrollo la mapeó una única vez.

Cada visita y cada clic se envía al mismo Apps Script, que lo anota en el Sheet. El admin pide las métricas ya agregadas. No hay cookies ni IPs: cada navegador se cuenta con un identificador anónimo.

**Por qué pre-renderizado:** los crawlers de ChatGPT, Claude, Perplexity y otros asistentes leen el HTML sin ejecutar JavaScript. La página publicada ya trae todo el texto, un bloque JSON-LD (Organization, WebPage y FAQPage) y un `llms.txt`, así los asistentes entienden qué hace Glofy.

## Puesta en marcha (una sola vez)

### 1. Repo y GitHub Pages
1. Crear `comms-glofy/links` (público) y subir todos los archivos de esta carpeta, incluida `.github/`.
2. Settings → Pages → Source: **GitHub Actions**.
3. Actions → "Build and deploy glofy.co/links" → Run workflow. Queda en `https://comms-glofy.github.io/links/`.

### 2. Token de GitHub
GitHub → Settings → Developer settings → Fine-grained tokens → Generate:
- Resource owner: `comms-glofy` · Repository access: solo `links`
- Permissions: **Contents: Read and write**
- Vencimiento: 1 año (agendar la renovación)

### 3. Google Sheet + Apps Script
1. Crear un Google Sheet llamado **Glofy Links - Insights** en el Drive de Comms.
2. Extensiones → Apps Script → borrar el contenido → pegar `Code.gs` → guardar.
3. Project Settings → Script properties → agregar:
   - `GITHUB_TOKEN`: el token del paso 2
   - `ADMIN_PASSWORD`: la clave del equipo de Comms
4. En el editor, elegir la función `setup` → Ejecutar → aceptar permisos. El log tiene que decir `ok` en las tres líneas.
5. Implementar → Nueva implementación → Tipo: **Aplicación web** · Ejecutar como: **Yo** · Quién tiene acceso: **Cualquier persona** → Implementar.
6. Copiar la URL que termina en `/exec`.

### 4. Conectar la landing y el admin
En `index.html` y en `admin.html` hay un bloque `CONFIG` al principio del script. Pegar la URL del paso anterior en `api: ''` en los dos archivos y subirlos al repo.

> Al cambiar `Code.gs` más adelante: Implementar → Administrar implementaciones → editar → Versión: Nueva. Así la URL se mantiene.

### 5. Pedido único a Desarrollo
Servir `https://glofy.co/links` con el contenido de `https://comms-glofy.github.io/links/` mediante **reverse proxy** (la URL del navegador sigue diciendo glofy.co/links). Mapear solo la ruta exacta `/links` (y `/links/`), sin comodines, para que el admin nunca quede bajo glofy.co.

Ejemplo Nginx:
```nginx
location = /links  { proxy_pass https://comms-glofy.github.io/links/; proxy_set_header Host comms-glofy.github.io; proxy_ssl_server_name on; }
location = /links/ { return 301 /links; }
```

Ejemplo Cloudflare Worker (ruta `glofy.co/links`):
```js
export default { fetch: (req) => fetch('https://comms-glofy.github.io/links/', { cf: { cacheTtl: 60 } }) };
```

Si el stack no permite proxy, la alternativa es una redirección 302 a `comms-glofy.github.io/links/`. Funciona igual para Instagram y ADS, pero el contenido queda indexado bajo github.io y suma menos al dominio. La página ya tiene `canonical` apuntando a `glofy.co/links`.

Opcional y recomendado para AEO: publicar también `https://glofy.co/llms.txt` con el contenido de `https://comms-glofy.github.io/links/llms.txt`.

### 6. Compartir con el equipo
- Admin: `https://comms-glofy.github.io/links/admin.html`
- Clave: la de `ADMIN_PASSWORD`

## Uso diario

- **Contenido**: editar, mirar la vista previa en vivo (pantallas de 1180 px o más) y Publicar. "Descartar" vuelve a lo publicado. Si dos personas editan a la vez, la segunda recibe un aviso y tiene que recargar.
- **Métricas**: visitas, visitantes únicos, clics, porcentaje de visitas con al menos un clic, clics por link, fuentes, campañas y dispositivos, con comparación contra el período anterior.
- **Links para compartir**: genera la URL con UTM para cada canal (bio de Instagram, stories, Meta Ads, Google Ads, newsletter, firma de mail, QR). Usar siempre un link con UTM en ADS para medir cada campaña por separado.
- Los datos crudos están en la pestaña `events` del Sheet, por si se necesita un análisis aparte.

## Ask AI about Glofy

Cada asistente abre con la pregunta ya cargada (`{prompt}` en el link se reemplaza por la pregunta). Gemini no acepta la pregunta por URL: la página la copia al portapapeles, abre Gemini y avisa que hay que pegarla. Todo es editable desde el admin, incluida la pregunta.

## Mantenimiento

- **Cambiar la clave**: editar `ADMIN_PASSWORD` en Script properties. Quien esté adentro tiene que volver a ingresar.
- **Token vencido**: el admin muestra "The GitHub token expired…". Generar uno nuevo y reemplazar `GITHUB_TOKEN`.
- **Clutch**: la puntuación y la cantidad de reseñas se cargan a mano. Revisarlas en clutch.co/profile/glofy de vez en cuando.
- **Cambios de diseño**: se hacen en `index.html`. Después de subirlo, el workflow vuelve a publicar solo.
